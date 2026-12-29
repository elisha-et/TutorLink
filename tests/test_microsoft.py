from unittest.mock import MagicMock
from fastapi.testclient import TestClient
import main
import microsoft_pilot as pilot


def test_microsoft_pilot(monkeypatch):
    origin = "https://review.vercel.app"
    client = TestClient(main.app, headers={"Origin":origin})
    db = MagicMock()
    monkeypatch.setattr(main, "supabase", db)
    get, post = MagicMock(), MagicMock()
    monkeypatch.setattr(pilot.httpx, "get", get)
    monkeypatch.setattr(pilot.httpx, "post", post)
    status = "/auth/microsoft/status"
    exchange = "/auth/microsoft/exchange"
    body = {"code":"synthetic", "verifier":"x"*43}
    monkeypatch.delenv("MICROSOFT_PILOT", raising=False)
    assert not client.get(status).json()["enabled"]
    assert client.post(exchange,json=body).status_code == 404
    get.assert_not_called()
    post.assert_not_called()
    for k,v in dict(MICROSOFT_PILOT="true", REVIEW_MODE="true", SUPABASE_URL=pilot.PILOT,
                    SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture", MICROSOFT_PILOT_ORIGIN=origin).items():
        monkeypatch.setenv(k,v)
    db.rpc.return_value.execute.return_value.data = False
    get.return_value.json.return_value = {"external":{"azure":True}}
    assert not client.get(status).json()["enabled"]
    db.rpc.return_value.execute.return_value.data = True
    get.return_value.json.return_value = {"external":{"azure":False}}
    assert not client.get(status).json()["enabled"]
    get.return_value.json.return_value = {"external":{"azure":True}}
    assert client.get(status).json()["enabled"]
    assert not client.get(status, headers={"Origin":"https://other.vercel.app"}).json()["enabled"]
    payload = {"access_token":"access", "refresh_token":"refresh", "provider_token":"never-return",
               "provider_refresh_token":"also-private", "user":{"id":"pilot"}}
    post.return_value.json.return_value = payload
    user = db.auth.get_user.return_value.user
    user.email_confirmed_at = True
    user.email = "one@bison.howard.edu"
    user.id = "pilot"
    result = client.post(exchange,json=body)
    assert result.json() == {"access_token":"access", "refresh_token":"refresh"}
    assert result.headers["cache-control"] == "no-store"
    db.rpc.assert_called_with("microsoft_pilot_ready", {"account_id":"pilot"})
    db.rpc.side_effect = lambda _,arg: MagicMock(execute=lambda:MagicMock(data=arg["account_id"] is None))
    user.user_metadata = {"oid":"fake", "email_verified":True}
    assert client.post(exchange,json=body).status_code == 403
    db.rpc.side_effect = None
    user.id = "different"
    assert client.post(exchange,json=body).status_code == 403
    user.id = "pilot"
    user.email_confirmed_at = None
    assert client.post(exchange,json=body).status_code == 403
    user.email_confirmed_at = True
    payload.pop("provider_token")
    assert client.post(exchange,json=body).status_code == 403
    monkeypatch.setenv("SUPABASE_URL","https://wrong.example.org")
    assert not client.get(status).json()["enabled"]
    db.table.assert_not_called()
