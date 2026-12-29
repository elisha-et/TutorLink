"""Exercise the sign-in entry point with all network traffic intercepted."""
import base64
import hashlib
import json
import os
import time
from pathlib import Path
from urllib.parse import urlparse, parse_qs, quote
from playwright.sync_api import sync_playwright, expect

home = "http://127.0.0.1:4173"
auth = "https://cvxwhrsmvsyowyyhpppf.supabase.co"
api = "https://tutorlink-review-yyhpppf.onrender.com"
callback = home+"/auth/microsoft/return"
intent = "/student/requests?course=MATH%20156&minutes=60"
user = {"id":"fixture", "email":"demo@bison.howard.edu", "user_metadata":{"roles":["tutor"]}}


def b64(value):
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def check(browser, scenario):
    mobile = scenario=="cancel"
    page = browser.new_page(viewport={"width":375 if mobile else 1350,"height":820})
    page.set_default_timeout(6500)
    exchanges, auth_requests, unexpected = [], [], []

    def handle(route):
        req=route.request
        url=urlparse(req.url)
        path=url.path
        if req.url.startswith(home+"/"):
            file=Path("web/dist")/(path[1:] if path.startswith("/assets/") else "index.html")
            return route.fulfill(path=file)
        if not req.url.startswith((api+"/",auth+"/")):
            return route.abort()
        headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, GET",
                 "Access-Control-Allow-Headers":req.headers.get("access-control-request-headers","*")}
        if req.method=="OPTIONS":
            return route.fulfill(status=204,headers=headers)
        if path=="/auth/microsoft/status":
            data={"enabled":scenario!="off"}
        elif path=="/auth/v1/authorize":
            params=parse_qs(url.query)
            auth_requests.append(params)
            tail="?error=access_denied" if scenario=="cancel" else "?code=fixture"
            return route.fulfill(content_type="text/html",body=f"<script>location.replace('{callback+tail}')</script>")
        elif path=="/auth/microsoft/exchange":
            exchanges.append(req.post_data_json)
            if scenario=="denied":
                return route.fulfill(status=403,json={},headers=headers)
            payload=b64(json.dumps({"exp":int(time.time()+3600),"sub":user["id"]}).encode())
            data={"access_token":b64(b'{"alg":"RS256"}')+"."+payload+".Zml4dHVyZQ","refresh_token":"fixture"}
        elif path=="/auth/v1/user":
            data=user
        elif path=="/rest/v1/profiles" and req.method=="GET":
            data=[dict(id=user["id"],name="Test",active_role="student",roles=["student"])]
        elif path in ("/help-requests","/courses","/tutors/search"):
            data=[]
        else:
            unexpected.append((path,req.method))
            return route.abort()
        return route.fulfill(json=data,headers=headers)

    page.route("**/*",handle)
    button=page.get_by_text("Continue with Howard Microsoft")
    if scenario in ("missing","fragment"):
        page.goto(callback+("?code=stray" if scenario=="missing" else "#access_token=fake&refresh_token=other&type=signup"))
    else:
        with page.expect_response(lambda r:r.url==api+"/auth/microsoft/status" and r.request.method=="GET"):
            page.goto(home+"/login?next="+quote(intent,safe=""))
        if scenario=="off":
            expect(button).to_have_count(0)
            expect(page.locator("input[type=password]")).to_be_visible()
            page.close()
            return
        button.click()
    if scenario=="success":
        page.wait_for_url(home+intent)
        expect(page.locator('nav a[href="/student/requests"]')).to_be_visible()
        assert not page.locator('nav a[href="/tutor/requests"]').count()
    else:
        back=page.get_by_text("Back to log in")
        back.wait_for()
        assert page.url==callback
        assert not page.evaluate("Object.keys(localStorage).some(k=>k.endsWith('-auth-token'))")
        if scenario in ("cancel","denied"):
            assert parse_qs(urlparse(back.get_attribute("href")).query)["next"]==[intent]
    assert len(exchanges)==int(scenario in ("success","denied"))
    assert not unexpected, unexpected
    assert not page.evaluate("sessionStorage.getItem('tutorlink.microsoft.pending')")
    if exchanges:
        q=auth_requests[0]
        assert q["provider"]==["azure"] and q["redirect_to"]==[callback]
        assert q["scopes"]==["email profile"] and q["code_challenge_method"]==["s256"]
        assert q["code_challenge"]==[b64(hashlib.sha256(exchanges[0]["verifier"].encode()).digest())]
        assert exchanges[0]["code"]=="fixture"
    page.close()


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ["CHROMIUM"])
    for mode in ("off","missing","fragment","cancel","denied","success"):
        check(browser,mode)
        print("Intercepted pilot",mode,"passed")
    browser.close()
