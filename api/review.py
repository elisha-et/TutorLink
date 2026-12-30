"""Isolated review entrypoint. Never run this service with production credentials."""
import os

from fastapi.responses import JSONResponse
from supabase import create_client

import main
import review_luna

if (os.environ.get("REVIEW_MODE") != "true" or main.SUPABASE_SERVICE_KEY
        or os.getenv("ENABLE_LUNA_CHECK")=="true" or not main.SUPABASE_URL
        or main.SUPABASE_URL != f"https://{os.environ['REVIEW_PROJECT']}.supabase.co"):
    raise RuntimeError("Review environment is not isolated")

client = create_client(main.SUPABASE_URL, os.environ["REVIEW_ANON_KEY"])
session = client.auth.sign_in_with_password({
    "email": os.environ["REVIEW_SERVER_EMAIL"],
    "password": os.environ["REVIEW_SERVER_PASSWORD"],
})
if not session.user or session.user.role != "review_server":
    raise RuntimeError("Review database role required")
main.supabase = client
app = main.app
app.state.synthetic_evidence = True
review_luna.install(app, main.get_current_user, client, main.user_has_role)


@app.middleware("http")
async def synthetic_only(request, call_next):
    if request.method == "POST" and request.url.path.startswith("/tutors/transcript"):
        return JSONResponse({"detail": "Files are disabled in this review."}, 403)
    return await call_next(request)
