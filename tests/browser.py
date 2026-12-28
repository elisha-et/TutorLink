"""Run against a synthetic Vite build. All requests are intercepted."""
import os
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

origin = "http://127.0.0.1:4173"
tutor = {"tutor_id":"synthetic","name":"Test Tutor","courses":[{"code":"MATH 156","title":"Calculus I","verified":False}],"legacy":[],"availability":[]}
catalog_loads = []
queries = []
callbacks = []
photo_reads = []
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
        catalog_loads.append(url.path)
        import json
        data = json.loads(Path("api/courses.json").read_text())
    elif url.path == "/tutors/search":
        queries.append(parse_qs(url.query).get("course",[""])[0])
        data = [tutor]
    elif url.path == "/tutors/synthetic":
        data = tutor
    elif url.path == "/help-requests":
        data = [dict(id=i, tutor_id="synthetic", tutor_name="Test Tutor", status="closed", subject="MATH 156") for i in range(8)]
    elif url.path == "/photos/tutors/synthetic":
        photo_reads.append(True)
        return route.fulfill(status=503 if len(photo_reads)==1 else 204,headers=headers)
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
    expect(page.locator("html")).to_have_attribute("data-theme","light")
    page.get_by_role("button",name="Use dark mode").click()
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme","dark")
    page.get_by_role("button",name="Use light mode").click()
    page.wait_for_load_state("networkidle")
    catalog_loads.clear()
    page.reload()
    search = page.locator(".subject-search-input")
    assert len(queries)==0
    page.locator("nav").get_by_text("How it Works").click()
    expect(page.locator("#how")).to_be_in_viewport()
    page.locator(".brand").first.click()
    search.click()
    menu = page.get_by_role("listbox")
    options = page.get_by_role("option")
    expect(options.first).to_have_text("ACAD 007 College Study Skills")
    expect(options.first).to_have_attribute("aria-setsize", "2549")
    assert options.count() < 40
    menu.evaluate("el => el.scrollTop = el.scrollHeight / 2")
    page.locator('[aria-posinset="1275"]').wait_for()
    menu.evaluate("el => el.scrollTop = el.scrollHeight")
    last = page.get_by_role("option", name="ZULU 190 Independent Study")
    expect(last).to_be_in_viewport()
    search.press("Home")
    expect(options.first).to_have_attribute("aria-selected", "true")
    expect(options.first).to_be_in_viewport()
    search.press("ArrowUp")
    expect(last).to_have_attribute("aria-selected", "true")
    expect(last).to_be_in_viewport()
    assert search.get_attribute("aria-activedescendant") == last.get_attribute("id")
    search.press("ArrowDown")
    expect(options.first).to_be_in_viewport()
    search.fill("MATH")
    expect(options.first).to_contain_text("MATH")
    size = int(options.first.get_attribute("aria-setsize"))
    assert 49 <= size < 2549
    search.press("ArrowDown")
    search.press("End")
    expect(page.locator(f'[aria-posinset="{size}"]')).to_be_in_viewport()
    search.fill("math-156")
    expect(options.first).to_contain_text("MATH 156")
    search.fill("nonsense999")
    expect(page.get_by_text("No matching courses.",exact=False)).to_be_visible()
    search.fill("")
    expect(options.first).to_have_attribute("aria-setsize","2549")
    search.press("End")
    search.press("Enter")
    page.wait_for_url("**/browse?q=ZULU*")
    expect(page.locator("h2").first).to_contain_text("ZULU 190")
    page.locator(".directory").get_by_text("Test Tutor",exact=True).first.wait_for()
    assert queries[-1] == "ZULU 190"
    expect(page.get_by_text("Suggested courses")).to_be_visible()
    page.go_back()
    page.locator(".hero").wait_for()
    search.fill("calc")
    page.get_by_role("option").first.wait_for()
    search.press("ArrowDown")
    search.press("Enter")
    page.wait_for_url("**/browse?q=MATH*")
    expect(page.locator("h2").first).to_contain_text("MATH 156")
    page.get_by_text("Test Tutor",exact=True).first.click()
    assert queries[-1] == "MATH 156"
    assert len(catalog_loads)==1
    print("Full catalog, virtual scroll, narrowing, keyboard selection and caching passed")
    page.get_by_text("Request Help from Test Tutor").click()
    page.get_by_text("Create an account",exact=True).click()
    assert parse_qs(urlparse(page.url).query)["next"] == ["/student/request?q=MATH+156&tutor_id=synthetic"]
    page.locator(".auth-card a[href^='/login']").first.click()
    page.get_by_role("heading",name="Log in").wait_for()
    page.locator("input[type=email]").fill(account["email"])
    page.locator("input[type=password]").fill("synthetic-test")
    page.locator("input[type=password]").press("Enter")
    expect(page).to_have_url(origin+"/student/request?q=MATH+156&tutor_id=synthetic")
    photo_reads.clear()
    with page.expect_response(lambda r: r.url.endswith("/photos/tutors/synthetic") and r.status==204):
        page.goto(origin+"/student/requests")
    expect(page.locator(".request .avatar")).to_have_count(8)
    expect(page.locator(".request .avatar").first).to_have_text("TT")
    assert len(photo_reads)==2, photo_reads
    print("Eight request cards shared one directory read and one transient retry")
    page.locator("nav").get_by_text("Dashboard").click()
    expect(page.get_by_role("heading",name="Student Dashboard")).to_be_visible()
    expect(page.locator("nav [aria-current=page]")).to_have_text("Dashboard")
    expect(page.locator(".request-group h3").first).to_contain_text("Closed")
    assert page.locator(".dashboard a[href='/browse']").count()==0
    page.route("**/help-requests?*",lambda r:serve(r) if r.request.method=="OPTIONS" else r.fulfill(json=[],headers={"Access-Control-Allow-Origin":"*"}))
    page.reload()
    page.locator(".dashboard").get_by_text("Find a Tutor").click()
    page.wait_for_url(origin+"/browse")
    print("Student dashboard, active navigation and first-use action passed")
    page.get_by_role("button",name="Chemistry").click()
    page.get_by_text("Test Tutor",exact=True).first.wait_for()
    expect(page.locator("h2").first).to_contain_text("Chemistry")
    page.wait_for_load_state("networkidle")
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

    retry_page = browser.new_page()
    retry_page.route("**/*", serve)
    retry_page.route("**/courses", lambda route: route.abort(), times=1)
    retry_page.goto(origin)
    retry_page.get_by_role("combobox").click()
    retry_page.get_by_role("button", name="Retry").click()
    expect(retry_page.get_by_role("option").first).to_have_attribute("aria-setsize","2549")
    retry_page.close()
    print("Catalog retry passed")

    mobile = browser.new_page(viewport={"width":375,"height":740},is_mobile=True,has_touch=True)
    mobile.route("**/*", serve)
    mobile.goto(origin)
    field = mobile.get_by_role("combobox")
    field.tap()
    popup = mobile.get_by_role("listbox")
    expect(mobile.get_by_role("option").first).to_have_attribute("aria-setsize","2549")
    popup.scroll_into_view_if_needed()
    bounds = popup.bounding_box()
    assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= 375
    assert 0 < bounds["height"] <= 320
    cdp = mobile.context.new_cdp_session(mobile)
    for event, offset in [("touchStart",200),("touchMove",130),("touchMove",45),("touchEnd",0)]:
        points = [{"x":bounds["x"]+60,"y":bounds["y"]+offset}] if offset else []
        cdp.send("Input.dispatchTouchEvent", {"type":event,"touchPoints":points})
    mobile.wait_for_function("document.querySelector('[role=listbox]').scrollTop>0")
    field.fill("orgo")
    mobile.get_by_role("option").filter(has_text="CHEM 142").tap()
    expect(mobile).to_have_url(origin+"/browse?q=CHEM%20142")
    expect(mobile.locator("h2").first).to_contain_text("CHEM 142")
    expect(field).to_have_value("CHEM 142")
    field.tap()
    field.fill("")
    popup.evaluate("el => el.scrollTop = el.scrollHeight")
    mobile.get_by_role("option",name="ZULU 190 Independent Study").tap()
    expect(mobile).to_have_url(origin+"/browse?q=ZULU+190")
    mobile.close()
    print("Mobile touch scrolling, alias narrowing and final course passed")
    browser.close()
    print("Home, detail, registration link, login return and popular chip passed")
