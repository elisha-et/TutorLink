from unittest.mock import MagicMock
import pytest
from fastapi.testclient import TestClient
import main
from privacy import evidence, owned_extension, validate_file, HTTPException


@pytest.fixture
def db(monkeypatch):
    mock = MagicMock()
    monkeypatch.setattr(main, "supabase", mock)
    user = mock.auth.get_user.return_value.user
    user.email = "test@bison.howard.edu"
    user.id = "t"
    user.email_confirmed_at = True
    monkeypatch.setattr(main, "get_user_roles", lambda _: ["tutor", "student"])
    mock.table().select().in_().filter().execute().data=[{"id":"t"},{"id":"other"}]
    mock.rpc.return_value.execute.return_value.data=True
    return mock


client = TestClient(main.app, headers={"Authorization": "Bearer synthetic"})


@pytest.mark.parametrize("actor,old,new,code", [
    ("s","pending","accepted",403), ("t","pending","accepted",200),
    ("t","accepted","declined",409), ("s","accepted","closed",200),
    ("x","pending","declined",403), ("t","pending","closed",403)])
def test_transition(db, actor, old, new, code):
    db.auth.get_user.return_value.user.id = actor
    db.table().select().eq().single().execute().data = dict(student_id="s", tutor_id="t", status=old)
    assert client.patch("/help-requests/1",json={"status":new}).status_code == code


def test_auth(db):
    db.auth.get_user.return_value.user.email = "test@example.org"
    assert client.get("/me/roles").status_code == 403
    db.auth.get_user.side_effect = ValueError()
    assert client.get("/me/roles").status_code == 401


def test_private(db):
    db.auth.get_user.return_value.user.id='other'
    db.table().select().eq().single().execute().data = dict(id="t", scheduling_link="private", transcript_verification_status="pending")
    db.rpc.return_value.execute.return_value.data = {}
    assert set(client.get("/tutors/t").json()) == {"tutor_id","name","bio","subjects","availability","is_verified","courses","legacy","rating"}
    with pytest.raises(HTTPException):
        owned_extension("t", "other/00000000-0000-4000-8000-000000000001.pdf")
    with pytest.raises(HTTPException):
        validate_file(b"invalid","png",100)


def test_badge():
    row = dict(course_name="Test",matches_subject="Test",grade="A",grade_points=4)
    result = dict(overall_status="verified",authenticity_score=.9,verified_courses=[row])
    assert evidence(result,["Test"])["overall_status"] == "verified"
    assert evidence(result,["Test","Other"])["overall_status"] == "rejected"
    row["grade"] = "C"
    assert evidence(result,["Test"])["overall_status"] == "rejected"


def test_foreign_path_never_downloaded(db, monkeypatch):
    db.table().select().eq().single().execute().data = {
        "transcript_file_url": "other/00000000-0000-4000-8000-000000000001.pdf"}
    assert client.post("/tutors/transcript/verify").status_code == 410
    db.storage.from_.assert_not_called()


def test_contact_gate(db):
    row = dict(student_id="s", tutor_id="t", status="pending")
    db.table().select().eq().single().execute().data = row
    assert client.get("/help-requests/1/contact").status_code == 403
    row["status"] = "accepted"
    db.auth.get_user.return_value.user.id = "other"
    assert client.get("/help-requests/1/contact").status_code == 403


def test_unconfirmed_and_confusing_domains(db):
    user = db.auth.get_user.return_value.user
    user.email_confirmed_at = None
    assert client.get("/me/roles").status_code == 403
    user.email_confirmed_at = True
    user.email = 'test@bison.howard.edu.example.org'
    assert client.get("/me/roles").status_code == 403


def test_paused_upload_and_legacy_status(db, monkeypatch):
    monkeypatch.delenv('ENABLE_COURSE_EVIDENCE',raising=False)
    response = client.post('/tutors/transcript/upload', files={'file': ('synthetic.pdf', b'%PDF-', 'application/pdf')})
    assert response.status_code == 410
    db.storage.from_.assert_not_called()
    db.table().select().eq().single().execute().data = {
        'transcript_file_url':'synthetic', 'transcript_verification_status':'verified',
        'transcript_verification_data':{'fixture': True},
    }
    db.reset_mock()
    assert client.get('/tutors/transcript/status').status_code == 410
    assert not client.get('/me/course-evidence').json()['enabled']
    assert client.post('/me/course-evidence').status_code==503
    db.table().select().eq().single().execute.assert_not_called()


def test_concurrent_resolution(db):
    db.table().select().eq().single().execute().data = dict(student_id='s',tutor_id='t',status='pending')
    db.table().update().eq().eq().execute().data = []
    assert client.patch('/help-requests/1', json={'status':'accepted'}).status_code == 409


def test_catalog():
    from catalog import resolve
    rows = client.get("/courses").json()
    assert len(rows) == len({r["code"] for r in rows}) == 2549
    assert len({r["department"] for r in rows}) == 158
    assert all(set(r)=={"code","department","title","aliases"} for r in rows)
    assert resolve("orgo") == {"CHEM 141","CHEM 142"}
    assert resolve("calc") == {"MATH 156","MATH 157","MATH 158"}
    for variant in ("math156","MATH-156","calc1","calc i","calculus 1"):
        assert resolve(variant) == {"MATH 156"}
    assert resolve("chem 3") == {"CHEM 003"}
    assert resolve("PHYS-014") == {"PHYS 014"}
    assert not resolve("MATH 1560")


def test_exact_search(db):
    db.auth.get_user.return_value.user.id="other"
    row=dict(id="t", course_codes=["MATH 156","CHEM 141","UNKNOWN"], verified_codes=["MATH 156","MATH 157"])
    query=db.table().select().neq()
    query.execute().data=query.contains().execute().data=[row]
    def search(term, verified=False):
        return client.get("/tutors/search",params=dict(course=term,verified_only=verified)).json()
    assert not search("MATH 157") and not search("MATH 15")
    assert not search("orgo",True) and not search("CHEM 141",True)
    result=search("calc",True)[0]
    assert [c["verified"] for c in result["courses"]]==[True,False]
    assert not result["is_verified"]
    query.execute().data=[dict(id="t",legacy=["Python","MATH 156"],is_verified=True)]
    assert search("Python") and not search("Python",True)
    assert not search("calc")


def test_course_request(db,monkeypatch):
    from uuid import uuid4
    tutor=str(uuid4())
    db.table().select().in_().filter().execute().data=[{"id":tutor}]
    row=dict(id=tutor, course_codes=["CHEM 141"])
    db.table().select().eq().execute().data=[row]
    db.rpc.return_value.execute.return_value.data=dict(id="new", status="pending")
    assert client.post("/help-requests",json=dict(tutor_id=tutor,course_code="CHEM 141")).status_code==400
    def submit(**kwargs):
        return client.post("/help-requests",json=dict(tutor_id=tutor,start="2027-01-01T14:00:00Z",**kwargs)).status_code
    assert submit(course_code="CHEM 142")==400
    assert submit(course_code="orgo")==400
    assert submit(course_code="CHEM 141",verified=True)==200
    payload=db.rpc.call_args.args[1]["payload"]
    assert payload["subject"]=="CHEM 141 · Organic Chemistry I" and "verified" not in payload
    row.update(course_codes=None,legacy=["Statistics"])
    assert submit(subject="Statistics")==200
    assert submit(course_code="CHEM 141")==400
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["tutor"])
    assert submit(subject="Statistics")==403
    assert TestClient(main.app).post("/help-requests",json=dict(tutor_id=tutor,course_code="CHEM 141")).status_code==401


def photo_bytes(fmt="PNG",side=100):
    from io import BytesIO
    from PIL import Image
    stream=BytesIO()
    meta = Image.Exif()
    meta[270]="hidden"
    Image.new("RGB",(side,side),"red").save(stream,format=fmt,exif=meta)
    return stream.getvalue()


def test_photo_consent_and_identity(db):
    import base64
    from PIL import Image
    import io
    path="/me/photo/student?owner_id=other"
    headers={"content-type":"image/png","x-photo-revision":"empty","x-photo-source":"upload","x-photo-visibility":"requests","x-photo-replace":"both-profiles"}
    data=photo_bytes()
    assert TestClient(main.app).put(path,content=data,headers=headers).status_code==401
    assert client.put(path,content=data).status_code==409
    assert client.put(path,content=data,headers={**headers,"x-photo-visibility":"invalid"}).status_code==400
    assert client.put(path,content=data,headers=headers).status_code==204
    row=db.rpc.call_args.args[1]
    assert row["p_owner"]=="t" and row["p_role"]=="student" and row["p_mode"]=="requests"
    result=base64.b64decode(row["p_picture"])
    assert b"hidden" not in result and Image.open(io.BytesIO(result)).size==(320,320)
    assert client.delete(path,headers=headers).status_code==204
    params=db.rpc.call_args.args[1]
    assert params["p_owner"]=="t" and params["p_source"]=="remove"


def test_invalid_photo(db,monkeypatch):
    headers={"content-type":"image/png","x-photo-revision":"empty","x-photo-source":"upload","x-photo-visibility":"public","x-photo-replace":"both-profiles"}
    for data,status in [(b"bad",422),(photo_bytes("JPEG"),422),(photo_bytes(side=16),422),(b"x"*(main.MAX_BYTES+1),413)]:
        assert client.put("/me/photo/tutor",content=data,headers=headers).status_code==status
    db.rpc.assert_not_called()
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["student"])
    assert client.delete("/me/photo/tutor").status_code==403
    assert client.get("/help-requests/00000000-0000-4000-8000-000000000001/photo").status_code==403


def test_photo_reads(db):
    from uuid import uuid4
    key=str(uuid4())
    assert TestClient(main.app).get(f"/help-requests/{key}/photo").status_code==401
    rows=db.table().select().eq().eq().limit().execute()
    rows.data=[]
    assert client.get(f"/help-requests/{key}/photo").status_code==204
    db.table.assert_called_with("request_photos")
    db.table().select().eq.assert_called_with("request_id",key)
    db.table().select().eq().eq.assert_called_with("tutor_id","t")
    rows.data=[{"jpeg":"YQ=="}]
    assert "no-store" in client.get(f"/help-requests/{key}/photo").headers["cache-control"]
    db.table().select().eq().limit().execute().data=[]
    assert client.get("/photos/tutors/"+key).status_code==204
    db.table.assert_called_with("directory_photos")


@pytest.mark.parametrize("role,peer", [("student","tutor"), ("tutor","student")])
def test_request_names_batched(db,role,peer):
    rows = db.table().select().eq().order().execute()
    rows.data = [dict(id=i, subject="MATH 156", student_id="s", tutor_id="t",
                      status="pending", created_at="now") for i in range(8)]
    key = peer[0]
    db.table().select().in_().execute().data = [dict(id=key,name="Peer")]
    db.reset_mock()
    resp = client.get("/help-requests?as_role="+role)
    assert resp.status_code == 200 and len(resp.json()) == 8
    db.table().select().eq.assert_called_once_with(role+"_id","t")
    db.table().select().in_.assert_called_once_with("id",[key])
    assert all(row[peer+"_name"]=="Peer" and role+"_id" not in row for row in resp.json())


def test_photo_interrupted_read(db):
    read = db.table().select().eq().eq().limit().execute
    read.side_effect = [main.httpx.ReadError("interrupted"), MagicMock(data=[])]
    path = "/help-requests/00000000-0000-4000-8000-000000000001/photo"
    assert client.get(path).status_code == 204
    assert read.call_count == 2
    read.reset_mock()
    read.side_effect = ValueError()
    assert client.get(path).status_code == 503
    assert read.call_count == 1


@pytest.mark.parametrize("fmt,mime", [("JPEG", "image/jpeg"), ("PNG", "image/png")])
def test_still_photo_metadata_and_orientation(db, fmt, mime):
    import base64
    from io import BytesIO
    from PIL import Image, ImageCms
    original = Image.new("RGB", (160, 100), "blue")
    original.paste("red", (0, 0, 80, 100))
    exif = Image.Exif()
    exif[274] = 6
    exif[270] = "fixture-only"
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    src = BytesIO()
    original.save(src, fmt, exif=exif, icc_profile=profile, progressive=True)
    headers = {"content-type":mime, "x-photo-revision":"empty","x-photo-source":"upload","x-photo-visibility":"public","x-photo-replace":"both-profiles"}
    assert client.put("/me/photo/tutor", content=src.getvalue(), headers=headers).status_code == 204
    stored = base64.b64decode(db.rpc.call_args.args[1]["p_picture"])
    with Image.open(BytesIO(stored)) as result:
        assert result.format == "JPEG" and result.size == (320,320)
        assert not result.getexif() and "icc_profile" not in result.info
        assert result.getpixel((160,60))[0] > 235
        assert result.getpixel((160,260))[2] > 235


def test_photo_boundaries_and_animated_png(db):
    from io import BytesIO
    from PIL import Image
    headers = {"content-type":"image/jpeg", "x-photo-revision":"empty","x-photo-source":"upload","x-photo-visibility":"requests","x-photo-replace":"both-profiles"}
    for size, expected in [((64,64),204), ((63,64),422), ((6000,64),204), ((6001,64),422),
                           ((4000,4000),204), ((4001,4000),422)]:
        buf = BytesIO()
        Image.new("RGB",size,"teal").save(buf,"JPEG")
        assert client.put("/me/photo/student",content=buf.getvalue(),headers=headers).status_code == expected
    db.reset_mock()
    buf = BytesIO()
    Image.new("RGB",(100,100),"red").save(buf,"PNG",save_all=True,
        append_images=[Image.new("RGB",(100,100),"blue")],duration=500)
    headers["content-type"] = "image/png"
    assert client.put("/me/photo/student",content=buf.getvalue(),headers=headers).status_code == 422
    headers["content-type"] = "image/jpeg"
    for bad in [photo_bytes("JPEG")[:-2],photo_bytes("PNG")]:
        assert client.put("/me/photo/student",content=bad,headers=headers).status_code == 422
    db.rpc.assert_not_called()


def test_photo_settings_and_consent(db,monkeypatch):
    path="/me/photo/student"
    assert TestClient(main.app).get(path+"/settings").status_code==401
    db.table().select().eq().limit().execute().data=[dict(student="YQ==", tutor=None,private=None,revision="old",student_shared=True,tutor_mode="private")]
    result=client.get(path+"/settings?owner_id=other")
    assert result.json()["picture"]=="YQ==" and "no-store" in result.headers["cache-control"]
    db.table().select().eq.assert_called_with("owner_id","t")
    assert client.get("/me/photo/tutor").content==b"a"
    headers={"x-photo-revision":"old","x-photo-source":"saved","x-photo-visibility":"public"}
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["student"])
    assert client.put(path,headers=headers).status_code==403
    assert client.get("/me/photo/tutor/settings").status_code==403
    assert client.put(path,headers={**headers,"x-photo-visibility":"private"},content=b"bad").status_code==400
    db.rpc.assert_not_called()
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["student","tutor"])
    assert client.put(path,headers=headers).status_code==403
    assert client.put(path,headers={**headers,"x-photo-visibility":"both"}).status_code==400
    headers["x-photo-visibility"]="requests"
    assert client.put(path,headers=headers).status_code==204
    params=db.rpc.call_args.args[1]
    assert params["p_picture"] is None and params["p_mode"]=="requests" and params["p_role"]=="student"
    db.rpc.return_value.execute.return_value.data=False
    assert client.put(path,headers=headers).status_code==409
    assert client.delete(path,headers=headers).status_code==409


def test_dual_role_cannot_request_self(db):
    from uuid import uuid4
    uid=str(uuid4())
    db.auth.get_user.return_value.user.id=uid
    db.table().select().in_().filter().execute().data=[{"id":uid},{"id":"other"}]
    me=dict(id=uid,course_codes=["MATH 156"])
    other=dict(id="other",course_codes=["MATH 156"])
    q=db.table().select()
    q.execute().data=q.neq().execute().data=[me,other]
    q.neq().contains().execute().data=[me]
    q.eq().single().execute().data=me
    assert len(TestClient(main.app).get("/tutors/search").json())==2
    assert [row["tutor_id"] for row in client.get("/tutors/search").json()]==["other"]
    assert client.get("/tutors/search?course=MATH156").json()==[]
    assert client.get("/tutors/search",headers={"Authorization":"broken"}).status_code==401
    assert client.get("/tutors/"+uid).status_code==404
    assert TestClient(main.app).get("/tutors/"+uid).status_code==200
    assert client.post("/help-requests",json={"tutor_id":uid,"course_code":"MATH 156"}).status_code==400
    db.table().insert.assert_not_called()


def test_schedule_validation(db,monkeypatch):
    from datetime import timedelta
    from scheduling import today
    hours=dict(week=[[[600,660],[660,720]]] + [[]]*6, revision=0, dates={})
    assert client.put("/availability",json=hours).json()["week"][0]==[[600,720]]
    for spans in ([[600,660],[630,720]], [[600,600]], [[-30,30]], [[620,720]], [[1380,1470]]):
        assert client.put("/availability",json={**hours,"week":[spans]+[[]]*6}).status_code==422
    past=str(today()-timedelta(days=1))
    assert client.put("/availability",json={**hours,"dates":{past:[]}}).status_code==422
    assert client.get("/tutors/search?day="+past).status_code==400
    assert TestClient(main.app).get("/availability").status_code==401
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["student"])
    assert client.put("/availability",json=hours).status_code==403


def test_scheduled_request_privacy(db):
    from datetime import datetime,timedelta,timezone
    key="00000000-0000-4000-8000-000000000001"
    path="/sessions/"+key
    body=dict(op="approve",revision=1)
    assert TestClient(main.app).post(path,json=body).status_code==401
    assert TestClient(main.app).get(path+"/calendar").status_code==401
    row=dict(student_id="s",tutor_id="other",status="pending",booking=dict(
        start=(datetime.now(timezone.utc)+timedelta(days=1)).isoformat(),minutes=60,revision=1))
    db.table().select().eq().limit().execute().data=[row]
    assert client.get(path+"/calendar").status_code==404
    assert client.post(path,json=body).status_code==404
    row["tutor_id"]="t"
    assert client.get(path+"/calendar").status_code==409
    assert client.post(path,json=dict(op="propose",revision=1,start="2027-01-01T12:00",minutes=60)).status_code==422
    db.table().select().eq().single().execute().data=row
    assert client.patch("/help-requests/"+key,json={"status":"accepted"}).status_code==409
    row["status"]="accepted"
    response=client.get(path+"/calendar")
    assert response.status_code==200 and "DTSTART:" in response.text and "DTEND:" in response.text
    assert "BEGIN:VEVENT\r\n" in response.text and "no-store" in response.headers["cache-control"]
    row["status"]="closed"
    assert client.get(path+"/calendar").status_code==409


def test_windows(db):
    body = dict(week=[[]]*7, dates={}, revision=0, starts_on="2027-02-03",
                ends_on="2027-02-03", breaks=[["2027-04-01","2027-04-30"]])
    assert client.put("/availability",json=body).json()=={**body,"revision":1}
    assert client.put("/availability",json={**body,"ends_on":None}).status_code==200
    for change in (dict(ends_on="2027-02-02"),dict(starts_on=None),
                   dict(breaks=[["2027-04-02","2027-04-01"]]),
                   dict(breaks=body["breaks"]+[["2027-04-30","2027-05-02"]])):
        assert client.put("/availability",json={**body,**change}).status_code==422
    db.table().select().eq().execute().data=[dict(hours={"week":body["week"],"dates":{}},revision=2)]
    existing=client.get("/availability").json()
    assert existing["starts_on"] and existing["ends_on"] is None and existing["breaks"]==[]


def test_calendar_disconnect(db):
    from httpx import RemoteProtocolError
    from scheduling import read_calendar, action
    read = MagicMock(side_effect=[RemoteProtocolError("connection closed"), ["session"]])
    assert read_calendar(read) == ["session"] and read.call_count == 2
    read = MagicMock(side_effect=RemoteProtocolError("closed again"))
    with pytest.raises(HTTPException) as exc:
        read_calendar(read)
    assert exc.value.status_code == 503 and read.call_count == 2
    db.rpc.return_value.execute.side_effect = RemoteProtocolError("unknown outcome")
    with pytest.raises(HTTPException) as exc:
        action(db, "t", "accept", {"revision":1})
    assert exc.value.status_code == 503 and db.rpc.call_count == 1

def test_request_only_tutor_photo(db,monkeypatch):
    key = "00000000-0000-4000-8000-000000000001"
    path = f"/help-requests/{key}/tutor-photo"
    assert TestClient(main.app).get(path).status_code==401
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["tutor"])
    assert client.get(path).status_code==403
    monkeypatch.setattr(main,"get_user_roles",lambda _: ["student","tutor"])
    rows = db.table().select().eq().eq().limit().execute()
    rows.data=[]
    assert client.get(path).status_code==204
    rows.data=[{"jpeg":"YQ=="}]
    r=client.get(path+"?student_id=other")
    assert r.content==b"a" and "no-store" in r.headers["cache-control"] and "Authorization" in r.headers["vary"]
    db.table.assert_called_with("request_tutor_photos")
    db.table().select().eq.assert_called_with("request_id",key)
    db.table().select().eq().eq.assert_called_with("student_id","t")
    headers={"x-photo-visibility":"requests","x-photo-revision":"r","x-photo-source":"saved"}
    assert client.put("/me/photo/tutor",headers=headers).status_code==204
    assert db.rpc.call_args.args[1]["p_role"]=="tutor"
    assert client.put("/me/photo/tutor",headers={**headers,"x-photo-source":"upload"}).status_code==409


def test_inbox(db):
    url = "/notifications"
    notification = "00000000-0000-4000-8000-000000000001"
    change = {"action": "read", "ids": [notification]}
    assert TestClient(main.app).get(url).status_code == 401
    assert TestClient(main.app).post(url, json=change).status_code == 401
    db.rpc.return_value.execute.return_value.data = []
    res = client.get(url)
    assert res.json() == [] and "no-store" in res.headers["cache-control"]
    db.rpc.assert_called_with("notification_inbox", dict(actor="t", action="list", ids=[]))
    for bad in [dict(actor="s"), dict(role="student"), dict(action="create"),
                dict(ids=[]), dict(ids=["bad"]), dict(ids=[notification]*101)]:
        assert client.post(url, json={**change, **bad}).status_code == 422
    for action in ("read", "dismiss"):
        assert client.post(url, json=dict(change, action=action)).status_code == 200
        db.rpc.assert_called_with("notification_inbox", dict(actor="t", action=action, ids=[notification]))
    db.rpc.return_value.execute.return_value.data = {"missing": True}
    assert client.post(url, json=change).status_code == 404
    db.rpc.side_effect = RuntimeError("private")
    res = client.get(url)
    assert res.status_code == 503 and "private" not in res.text


def test_session_reports(db):
    url = "/sessions/00000000-0000-4000-8000-000000000002/outcome"
    data = dict(op="rate", round=2, choice=4)
    assert TestClient(main.app).post(url, json=data).status_code == 401
    for bad in [dict(actor="someone"), dict(course_code="MATH 156"), dict(tutor_id="other"),
                dict(choice=0), dict(choice=6), dict(choice=True), dict(choice=1.1),
                dict(op="report", choice=2), dict(op="follow_up", choice=1), dict(round=0)]:
        assert client.post(url, json={**data, **bad}).status_code == 422
    db.rpc.assert_not_called()
    assert client.post(url, json=dict(op="report", round=3, choice=1)).status_code == 409
    db.rpc.assert_not_called()
    db.rpc.return_value.execute.return_value.data = "unresolved"
    for op in ["report", "rate"]:
        closed = client.post(url, json=dict(op=op, round=2, choice=1))
        assert closed.status_code == 409 and "unresolved" in closed.json()["detail"]
    db.rpc.return_value.execute.return_value.data = {"stars": 4}
    result = client.post(url, json=data)
    assert result.json() == {"stars": 4} and "no-store" in result.headers["cache-control"]
    db.rpc.assert_called_with("outcome_action", dict(actor="t", target=url.split("/")[2], op="rate", expected=2, choice=4))
    for error, code in [("forbidden",403), ("ineligible",409), ("stale",409)]:
        db.rpc.return_value.execute.return_value.data = error
        assert client.post(url, json=data).status_code == code
    db.rpc.side_effect = RuntimeError("private")
    assert client.post(url, json=data).status_code == 503


def test_course_ratings(db):
    db.table().select().execute().data = [dict(id="t", course_codes=["CHEM 141", "MATH 156"])]
    db.rpc.return_value.execute.return_value.data = {"t": {
        "overall": dict(count=3, average=4.33, completed=4),
        "CHEM 141": dict(count=2, average=4, completed=3),
        "MATH 157": dict(count=1, average=5, completed=1)}}
    res = TestClient(main.app).get("/tutors/search?course=orgo").json()[0]
    assert res["rating"]["average"] == 4.33
    orgo, calc = res["courses"]
    assert orgo["rating"]["count"] == 2 and orgo["matched"]
    assert calc["rating"]["average"] is None and not calc["matched"]
    db.rpc.side_effect = RuntimeError("unavailable")
    assert TestClient(main.app).get("/tutors/search").json()[0]["ratings_unavailable"]


def test_private_meeting(db):
    link='https://meet.google.com/abc-defg-hij'
    db.table().select().eq().single().execute().data=dict(student_id='s',tutor_id='t',status='accepted',
        name='Example',scheduling_link=link)
    for who in ('s','t'):
        db.auth.get_user.return_value.user.id=who
        r=client.get('/help-requests/1/contact')
        assert r.json()['tutor']['scheduling_link']==link and 'no-store' in r.headers['cache-control']
    for status in ('pending','closed','declined'):
        db.table().select().eq().single().execute().data['status']=status
        assert client.get('/help-requests/1/contact').status_code==403


def test_meeting_required_for_listing_and_new_requests(db):
    from uuid import uuid4
    tutor=str(uuid4())
    row=dict(id=tutor,course_codes=['MATH 156'])
    q=db.table().select()
    q.execute().data=q.eq().execute().data=[row]
    q.eq().single().execute().data=row
    ready=q.in_().filter().execute()
    ready.data=[]
    db.rpc.reset_mock()
    public=TestClient(main.app)
    assert public.get('/tutors/search').json()==[]
    assert public.get('/tutors/'+tutor).status_code==404
    request=dict(tutor_id=tutor,course_code='MATH 156',start='2027-01-03T14:00:00Z')
    assert client.post('/help-requests',json=request).status_code==409
    db.rpc.assert_not_called()
    ready.data=[dict(id=tutor)]
    db.rpc.return_value.execute.return_value.data={}
    assert public.get('/tutors/search').json()[0]['tutor_id']==tutor
    assert 'scheduling_link' not in public.get('/tutors/'+tutor).text
    assert client.post('/help-requests',json=request).status_code==200


@pytest.mark.parametrize('op',['accept','approve'])
def test_meeting_recheck_and_grandfathering(db,op):
    row=dict(student_id='s',tutor_id='t',status='pending',booking={'revision':1},
             created_at='2027-01-01T00:00:00+00:00')
    q=db.table().select()
    q.eq().limit().execute().data=[row]
    q.in_().filter().execute().data=[]
    db.rpc.return_value.execute.return_value.data={'status':'accepted'}
    db.rpc.reset_mock()
    def act():
        return client.post('/sessions/00000000-0000-0000-0000-000000000001',json=dict(op=op,revision=1))
    assert act().status_code==409
    db.rpc.assert_not_called()
    row['status']='accepted'
    assert act().status_code==200
    row.update(status='pending',created_at='2026-12-30T20:00:00+00:00')
    assert act().status_code==200
    row.update(created_at='2027-01-01T00:00:00+00:00')
    q.in_().filter().execute().data=[{'id':'t'}]
    assert act().status_code==200
