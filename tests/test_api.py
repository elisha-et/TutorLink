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
    db.table().select().eq().single().execute().data = dict(id="t", scheduling_link="private", transcript_verification_status="pending")
    assert set(client.get("/tutors/t").json()) == {"tutor_id","name","bio","subjects","availability","is_verified"}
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
    monkeypatch.setattr(main, "openai_client", MagicMock())
    db.table().select().eq().single().execute().data = {
        "transcript_file_url": "other/00000000-0000-4000-8000-000000000001.pdf"}
    assert client.post("/tutors/transcript/verify").status_code == 403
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
    monkeypatch.setattr(main, 'openai_client', None)
    response = client.post('/tutors/transcript/upload', files={'file': ('synthetic.pdf', b'%PDF-', 'application/pdf')})
    assert response.status_code == 503
    db.storage.from_.assert_not_called()
    db.table().select().eq().single().execute().data = {
        'transcript_file_url':'synthetic', 'transcript_verification_status':'verified',
        'transcript_verification_data':{'fixture': True},
    }
    data = client.get('/tutors/transcript/status').json()
    assert not data['uploads_enabled'] and data['status'] == 'pending'
    assert data['verification_data'] is None


def test_concurrent_resolution(db):
    db.table().select().eq().single().execute().data = dict(student_id='s',tutor_id='t',status='pending')
    db.table().update().eq().eq().execute().data = []
    assert client.patch('/help-requests/1', json={'status':'accepted'}).status_code == 409
