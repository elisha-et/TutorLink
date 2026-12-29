"""Disabled by default. No client secret, Microsoft token or profile data is returned."""
import os
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, SecretStr

PILOT = "https://cvxwhrsmvsyowyyhpppf.supabase.co"


class Exchange(BaseModel):
    code: SecretStr
    verifier: SecretStr


def routes(database, authenticate):
    router = APIRouter(prefix="/auth/microsoft")

    def ready(request):
        origin = os.getenv("MICROSOFT_PILOT_ORIGIN", "")
        key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
        if (os.getenv("MICROSOFT_PILOT") != "true" or os.getenv("REVIEW_MODE") != "true"
                or os.getenv("SUPABASE_URL") != PILOT or not key.startswith("sb_publishable_")
                or not origin or request.headers.get("origin") != origin):
            return False
        try:
            parsed = urlsplit(origin)
            if (not parsed.hostname or origin != "https://" + parsed.hostname
                    or not parsed.hostname.endswith(".vercel.app") or "*" in origin):
                return False
            settings = httpx.get(PILOT + "/auth/v1/settings", headers={"apikey": key}, timeout=5)
            settings.raise_for_status()
            return (settings.json()["external"]["azure"] is True and
                    database().rpc("microsoft_pilot_ready", {"account_id": None}).execute().data is True)
        except Exception:
            return False

    @router.get("/status")
    def status(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return {"enabled": ready(request)}

    @router.post("/exchange")
    def exchange(body: Exchange, request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        if not ready(request):
            raise HTTPException(404, "Sign-in unavailable")
        code, verifier = body.code.get_secret_value(), body.verifier.get_secret_value()
        if not 1 <= len(code) <= 1024 or not 43 <= len(verifier) <= 128:
            raise HTTPException(400, "Restart sign-in")
        try:
            result = httpx.post(PILOT + "/auth/v1/token?grant_type=pkce",
                                headers={"apikey": os.environ["SUPABASE_PUBLISHABLE_KEY"]},
                                json={"auth_code": code, "code_verifier": verifier}, timeout=12)
            result.raise_for_status()
            session = result.json()
            # Require an OAuth exchange and recheck the actual signed-in account.
            # Only the ordinary Supabase token pair can cross this boundary.
            if not session.get("provider_token"):
                raise ValueError()
            user = authenticate("Bearer " + session["access_token"])
            if (session["user"]["id"] != user["sub"] or
                    database().rpc("microsoft_pilot_ready", {"account_id": user["sub"]}).execute().data is not True):
                raise ValueError()
            return {field: session[field] for field in ("access_token", "refresh_token")}
        except Exception:
            raise HTTPException(403, "Could not verify sign-in", headers={"Cache-Control": "no-store"}) from None

    return router
