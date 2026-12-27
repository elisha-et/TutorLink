"""Run against a synthetic Vite build. All requests are intercepted."""
import os
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

origin = "http://127.0.0.1:4173"
tutor = {"tutor_id":"synthetic","name":"Test Tutor","courses":[{"code":"MATH 156","title":"Calculus I","verified":False}],"legacy":[],"availability":[]}
queries = []
callbacks = []
updates = []
account = {"id":"student","email":"test@bison.howard.edu","user_metadata":{}}


def serve(route):
    url = urlparse(route.request.url)
    headers = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*"}
    if route.request.method == "OPTIONS":
        headers["Access-Control-Allow-Headers"] = route.request.headers.get("access-control-request-headers","*")
        headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE"
        return route.fulfill(status=204, headers=headers)
    if url.netloc == "127.0.0.1:4173":
        file = Path("web/dist") / (url.path[1:] if url.path.startswith("/assets/") else "index.html")
        return route.fulfill(path=file)
    if url.hostname != "127.0.0.1":
        return route.abort()
    if url.path == "/courses":
        import json
        data = json.loads(Path("api/courses.json").read_text())
    elif url.path == "/tutors/search":
        queries.append(parse_qs(url.query).get("course",[""])[0])
        data = [tutor]
    elif url.path == "/tutors/synthetic":
        data = tutor
    elif url.path == "/auth/v1/signup":
        callbacks.append(parse_qs(url.query)["redirect_to"][0])
        data = dict(account, identities=[{"id":"student"}])
    elif url.path in ("/auth/v1/token", "/auth/v1/verify"):
        data = dict(access_token="synthetic",refresh_token="synthetic",expires_in=3600,token_type="bearer",user=account)
    elif url.path == "/auth/v1/logout":
        return route.fulfill(status=204, headers=headers)
    elif url.path == "/auth/v1/user":
        if route.request.method == "PUT":
            updates.append(True)
        data = account
    elif url.path == "/rest/v1/profiles":
        data = [dict(id="student",roles=["student"],active_role="student",name="Test")]
    else:
        return route.abort()
    route.fulfill(json=data,headers=headers)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    page = browser.new_page()
    page.set_default_timeout(4500)
    page.route("**/*", serve)
    page.goto(origin)
    search = page.locator(".subject-search-input")
    search.fill("calc")
    page.get_by_role("option").first.wait_for()
    search.press("ArrowDown")
    search.press("Enter")
    page.get_by_text("Test Tutor",exact=True).first.click()
    assert queries[-1] == "MATH 156"
    page.get_by_text("Request Help from Test Tutor").click()
    page.get_by_text("Create an account",exact=True).click()
    assert parse_qs(urlparse(page.url).query)["next"] == ["/student/request?q=MATH+156&tutor_id=synthetic"]
    page.locator(".auth-card a[href^='/login']").first.click()
    page.locator("input[type=email]").fill(account["email"])
    page.locator("input[type=password]").fill("synthetic-test")
    page.locator("input[type=password]").press("Enter")
    page.wait_for_url(origin+"/student/request?q=MATH+156&tutor_id=synthetic")
    page.goto(origin+"/browse")
    page.get_by_role("button",name="Chemistry").click()
    page.get_by_text("Test Tutor",exact=True).first.wait_for()
    assert queries[-1] == "Chemistry"
    signup = browser.new_page()
    signup.route("**/*", serve)
    signup.set_default_timeout(6000)
    signup.goto(origin+"/register?next=%2Fstudent%2Frequest%3Ftutor_id%3Dsynthetic")
    signup.get_by_placeholder("John Doe").fill("Test Student")
    signup.locator("input[type=email]").fill(account["email"])
    signup.locator("input[type=password]").fill("Synthetic123!")
    signup.locator("button[type=submit]").click()
    signup.wait_for_url("**/verify-email?next=*")
    assert callbacks[0].startswith(origin+"/verify-email?next=")
    signup.goto(callbacks[0]+"&type=email&token_hash=synthetic")
    signup.wait_for_url(origin+"/student/request?tutor_id=synthetic")
    print("Synthetic signup and email callback passed")
    page.goto(origin+"/reset-password")
    page.get_by_text("Invalid or expired reset link.", exact=False).wait_for()
    assert page.locator("input[type=password]").count() == 0
    recovery = browser.new_page()
    recovery.route("**/*", serve)
    recovery.set_default_timeout(6000)
    recovery.goto(origin+"/reset-password?type=recovery&token_hash=synthetic")
    recovery.locator("input[type=password]").first.fill("Synthetic456!")
    recovery.locator("input[type=password]").last.fill("Synthetic456!")
    recovery.locator("button[type=submit]").click()
    recovery.get_by_text("Password reset successfully!", exact=False).wait_for()
    assert updates == [True]
    print("Missing recovery link rejected and token hash recovery passed")
    browser.close()
    print("Home, detail, registration link, login return and popular chip passed")
