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
    elif url.path == "/slots/synthetic":
        from datetime import datetime, timedelta
        from zoneinfo import ZoneInfo
        day = datetime.now(ZoneInfo("America/New_York")).replace(hour=10, minute=0, second=0, microsecond=0)
        data = [(day + timedelta(days=n)).isoformat() for n in (1, 35)]
    elif url.path == "/tutors/synthetic":
        data = tutor
    elif url.path == "/notifications":
        data = []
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


def check_photo_upload(page):
    from io import BytesIO
    from PIL import Image, ImageCms
    writes = []
    def photo(route):
        if route.request.method == "OPTIONS":
            return serve(route)
        headers = {"Access-Control-Allow-Origin":"*"}
        if route.request.url.endswith("/settings"):
            return route.fulfill(json={"mode":"private","picture":None,"revision":"empty"},headers=headers)
        if route.request.method == "PUT":
            writes.append(route.request)
            if len(writes) == 1:
                return route.fulfill(status=503,json={"detail":"Could not save your photo."},headers=headers)
        route.fulfill(status=204,headers=headers)

    page.route("**/me/photo/student**", photo)
    page.goto(origin+"/student/profile")
    picker = page.locator(".photo input[type=file]")
    share = page.get_by_text("Share with my tutors",exact=True)
    status = page.locator(".photo [role=alert]")
    def pick(data, mime="image/jpeg"):
        picker.set_input_files(dict(name="fixture.jpg",mimeType=mime,buffer=data))
    def encode(im, fmt="JPEG", **opts):
        stream = BytesIO()
        im.save(stream,fmt,**opts)
        return stream.getvalue()

    pick(encode(Image.new("RGB",(63,100))))
    expect(status).to_contain_text("at least 64")
    pick(b"broken")
    expect(status).to_contain_text("couldn’t be opened")
    pick(encode(Image.new("RGB",(100,100)), "PNG", save_all=True,
                append_images=[Image.new("RGB",(100,100),"blue")]))
    expect(status).to_contain_text("animated")
    picker.evaluate("""el => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(25*1024*1024+1)],"big.jpg",{type:"image/jpeg"}));
      el.files = data.files;
      el.dispatchEvent(new Event("change",{bubbles:true}));
    }""")
    expect(status).to_contain_text("25 MB")
    expect(share).to_have_count(0)
    for im in [Image.new("P",(100,100)),Image.new("RGBA",(90,100)),Image.new("I;16",(90,100))]:
        pick(encode(im, "PNG"), "image/png")
        expect(page.get_by_text("Save privately")).to_be_enabled()
        page.locator(".photo").get_by_text("Cancel",exact=True).click()
    exif = Image.Exif()
    exif[274] = 6
    exif[270] = "private-fixture"
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    im = Image.new("RGB",(8064,6048),"blue")
    im.paste("red",(0,0,4032,6048))
    # The label is wrong, but the image bytes are a real JPEG.
    pick(encode(im,exif=exif,icc_profile=icc), "image/png")
    canvas=page.locator(".photo canvas")
    expect(canvas).to_have_js_property("width",1024,timeout=20000)
    page.get_by_label("Zoom",exact=True).press("End")
    canvas.press("ArrowRight")
    expect(page.get_by_label("Horizontal position")).to_have_value("5")
    page.get_by_text("Reset crop").click()
    expect(page.get_by_label("Zoom",exact=True)).to_have_value("1")
    assert not page.get_by_role("checkbox").first.is_checked()
    page.get_by_label("Share my photo with tutors I request help from").check()
    assert not writes
    share.click()
    expect(status).to_contain_text("Could not save your photo.")
    share.click()
    expect(page.locator(".photo [role=status]")).to_have_text("Photo saved.")
    assert len(writes)==2 and writes[0].post_data_buffer == writes[1].post_data_buffer
    req = writes[1]
    assert req.headers["content-type"]=="image/jpeg" and req.headers["x-photo-visibility"]=="requests" and req.headers["x-photo-replace"]=="both-profiles"
    assert len(req.post_data_buffer) < 3*1024*1024 and b"private-fixture" not in req.post_data_buffer
    with Image.open(BytesIO(req.post_data_buffer)) as result:
        assert result.format=="JPEG" and result.size==(1024,1024)
        assert result.getpixel((512,100))[0] > 230 and result.getpixel((512,900))[2] > 230
    # A legacy pair needs a deliberate choice. Loading, choosing and
    # cancelling must not overwrite either image or carry over publication.
    import base64
    settings=dict(revision="legacy",mode="requests",different=True,replacement_audience="public",
      picture=base64.b64encode(encode(Image.new("RGB",(80,80),"blue"))).decode())
    page.route("**/me/photo/student/settings",lambda r: serve(r) if r.request.method=="OPTIONS"
        else r.fulfill(json=settings,headers={"Access-Control-Allow-Origin":"*"}))
    page.reload()
    panel=page.locator(".photo")
    expect(panel).to_contain_text("two different photos")
    assert not panel.get_by_role("radio").count()
    panel.get_by_text("Edit crop").click()
    expect(panel).to_contain_text("will also be public")
    panel.get_by_text("Cancel",exact=True).click()
    assert len(writes)==2
    panel.get_by_role("checkbox").uncheck()
    panel.get_by_text("Save privately").click()
    expect(panel.locator("[role=status]")).to_have_text("Sharing updated.")
    assert writes[-1].headers["x-photo-source"]=="saved"
    assert writes[-1].headers["x-photo-visibility"]=="private"
    assert not writes[-1].post_data_buffer
    print("Local photo preparation, consent, rejection, orientation, metadata and retry passed")

def check_availability_setup(browser):
    p=browser.new_page()
    p.set_default_timeout(7000)
    empty=[[] for _ in range(7)]
    hours=dict(revision=0,week=empty,breaks=[])
    reads=[]
    def handler(route):
        req=route.request
        path=urlparse(req.url).path
        if path=="/rest/v1/tutor_profiles" and req.method=="POST":
            return route.fulfill(status=204,headers={"Access-Control-Allow-Origin":"*"})
        if req.method!="GET":
            return serve(route)
        headers={"Access-Control-Allow-Origin":"*"}
        if path=="/rest/v1/profiles":
            return route.fulfill(json=[dict(id="student",roles=["tutor"],active_role="tutor",name="Test")],headers=headers)
        if path=="/rest/v1/tutor_profiles":
            return route.fulfill(json=[dict(bio="Tutor",course_codes=["MATH 156"],availability=["Monday"])],headers=headers)
        if path=="/availability":
            reads.append(path)
            return route.fulfill(status=200 if hours and len(reads)>1 else 503,json=hours,headers=headers)
        if path=="/help-requests":
            return route.fulfill(json=[],headers=headers)
        return serve(route)
    p.route("**/*",handler)
    p.goto(origin+"/login")
    p.locator("input[type=email]").fill(account["email"])
    p.locator("input[type=password]").fill("synthetic-test")
    p.locator("input[type=password]").press("Enter")
    setup=p.locator(".checklist")
    expect(setup.get_by_text("Add a meeting link")).to_have_attribute("href","/tutor/profile")
    link=setup.get_by_text("Set your availability")
    expect(link).to_have_attribute("href","/tutor/availability")
    assert len(reads)==2
    expect(p.get_by_text("Edit availability")).to_be_visible()
    for week,end in [(empty,None),([[[540,540]]]+empty[1:],None),([[[540,600]]]+empty[1:],"2000-01-01")]:
        hours.update(revision=1,week=week,ends_on=end)
        p.reload()
        expect(link).to_be_visible()
    hours.update(ends_on=None,starts_on="2099-05-01")
    p.reload()
    expect(setup).to_contain_text("Weekly hours set · Starts")
    hours.update(starts_on="2000-01-01",breaks=[["2000-01-01","2099-05-01"]])
    p.reload()
    expect(setup).to_contain_text("On break through")
    hours.clear()
    p.reload()
    expect(setup.get_by_role("alert")).to_be_visible()
    expect(link).to_have_count(0)
    hours.update(revision=2,week=[[[540,600]]]+empty[1:])
    setup.get_by_text("Retry").click()
    expect(setup.get_by_text("Weekly hours set")).to_be_visible()
    p.close()
    print("Tutor setup, weekly hours, expiry, future dates, breaks and retry passed")


def check_new_role(browser, first, choice):
    from io import BytesIO
    from PIL import Image
    import base64
    second = "tutor" if first=="student" else "student"
    profile = dict(id="student",role=first,roles=[first],active_role=first,name="Test")
    image = BytesIO()
    Image.new("RGB",(320,320),"olive").save(image,"JPEG")
    saved = base64.b64encode(image.getvalue()).decode()
    photos = dict(private=None,student=None,tutor=None,revision="old")
    if choice!="none":
        photos[first]=saved
    writes=[]
    def handler(route):
        req=route.request
        path=urlparse(req.url).path
        headers={"Access-Control-Allow-Origin":"*"}
        if req.method=="OPTIONS":
            headers.update({"Access-Control-Allow-Headers":"*", "Access-Control-Allow-Methods":"GET,PATCH,PUT,POST"})
            headers["Access-Control-Allow-Headers"]=req.headers.get("access-control-request-headers","*")
            return route.fulfill(status=204,headers=headers)
        if path in ("/rest/v1/profiles","/rest/v1/tutor_profiles"):
            if req.method=="PATCH":
                profile.update(req.post_data_json)
            if req.method!="GET":
                return route.fulfill(status=204,headers=headers)
            row=profile if path.endswith("/profiles") else dict(id=profile["id"],course_codes=[],availability=[])
            return route.fulfill(json=row if "object" in req.headers.get("accept","") else [row],headers=headers)
        if path.startswith("/me/photo/"):
            if req.method=="GET":
                return route.fulfill(json=dict(picture=photos[first],mode="private",revision="old"),headers=headers)
            writes.append(req)
            photos[second]=saved
            return route.fulfill(status=204,headers=headers)
        return serve(route)
    p=browser.new_page()
    p.set_default_timeout(6500)
    p.route("**/*",handler)
    p.goto(origin+"/login?next=%2F"+first+"%2Fprofile")
    p.locator("input[type=email]").fill(account["email"])
    p.locator("input[type=password]").fill("synthetic-test")
    p.locator("input[type=password]").press("Enter")
    p.get_by_role("button",name="Become a Tutor" if second=="tutor" else "Add Student Role").click()
    p.wait_for_url(origin+"/"+second+"/profile")
    panel=p.locator(".photo")
    if choice=="none":
        panel.get_by_text("Choose photo").wait_for()
        assert not panel.locator(".photo-offer").count() and not writes
    else:
        panel.get_by_text("Skip for now").wait_for()
        assert not writes and panel.locator("img").get_attribute("src").endswith(saved)
        if choice=="skip":
            panel.get_by_text("Skip for now").click()
            panel.get_by_text("Sharing unchanged.",exact=False).wait_for()
            p.reload()
            panel.get_by_text("Change photo").wait_for()
            assert not writes and not panel.locator(".photo-offer").count()
        else:
            if second=="tutor":
                expect(panel.get_by_role("radio")).to_have_count(3)
                assert not panel.get_by_role("checkbox").count()
                panel.get_by_role("radio",name="Public",exact=False).first.check()
            else:
                assert not panel.get_by_role("radio").count()
                panel.get_by_role("checkbox").check()
            panel.get_by_text("Publish publicly" if second=="tutor" else "Share with my tutors",exact=True).click()
            panel.get_by_text("Sharing updated.").wait_for()
            assert len(writes)==1 and not writes[0].post_data_buffer
            assert writes[0].headers["x-photo-source"]=="saved"
            assert writes[0].headers["x-photo-visibility"]==("public" if second=="tutor" else "requests")
    p.close()


def check_calendar(browser,role,width):
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo
    p=browser.new_page(viewport={"width":width,"height":860},has_touch=True,is_mobile=width<500,timezone_id="Asia/Tokyo")
    p.set_default_timeout(8000)
    start=datetime.now(ZoneInfo("America/New_York")).replace(hour=10,minute=0,second=0,microsecond=0)+timedelta(days=3)
    def item(i,hour,status="accepted"):
        instant=start.replace(hour=hour)
        return dict(id=str(i),subject="Course "+str(i),course_code="MATH "+str(i),status=status,
                    tutor_id="t",student_id="s",student_name="Student Sample",tutor_name="Tutor Sample",
                    booking=dict(start=instant.isoformat(),minutes=60,revision=1))
    second=item(2,21)
    second["booking"]["proposal"]=dict(start=(start+timedelta(days=2)).isoformat(),minutes=60,
        by="tutor" if role=="student" else "student")
    data=[second,item(3,16,"pending"),item(4,13,"closed"),item(1,10)]
    def handler(route):
        req=route.request
        path=urlparse(req.url).path
        headers={"Access-Control-Allow-Origin":"*"}
        if req.method=="OPTIONS":return serve(route)
        if path=="/rest/v1/profiles":
            return route.fulfill(json=[dict(id="student",roles=[role],active_role=role,name="Sample")],headers=headers)
        if path=="/rest/v1/tutor_profiles":
            if req.method=="POST":return route.fulfill(status=204,headers=headers)
            return route.fulfill(json=[dict(course_codes=["MATH 156"],bio="Tutor")],headers=headers)
        if path.endswith('/contact'):
            return route.fulfill(json=dict(student={},tutor=dict(scheduling_link="https://meet.google.com/abc-defg-hij")),headers=headers)
        if path=="/help-requests":
            assert parse_qs(urlparse(req.url).query)["as_role"]==[role]
            return route.fulfill(json=data,headers=headers)
        if path=="/availability":return route.fulfill(json=dict(week=[[]]*7,revision=0),headers=headers)
        if path.endswith(("/tutor-photo","/photo")):
            assert path.endswith("/tutor-photo" if role=="student" else "/photo")
            return route.fulfill(status=204,headers=headers)
        return serve(route)
    p.route("**/*",handler)
    p.goto(origin+"/login")
    p.locator("input[type=email]").fill(account["email"])
    p.locator("input[type=password]").fill("synthetic-test")
    p.locator("input[type=password]").press("Enter")
    day=p.locator(".day-plan")
    expect(day.locator("summary strong")).to_have_text(["MATH 1","MATH 2"])
    expect(day.locator("time")).to_have_text(["10:00 AM · 60 min","9:00 PM · 60 min"])
    expect(day).to_contain_text("Student Sample" if role=="tutor" else "Tutor Sample")
    expect(p.locator(".dates .marked")).to_have_count(1)
    expect(p.locator(".attention summary")).to_have_count(2 if role=="tutor" else 1)
    p.locator(".dates .marked").press("ArrowRight")
    expect(day).to_contain_text("No confirmed sessions")
    p.get_by_role("button",name="Next month").click()
    expect(p.locator(".dates .marked")).to_have_count(0)
    p.get_by_role("button",name="Previous month").click()
    p.locator(".dates .marked").tap()
    p.locator(".attention summary").first.click()
    p.get_by_text("Review in calendar").click()
    expect(day.get_by_text("Approve new time")).to_be_visible()
    expect(day.get_by_text("Download .ics").last).to_be_visible()
    day.get_by_text("View contact",exact=True).last.click()
    meeting=day.locator("a[href^='https://meet.google.com']").last
    expect(meeting).to_be_visible()
    expect(meeting).to_have_text('Meeting link')
    expect(meeting).to_have_attribute('rel','noreferrer')
    for theme in ["dark","light"]:
        p.get_by_role("button",name="Use "+theme+" mode").click()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.close()
    print("Calendar role, times, confirmed revision, attention and keyboard passed",role,width)


def check_guide(page, *, mobile=False, keyboard=False, smooth=True):
    menu = page.get_by_role("button", name="Menu", exact=True)
    if mobile:
        menu.tap()
    link = page.locator("nav").get_by_text("How it Works")
    link.wait_for()
    page.evaluate("""() => {
        window.guideSteps = [];
        window.onscroll = () => window.guideSteps.push(scrollY);
    }""")
    if keyboard:
        link.press("Enter")
    elif mobile:
        link.tap()
    else:
        link.click()
    expect(page).to_have_url(origin+"/#how")
    expect(page.locator("#how")).to_be_focused()
    page.wait_for_function("Math.abs(document.querySelector('#how').getBoundingClientRect().top - 24) < 1.5",timeout=5000)
    expect(page.locator("#guide-title")).to_be_in_viewport()
    if mobile:
        expect(menu).to_have_attribute("aria-expanded","false")
    if smooth:
        assert page.evaluate("guideSteps.some(y => y > 0 && y < scrollY - 2)")
    else:
        assert page.evaluate("guideSteps.every(y => y === 0 || Math.abs(y - scrollY) < 2)"), page.evaluate("guideSteps")


def check_inbox(browser, width):
    from datetime import datetime, timezone
    from uuid import uuid4
    page=browser.new_page(viewport={"width":width,"height":800},has_touch=True)
    page.set_default_timeout(5500)
    current=["student"]
    alerts=[]
    def event(role):
        return dict(id=str(uuid4()),request_id=str(uuid4()),course="MATH 156",role=role,
                    visible_at=datetime.now(timezone.utc).isoformat(),kind="requested" if role=="tutor" else "confirmed")
    student,tutor=event("student"),event("tutor")
    alerts.extend([student,tutor])
    failed=[False]
    def fixture(route):
        req=route.request
        url=urlparse(req.url)
        headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,PATCH",
                 "Access-Control-Allow-Headers":req.headers.get("access-control-request-headers","*")}
        if req.method=="OPTIONS":return route.fulfill(status=204,headers=headers)
        if url.path=="/notifications":
            if failed[0]:return route.fulfill(status=503,headers=headers)
            if req.method=="POST":
                payload=req.post_data_json
                if payload["action"]=="read":
                    for x in alerts:
                        if x["id"] in payload["ids"]:x["read_at"]=x["visible_at"]
                else:
                    alerts[:]=[x for x in alerts if x["id"] not in payload["ids"]]
            return route.fulfill(json=alerts,headers=headers)
        if url.path=="/rest/v1/profiles":
            if req.method=="PATCH":current[0]=req.post_data_json["active_role"]
            return route.fulfill(json=[dict(id="student",roles=["student","tutor"],active_role=current[0],name="Sample")],headers=headers)
        if url.path=="/rest/v1/tutor_profiles":return route.fulfill(status=204,headers=headers)
        if url.path=="/help-requests":
            role=parse_qs(url.query)["as_role"][0]
            entry=tutor if role=="tutor" else student
            return route.fulfill(json=[dict(id=entry["request_id"],subject="Test",status="closed")],headers=headers)
        return serve(route)
    page.route("**/*",fixture)
    page.goto(origin+"/login")
    page.locator("input[type=email]").fill(account["email"])
    page.locator("input[type=password]").fill("synthetic-test")
    page.locator("input[type=password]").press("Enter")
    bell=page.locator(".inbox-bell")
    expect(bell).to_have_accessible_name("Notifications, 2 unread")
    bell.press("Enter")
    page.keyboard.press("Escape")
    expect(bell).to_be_focused()
    for n,entry in enumerate([tutor,student]):
        if n:page.get_by_role("button",name="Use dark mode").click()
        bell.tap()
        panel=page.locator(".inbox-panel")
        expect(panel).to_be_visible()
        box=panel.bounding_box()
        assert box["x"]>=0 and box["x"]+box["width"]<=width
        panel.locator(".inbox-entry").filter(has_text=entry["role"].title()).press("Enter")
        page.wait_for_url("**/"+entry["role"]+"/requests?request="+entry["request_id"])
        expect(page.locator(".request-target")).to_be_focused()
        assert current[0]==entry["role"]
        expect(bell).to_have_accessible_name("Notifications, "+str(1-n)+" unread")
    page.reload()
    expect(bell).to_have_accessible_name("Notifications, 0 unread")
    bell.click()
    page.get_by_label("Dismiss New help request").click()
    expect(page.locator(".inbox-entry")).to_have_count(1)
    page.get_by_text("Clear all").click()
    expect(page.get_by_text("You’re all caught up.")).to_be_visible()
    bell.click()
    failed[0]=True
    bell.click()
    expect(page.get_by_text("Couldn’t refresh notifications.",exact=False)).to_be_visible()
    failed[0]=False
    alerts.append(event("student"))
    page.locator(".inbox-panel").get_by_text("Refresh",exact=True).click()
    page.locator(".inbox-entry").click()
    expect(page.get_by_text("That request is no longer available.",exact=False)).to_be_visible()
    page.close()
    print("Dual-role inbox, exact navigation, dismiss, clear, recovery, stale target passed",width)


def check_outcome(browser,width,disagree=False):
    from uuid import uuid4
    p=browser.new_page(viewport={"width":width,"height":830})
    p.set_default_timeout(6000)
    key=str(uuid4())
    outcome=dict(status="awaiting",round=1,answer=None,previous=None,stars=None,can_rate=False)
    row=dict(id=key,status="accepted",course_code="MATH 156",subject="MATH 156 · Calculus I",
             tutor_id="t",tutor_name="Test Tutor",booking=dict(start="2020-04-15T14:00:00Z",minutes=30,revision=2),outcome=outcome)
    def handler(route):
        req=route.request
        path=urlparse(req.url).path
        headers={"Access-Control-Allow-Origin":"*"}
        if req.method=="OPTIONS":return serve(route)
        if path=="/help-requests":return route.fulfill(json=[row],headers=headers)
        if path=="/sessions/"+key+"/outcome":
            body=req.post_data_json
            assert body["round"]==outcome["round"] and set(body)=={"round","op","choice"}
            if body["op"]=="report":
                if outcome["round"]==1:
                    assert body["choice"]==0
                    outcome.update(status="disputed",previous=False,round=2)
                else:
                    assert body["choice"]==1
                    outcome.update(status="unresolved" if disagree else "completed",answer=True,can_rate=not disagree)
            else:
                assert body["op"]=="rate" and body["choice"]==4
                outcome.update(stars=4,can_rate=False)
            return route.fulfill(json=outcome,headers=headers)
        return serve(route)
    p.route("**/*",handler)
    p.goto(origin+"/login")
    p.locator("input[type=email]").fill(account["email"])
    p.locator("input[type=password]").fill("synthetic-test")
    p.locator("input[type=password]").press("Enter")
    p.locator(".after-session").click()
    target=p.locator(".request-target")
    expect(target).to_be_focused()
    expect(target.locator(".star-picker")).to_have_count(0)
    expect(target.get_by_role("checkbox")).to_have_count(0)
    expect(target.get_by_text("Submit attendance")).to_be_disabled()
    target.get_by_label("It was missed").check()
    target.get_by_text("Submit attendance").click()
    expect(target).to_contain_text("Needs resolution")
    expect(target.get_by_text("Reconfirm attendance")).to_be_disabled()
    expect(target).to_contain_text("One final check")
    target.get_by_label("It happened").check()
    target.get_by_text("Reconfirm attendance").click()
    if disagree:
        expect(target.locator(".status")).to_have_text("Unresolved")
        p.get_by_role("button",name="Unresolved",exact=True).click()
        expect(target).to_contain_text("Attendance is closed")
        expect(target.locator(".outcome input")).to_have_count(0)
        p.reload()
        expect(target.locator(".status")).to_have_text("Unresolved")
        expect(target.locator(".outcome button")).to_have_count(0)
        p.get_by_role("button",name="Use dark mode").click()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.goto(origin)
        p.locator(".agenda").wait_for()
        expect(p.locator(".after-session")).to_have_count(0)
        p.close()
        print("Unresolved history, filter, no further prompts passed",width)
        return
    expect(target.locator(".status")).to_have_text("Review ready")
    p.get_by_role("button",name="Review ready",exact=True).click()
    target.get_by_label("4 stars").press("Space")
    target.get_by_text("Submit rating · 4/5").click()
    expect(target).to_contain_text("You gave 4 out of 5 stars")
    expect(target.locator(".status")).to_have_text("Reviewed")
    expect(p.get_by_role("button",name="Reviewed",exact=True)).to_have_attribute("aria-pressed","true")
    p.get_by_role("button",name="Review ready",exact=True).click()
    expect(p.get_by_text("No sessions ready to review")).to_be_visible()
    p.reload()
    expect(target.locator(".status")).to_have_text("Reviewed")
    expect(target.get_by_role("checkbox")).to_have_count(0)
    expect(target.locator(".star-picker")).to_have_count(0)
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.close()
    print("Attendance, correction and keyboard rating passed",width)


def check_ratings(browser,width):
    p=browser.new_page(viewport={"width":width,"height":815})
    p.set_default_timeout(6000)
    def rated(name,value):
        stats=dict(average=value,count=2 if value else 0,completed=3)
        course=dict(tutor["courses"][0],matched=True,rating=stats)
        return dict(tutor,tutor_id=name,name=name,courses=[course],rating=dict(average=4.5,count=4,completed=5))
    def handler(route):
        path=urlparse(route.request.url).path
        if path=="/tutors/search":
            return route.fulfill(json=[rated("One",3),rated("New",None),rated("Two",5)],headers={"Access-Control-Allow-Origin":"*"})
        if path=="/tutors/Two":
            return route.fulfill(json=rated("Two",5),headers={"Access-Control-Allow-Origin":"*"})
        return serve(route)
    p.route("**/*",handler)
    p.goto(origin+"/browse?q=MATH%20156")
    cards=p.locator(".profile-card")
    expect(cards.nth(1)).to_contain_text("No reviews yet")
    expect(cards.first).to_contain_text("3.0/5 · 2 reviews")
    p.locator(".rating-sort select").select_option("rating")
    expect(cards.locator("h3")).to_have_text(["Two","New","One"])
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    cards.first.click()
    expect(p.locator(".intro .rating")).to_contain_text("4.5/5 · 4 reviews")
    expect(p.locator(".course-list .rating")).to_contain_text("5.0/5 · 2 reviews")
    p.get_by_role("button",name="Use dark mode").click()
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.close()
    print("Course-specific sorting, unrated position and overall rating passed",width)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    for w in (375,1360):
        check_outcome(browser,w)
        check_outcome(browser,w,True)
        check_ratings(browser,w)
        check_inbox(browser,w)
    for role in ("student","tutor"):
        for width in (375,1360):check_calendar(browser,role,width)
    check_availability_setup(browser)
    for first in ("student","tutor"):
        for choice in ("skip","share","none"):
            check_new_role(browser,first,choice)
    print("Both role additions, optional reuse, skipping and absent photo passed")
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
    check_guide(page)
    page.locator(".brand").first.click()
    page.emulate_media(reduced_motion="reduce")
    check_guide(page,keyboard=True,smooth=False)
    page.emulate_media(reduced_motion="no-preference")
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
    def pick():
        expect(page.get_by_text("Continue to request")).to_have_count(0)
        expect(page.locator(".slot-times button")).to_have_count(0)
        page.locator(".dates button:enabled").first.press("Enter")
        page.get_by_role("button",name="10:00 AM",exact=True).press("Enter")
        expect(page.get_by_text("Continue to request")).to_be_visible()
    pick()
    page.get_by_role("button",name="Next month").click()
    expect(page.get_by_text("Continue to request")).to_have_count(0)
    page.get_by_role("button",name="Previous month").click()
    pick()
    target = page.get_by_text("Continue to request").get_attribute("href")
    assert "slot=" in target and "minutes=30" in target
    page.get_by_text("Continue to request").click()
    page.get_by_text("Create an account",exact=True).click()
    assert parse_qs(urlparse(page.url).query)["next"] == [target]
    page.locator(".auth-card a[href^='/login']").first.click()
    page.get_by_role("heading",name="Log in").wait_for()
    page.locator("input[type=email]").fill(account["email"])
    page.locator("input[type=password]").fill("synthetic-test")
    page.locator("input[type=password]").press("Enter")
    expect(page).to_have_url(origin+target)
    send = page.get_by_role("button",name="Request this time")
    expect(send).to_be_enabled()
    page.goto(origin+target.split("&slot=")[0]+"&slot=1")
    expect(page.get_by_text("Your previous time",exact=False)).to_be_visible()
    expect(send).to_be_disabled()
    print("Profile calendar, login continuity and stale slot handling passed")
    first = page.get_by_role("button",name="10:00 AM",exact=True)
    first.press("Enter")
    expect(send).to_be_enabled()
    page.get_by_role("button",name="Next month").press("Enter")
    expect(send).to_be_disabled()
    if not first.count():
        page.get_by_role("button",name="Next month").press("Enter")
    first.press("Enter")
    expect(send).to_be_enabled()
    page.get_by_role("button",name="60 min").press("Enter")
    expect(send).to_be_disabled()
    print("Keyboard calendar navigation and clearing stale selections passed")
    check_photo_upload(page)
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
    expect(page.locator(".day-plan")).to_contain_text("No confirmed sessions")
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
    check_guide(mobile,mobile=True)
    mobile.locator(".brand").first.tap()
    print("Guide smooth scroll, keyboard, reduced motion and mobile menu passed")
    field = mobile.get_by_role("combobox",name="Howard course")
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
