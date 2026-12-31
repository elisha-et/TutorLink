# main.py — TutorLink API (MVP with Supabase)
# Includes:
# - Supabase JWT verification
# - Tutor profile search
# - Help requests: create, list, update status
# - Multi-role support (users can be both student and tutor)
# - Optional transient course verification
# Note: Auth is handled by Supabase, not this API

import scheduling as sched
import meeting
from datetime import date
from fastapi import FastAPI, Depends, HTTPException, Header, Query
from fastapi.responses import FileResponse
from catalog import SOURCE, COURSES, canonical, matches, public_tutor, resolve
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from typing import Optional, List
import os
import base64
import uuid
import time
import httpx
from typing import Literal
from fastapi import Request, Response
from starlette.concurrency import run_in_threadpool
from photos import thumbnail, MAX_BYTES
from dotenv import load_dotenv
from supabase import create_client, Client
import re
import evidence_routes

load_dotenv()

# ---------------------------
# App & CORS
# ---------------------------
app = FastAPI(title="TutorLink API (MVP)")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def home():
    return {"message": "TutorLink API is up"}

@app.get("/ping")
def ping():
    return {"status": "ok"}

# ---------------------------
# Supabase Client
# ---------------------------
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")


if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
    print("Warning: Supabase environment variables not set")
    supabase: Optional[Client] = None
else:
    supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)

# ---------------------------
app.state.synthetic_evidence = False

# Auth - Verify Supabase JWT
# ---------------------------
def get_current_user(authorization: str = Header(None)) -> dict:
    """
    Verify the Supabase JWT token and return the user payload.
    The token is passed in the Authorization header as 'Bearer <token>'.
    """
    if not authorization or not re.fullmatch(r"Bearer \S+", authorization):
        raise HTTPException(status_code=401, detail="Missing or invalid authorization header")
    
    if not supabase:
        raise HTTPException(503, "Authentication unavailable")
    try:
        user = supabase.auth.get_user(authorization[7:]).user
    except Exception:
        raise HTTPException(401, "Invalid session") from None
    if not user or not user.email_confirmed_at or not re.fullmatch(
        r"[^@\s]+@bison[.]howard[.]edu", user.email or "", re.I | re.ASCII
    ):
        raise HTTPException(403, "Confirmed Howard email required")
    return {"sub": user.id, "email": user.email}


# ---------------------------
# Helper: Get User Roles
# ---------------------------
def get_user_roles(user_id: str) -> List[str]:
    """
    Get user's roles from the profiles table.
    Handles both new (roles array) and legacy (role field) schema.
    """
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase not configured")
    
    profile_response = sched.read_calendar(lambda: supabase.table("profiles").select(
        "role, roles, active_role").eq("id", user_id).single().execute())
    if not profile_response.data:
        raise HTTPException(status_code=404, detail="User profile not found")
    
    profile = profile_response.data
    
    # Use roles array if available, otherwise fall back to legacy role field
    roles = profile.get("roles") or []
    if not roles and profile.get("role"):
        roles = [profile.get("role")]
    
    return roles

def get_active_role(user_id: str) -> str:
    """
    Get user's active role from the profiles table.
    """
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase not configured")
    
    profile_response = supabase.table("profiles").select("role, roles, active_role").eq("id", user_id).single().execute()
    if not profile_response.data:
        raise HTTPException(status_code=404, detail="User profile not found")
    
    profile = profile_response.data
    
    # Use active_role if available, otherwise first role in array, otherwise legacy role
    active_role = profile.get("active_role")
    if not active_role:
        roles = profile.get("roles") or []
        if roles:
            active_role = roles[0]
        else:
            active_role = profile.get("role")
    
    return active_role

def user_has_role(user_id: str, required_role: str) -> bool:
    """
    Check if user has a specific role.
    """
    roles = get_user_roles(user_id)
    return required_role in roles

# ---------------------------
# Schemas
# ---------------------------
class HelpReqIn(BaseModel):
    tutor_id: uuid.UUID  # UUID of the tutor
    subject: str = ""  # legacy clients and unmapped listings
    course_code: Optional[str] = None
    description: str = ""
    start: sched.AwareDatetime | None = None
    minutes: sched.Duration = 30

class HelpReqUpdate(BaseModel):
    status: str  # "pending" | "accepted" | "declined" | "closed"

# ---------------------------
# Tutor Profile Endpoints
# ---------------------------
@app.get("/courses")
def catalog():
    return FileResponse(SOURCE, media_type="application/json",
                        headers={"Cache-Control": "public, max-age=3600"})


FIELDS = "id,name,bio,availability,course_codes,legacy,verified_codes"


def viewer_id(response: Response, authorization: Optional[str] = Header(None)):
    # Personalized results must not be reused across sessions.
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Vary"] = "Authorization"
    return None if authorization is None else get_current_user(authorization)["sub"]


def with_ratings(tutors, term=""):
    if not tutors:
        return tutors
    try:
        summaries = supabase.rpc("tutor_ratings", {
            "tutors": [t["tutor_id"] for t in tutors]
        }).execute().data
        if not isinstance(summaries, dict):
            raise ValueError()
    except Exception:
        # A rating outage must not break the directory or look like no reviews.
        for tutor in tutors:
            tutor["ratings_unavailable"] = True
        return tutors
    matching = resolve(term)
    empty = dict(average=None, count=0, completed=0)
    for tutor in tutors:
        stats = summaries.get(tutor["tutor_id"], {})
        tutor["rating"] = stats.get("overall", empty)
        for course in tutor["courses"]:
            course["rating"] = stats.get(course["code"], empty)
            course["matched"] = course["code"] in matching
    return tutors


@app.get("/tutors/search")
def search_tutors(course: Optional[str] = None, subject: Optional[str] = None,
                  availability: Optional[str] = None, verified_only: bool = False,
                  day: date | None = None, at: int | None = None, minutes: int = 30,
                  viewer: Optional[str] = Depends(viewer_id)):
    term = (course or subject or "").strip()
    when = (availability or "").strip().lower()
    try:
        query = supabase.table("course_tutors").select(FIELDS)
        if viewer:
            query = query.neq("id", viewer)
        if canonical(term):
            query = query.contains("course_codes", [canonical(term)])
        rows = query.execute().data
        results = [t for t in map(public_tutor, rows)
                if t["tutor_id"] != viewer and matches(t, term, verified_only)
                and (not when or any(when in slot.lower() for slot in t["availability"] if slot))]
    except Exception:
        raise HTTPException(503, "Tutor search unavailable. Please retry.")


    ready = meeting.ready(supabase, [t["tutor_id"] for t in results])
    results = [t for t in results if t["tutor_id"] in ready]
    if day:
        times = sched.find(supabase, [t["tutor_id"] for t in results], day, 1, minutes, at)
        results = [dict(t, first_slot=times[t["tutor_id"]][0]) for t in results if times.get(t["tutor_id"])]
    return with_ratings(results, term)


@app.get("/tutors/{tutor_id}")
def get_tutor(tutor_id: str, viewer: Optional[str] = Depends(viewer_id)):
    try:
        row = supabase.table("course_tutors").select(FIELDS).eq("id", tutor_id).single().execute().data
        if row["id"] == viewer or row["id"] not in meeting.ready(supabase,[row["id"]]):
            raise HTTPException(404, "Tutor not found")
        return with_ratings([public_tutor(row)])[0]
    except Exception:
        raise HTTPException(404, "Tutor not found")


evidence_routes.install(app,get_current_user,lambda: supabase,lambda uid,role: user_has_role(uid,role))


# Help Request Endpoints
# ---------------------------
@app.post("/help-requests")
def create_help_request(
    body: HelpReqIn,
    current_user: dict = Depends(get_current_user),
):
    """
    Create a help request from a student to a specific tutor.
    User must have 'student' role (can also be a tutor with student role).
    """
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase not configured")
    
    student_id = current_user.get("sub")
    
    # Verify the requester has student role
    if not user_has_role(student_id, "student"):
        raise HTTPException(
            status_code=403, 
            detail="You need the student role to create help requests. Add it from your profile settings."
        )
    
    if str(body.tutor_id) == student_id:
        raise HTTPException(400, "Choose another tutor")
    rows = supabase.table("course_tutors").select(FIELDS).eq("id", str(body.tutor_id)).execute().data
    if not rows:
        raise HTTPException(400, "Choose another tutor")
    tutor = public_tutor(rows[0])
    if body.course_code and body.subject and canonical(body.subject) != canonical(body.course_code):
        raise HTTPException(400, "Choose exactly one course")
    code = None
    if rows[0].get("course_codes") is not None:
        code = canonical(body.course_code or body.subject)
        if not code or code not in tutor["subjects"]:
            raise HTTPException(400, "Select a course offered by this tutor")
        label = code + " · " + COURSES[code]["title"]
    else:
        label = body.subject.strip()
        if body.course_code is not None or not label or label not in tutor["legacy"]:
            raise HTTPException(400, "Select an existing listing from this tutor")
    if not body.start:
        raise HTTPException(400, "Choose a time on the tutor’s calendar. Reload if necessary.")
    meeting.require(supabase, str(body.tutor_id), student_id)
    return sched.action(supabase, student_id, "request", dict(
        tutor_id=str(body.tutor_id), subject=label, course_code=code, description=body.description,
        start=body.start.isoformat(), minutes=body.minutes))


@app.get("/help-requests")
def list_help_requests(
    response_headers: Response,
    status: Optional[str] = Query(None),
    focus_id: Optional[uuid.UUID] = Query(None),
    as_role: Optional[str] = Query(None, description="View requests as 'student' or 'tutor'"),
    current_user: dict = Depends(get_current_user),
):
    """
    List help requests.
    - If as_role='student': Show requests the user created (as student).
    - If as_role='tutor': Show requests sent to the user (as tutor).
    - If as_role not specified: Use user's active role.
    
    Users with both roles can view both sets of requests by specifying as_role.
    """
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase not configured")
    
    user_id = current_user.get("sub")
    
    response_headers.headers["Cache-Control"] = "private, no-store"
    # Get user's roles and determine which view to show
    user_roles = get_user_roles(user_id)
    
    # Determine which role to use for this request
    view_role = as_role
    if not view_role:
        view_role = get_active_role(user_id)
    
    # Validate the requested role
    if view_role not in ("student", "tutor") or view_role not in user_roles:
        raise HTTPException(
            status_code=403, 
            detail=f"You don't have the {view_role} role"
        )
    
    try:
        # Build query based on role
        if view_role == "student":
            query = supabase.table("help_requests").select("*").eq("student_id", user_id)
        else:  # tutor
            query = supabase.table("help_requests").select("*").eq("tutor_id", user_id)
        
        # Filter by status if provided
        if status:
            query = query.eq("status", status)
        
        response = sched.read_calendar(lambda: query.order("created_at", desc=True).execute())
        
        # A notification can refer to a request beyond the first PostgREST page.
        if focus_id and all(str(r["id"]) != str(focus_id) for r in response.data):
            exact = supabase.table("help_requests").select("*").eq(
                view_role + "_id", user_id
            ).eq("id", str(focus_id))
            if status:
                exact = exact.eq("status", status)
            response.data.extend(sched.read_calendar(lambda: exact.execute()).data)

        # Only fetch names for peers on this user's own requests. Keep the
        # lookup bounded even when the same tutor appears in many rows.
        peer = "tutor" if view_role == "student" else "student"
        peer_ids = list(dict.fromkeys(hr[peer + "_id"] for hr in response.data))
        names = {}
        for start in range(0, len(peer_ids), 75):
            try:
                profiles = sched.read_calendar(lambda offset=start: supabase.table("profiles").select("id,name").in_(
                    "id", peer_ids[offset:offset+75]
                ).execute().data)
                names.update({p["id"]: p["name"] for p in profiles})
            except Exception:
                # Keep the request available even if a name cannot be resolved.
                continue

        items = []
        for hr in response.data:
            item = {
                "id": hr["id"],
                "subject": hr["subject"],
                "course_code": hr.get("course_code"),
                "description": hr.get("description", ""),
                "status": hr["status"],
                "booking": hr.get("booking"),
                "preferred_times": hr.get("preferred_times") or [],
                "created_at": hr.get("created_at"),
            }
            
            other_id = hr[peer + "_id"]
            item[peer + "_id"] = other_id
            item[peer + "_name"] = names.get(other_id) or "Unknown"
            items.append(item)
        
        accepted = [str(r["id"]) for r in items if r["status"] == "accepted" and r["booking"]]
        if accepted:
            try:
                states = supabase.rpc("outcome_state", {"actor": user_id, "ids": accepted}).execute().data
                if not isinstance(states, dict):
                    raise ValueError()
                for item in items:
                    item["outcome"] = states.get(str(item["id"]))
            except Exception:
                for item in items:
                    item["outcome_unavailable"] = True
        return items
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail="Operation failed. Please retry.")

@app.patch("/help-requests/{req_id}")
def update_help_request(
    req_id: str,
    body: HelpReqUpdate,
    current_user: dict = Depends(get_current_user),
):
    """
    Update help request status.
    - Users with tutor role can accept/decline requests sent to them.
    - Users with student role can close their own requests.
    """
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase not configured")
    
    user_id = current_user.get("sub")
    
    valid_statuses = ["pending", "accepted", "declined", "closed"]
    if body.status not in valid_statuses:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {valid_statuses}")
    
    # Get the help request
    hr_response = supabase.table("help_requests").select("*").eq("id", req_id).single().execute()
    if not hr_response.data:
        raise HTTPException(status_code=404, detail="Help request not found")
    
    hr = hr_response.data
    if hr.get("booking"):
        raise HTTPException(409, "Use the session controls. Reload to continue.")
    
    # Get user's roles
    user_roles = get_user_roles(user_id)
    
    # Authorization checks based on roles
    is_student_owner = hr["student_id"] == user_id and "student" in user_roles
    is_tutor_recipient = hr["tutor_id"] == user_id and "tutor" in user_roles
    
    if body.status == "closed":
        # Only the student who created the request can close it
        if not is_student_owner:
            raise HTTPException(status_code=403, detail="Only the student who created this request can close it")
    elif body.status in ["accepted", "declined"]:
        # Only the tutor the request was sent to can accept/decline
        if not is_tutor_recipient:
            raise HTTPException(status_code=403, detail="Only the tutor this request was sent to can accept or decline it")
    else:
        raise HTTPException(status_code=403, detail="Invalid status change")
    
    if hr["status"] != "pending" and not (hr["status"] == "accepted" and body.status == "closed"):
        raise HTTPException(409, "Request already resolved")
    changed = supabase.table("help_requests").update({"status": body.status}).eq(
        "id", req_id
    ).eq("status", hr["status"]).execute()
    if not changed.data:
        raise HTTPException(409, "Request changed. Refresh and retry.")
    return {"ok": True, "status": body.status}


@app.get("/help-requests/{req_id}/contact")
def get_contact_info(
    req_id: str,
    current_user: dict = Depends(get_current_user),
):
    """
    Get contact info for a matched request.
    Only available after request is accepted.
    """
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase not configured")
    
    user_id = current_user.get("sub")
    
    # Get the help request
    hr_response = supabase.table("help_requests").select("*").eq("id", req_id).single().execute()
    if not hr_response.data:
        raise HTTPException(status_code=404, detail="Help request not found")
    
    hr = hr_response.data
    
    # Must be accepted
    if hr["status"] != "accepted":
        raise HTTPException(status_code=403, detail="Contact info only available after request is accepted")
    
    # Must be the student or tutor involved
    if user_id not in [hr["student_id"], hr["tutor_id"]]:
        raise HTTPException(status_code=403, detail="You are not part of this request")
    
    if hr.get("booking") and sched.ended(hr["booking"]):
        raise HTTPException(403, "This session has ended.")

    # Get both profiles
    try:
        student_profile = supabase.table("profiles").select("name, phone").eq("id", hr["student_id"]).single().execute()
        tutor_profile = supabase.table("profiles").select("name, phone").eq("id", hr["tutor_id"]).single().execute()
        tutor_details = supabase.table("tutor_profiles").select("scheduling_link").eq("id", hr["tutor_id"]).single().execute()
        
        # Get emails from auth (would need admin API, so we'll skip for now)
        
        return {
            "student": {
                "name": student_profile.data.get("name"),
                "phone": student_profile.data.get("phone"),
            },
            "tutor": {
                "name": tutor_profile.data.get("name"),
                "phone": tutor_profile.data.get("phone"),
                "scheduling_link": tutor_details.data.get("scheduling_link") if tutor_details.data else None,
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail="Operation failed. Please retry.")

# ---------------------------
# User Profile Endpoints
# ---------------------------
@app.get("/me/roles")
def get_my_roles(current_user: dict = Depends(get_current_user)):
    """
    Get current user's roles and active role.
    """
    user_id = current_user.get("sub")
    
    try:
        roles = get_user_roles(user_id)
        active_role = get_active_role(user_id)
        
        return {
            "roles": roles,
            "active_role": active_role,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail="Operation failed. Please retry.")


# Photo access always goes through the API. No client-chosen owner on writes.
@app.middleware("http")
async def private_images(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.endswith("/contact") or path.startswith(("/photos/", "/me/photo/", "/me/course-evidence", "/tutors/transcript")) or (path.startswith("/help-requests/") and path.endswith(("/photo", "/tutor-photo"))):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers.add_vary_header("Authorization")
        response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def photo_result(query):
    try:
        read = query.limit(1)
        try:
            rows = read.execute().data
        except httpx.TransportError:
            # Retry an interrupted read once, preserving every ownership filter.
            time.sleep(0.15)
            rows = read.execute().data
        headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
        if not rows:
            return Response(status_code=204, headers=headers)
        return Response(base64.b64decode(rows[0]["jpeg"], validate=True),
                        media_type="image/jpeg", headers=headers)
    except Exception:
        raise HTTPException(503, "Photo unavailable.") from None


@app.get("/photos/tutors/{tutor_id}")
def directory_photo(tutor_id: uuid.UUID):
    return photo_result(supabase.table("directory_photos").select("jpeg").eq("owner_id", str(tutor_id)))


@app.get("/help-requests/{req_id}/photo")
def request_photo(req_id: uuid.UUID, current_user: dict = Depends(get_current_user)):
    tutor = current_user["sub"]
    if not user_has_role(tutor, "tutor"):
        raise HTTPException(403, "Tutor role required")
    return photo_result(supabase.table("request_photos").select("jpeg")
                        .eq("request_id", str(req_id)).eq("tutor_id", tutor))


@app.get("/help-requests/{req_id}/tutor-photo")
def requested_tutor_photo(req_id: uuid.UUID, current_user: dict = Depends(get_current_user)):
    student = current_user["sub"]
    if not user_has_role(student, "student"):
        raise HTTPException(403, "Student role required")
    return photo_result(supabase.table("request_tutor_photos").select("jpeg")
                        .eq("request_id", str(req_id)).eq("student_id", student))


def photo_owner(audience: Literal["student","tutor"], current_user: dict = Depends(get_current_user)):
    uid = current_user["sub"]
    roles = get_user_roles(uid)
    if audience not in roles:
        raise HTTPException(403, "Profile role required")
    return {"owner_id": uid, "audience": audience, "roles": roles}


def owner_state(owner):
    try:
        rows = sched.read_calendar(lambda: supabase.table("role_photo_state").select("private,student,tutor,revision,student_shared,tutor_mode")
                .eq("owner_id", owner["owner_id"]).limit(1).execute().data)
        return rows[0] if rows else {"private": None, "student": None, "tutor": None, "revision": "empty","student_shared": False,"tutor_mode": "private"}
    except Exception:
        raise HTTPException(503, "Could not load your photo settings.") from None


@app.get("/me/photo/{audience}/settings")
def photo_settings(response: Response, owner: dict = Depends(photo_owner)):
    response.headers["Cache-Control"] = "private, no-store"
    state = owner_state(owner)
    role = owner["audience"]
    other = "student" if role == "tutor" else "tutor"
    student_mode = "requests" if state["student_shared"] else "private"
    return {"picture": state[role] or state["private"] or state[other],
            "mode": state["tutor_mode"] if role == "tutor" else student_mode,
            "replacement_audience": student_mode if role == "tutor" else state["tutor_mode"],
            "different": bool(state["student"] and state["tutor"] and state["student"] != state["tutor"]),
            "revision": state["revision"]}


@app.get("/me/photo/{audience}")
def own_photo(owner: dict = Depends(photo_owner)):
    state = owner_state(owner)
    image = state[owner["audience"]] or state["private"] or state["tutor"] or state["student"]
    headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    if not image:
        return Response(status_code=204, headers=headers)
    return Response(base64.b64decode(image, validate=True), media_type="image/jpeg", headers=headers)


def commit_photo(owner, revision, source, visibility, picture=None):
    if not revision:
        raise HTTPException(409, "Reload your profile before changing the photo.")
    params = {
        "p_owner": owner["owner_id"], "p_revision": revision,
        "p_source": source, "p_picture": picture,
        "p_role": owner["audience"], "p_mode": visibility,
    }
    try:
        updated = supabase.rpc("save_role_photo", params).execute().data
    except Exception:
        raise HTTPException(503, "Could not update your photo. Please try again.") from None
    if updated is not True:
        raise HTTPException(409, "Your photo settings changed. Reload before saving again.")
    return Response(status_code=204)


@app.put("/me/photo/{audience}", status_code=204)
async def save_photo(request: Request, owner: dict = Depends(photo_owner)):
    visibility = request.headers.get("x-photo-visibility")
    source = request.headers.get("x-photo-source")
    revision = request.headers.get("x-photo-revision")
    if not revision:
        raise HTTPException(409, "Reload your profile to review who can see your photo.")
    if visibility not in ("private", "requests", "public") or source not in ("upload", "saved"):
        raise HTTPException(400, "Reload and choose a visibility setting for this profile.")
    if visibility == "public" and owner["audience"] != "tutor":
        raise HTTPException(403, "Only tutor profiles can publish a photo.")
    if source == "upload":
        # A shared replacement can affect another already opted-in audience.
        # Require the new editor's confirmation even on the private profile.
        if request.headers.get("x-photo-replace") != "both-profiles":
            raise HTTPException(409, "Review where your replacement will be visible.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Choose a photo smaller than 3 MB.")
        data.extend(chunk)
    picture = None
    if source == "upload":
        image = await run_in_threadpool(thumbnail, data, request.headers.get("content-type"))
        picture = base64.b64encode(image).decode("ascii")
    elif data:
        raise HTTPException(400, "Choose one photo source.")
    return await run_in_threadpool(commit_photo, owner, revision, source, visibility, picture)


@app.delete("/me/photo/{audience}", status_code=204)
def remove_photo(request: Request, owner: dict = Depends(photo_owner)):
    return commit_photo(owner, request.headers.get("x-photo-revision"), "remove", "private")

@app.get("/availability")
def my_hours(response: Response, user: dict = Depends(get_current_user)):
    uid = user["sub"]
    if not user_has_role(uid, "tutor"):
        raise HTTPException(403, "Tutor role required.")
    response.headers["Cache-Control"] = "private, no-store"
    rows = supabase.table("tutor_hours").select("hours,revision").eq("tutor", uid).execute().data
    if not rows:
        return dict(revision=0, week=[[] for _ in range(7)], dates={},
                    starts_on=str(sched.today()), ends_on=None, breaks=[])
    hours = rows[0]["hours"]
    hours["dates"] = {k:v for k,v in hours["dates"].items() if k >= str(sched.today())}
    hours.setdefault("starts_on", str(sched.today()))
    hours.setdefault("ends_on", None)
    hours.setdefault("breaks", [])
    return dict(**hours, revision=rows[0]["revision"])


@app.put("/availability")
def set_hours(body: sched.Hours, user: dict = Depends(get_current_user)):
    uid = user["sub"]
    if not user_has_role(uid, "tutor"):
        raise HTTPException(403, "Tutor role required.")
    schedule = body.normalized()
    if not sched.rpc(supabase, "save_hours", dict(actor=uid, expected=body.revision, schedule=schedule)):
        raise HTTPException(409, "Your hours changed elsewhere. Reload before editing.")
    return dict(**schedule, revision=body.revision+1)


@app.get("/slots/{tutor_id}")
def slots(tutor_id: uuid.UUID, response: Response, day: date | None = None,
          minutes: int = 30, days: int = Query(14, ge=1, le=61)):
    response.headers["Cache-Control"] = "no-store"
    uid = str(tutor_id)
    listing = sched.read_calendar(lambda: supabase.table("course_tutors").select("id").eq("id", uid).execute().data)
    if not listing:
        raise HTTPException(404, "Tutor unavailable.")
    return sched.find(supabase, [uid], day or sched.today(), days, minutes).get(uid, [])


@app.post("/sessions/{req_id}")
def session_action(req_id: uuid.UUID, body: sched.Action, user: dict = Depends(get_current_user)):
    actor = user["sub"]
    row = sched.require_role(supabase, req_id, actor, get_user_roles(actor))
    meeting.check_confirmation(supabase,row,body.op,actor)
    if body.op == "propose" and (not body.start or not body.minutes):
        raise HTTPException(400, "Choose a time and duration.")
    return sched.action(supabase, actor, body.op, dict(id=str(req_id),
                        **body.model_dump(mode="json", exclude={"op"})))


@app.get("/sessions/{req_id}/calendar")
def export_calendar(req_id: uuid.UUID, user: dict = Depends(get_current_user)):
    actor = user["sub"]
    row = sched.require_role(supabase, req_id, actor, get_user_roles(actor))
    return sched.calendar(row, req_id)


class InboxAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["read", "dismiss"]
    ids: list[uuid.UUID] = Field(min_length=1, max_length=100)


def inbox(response: Response, user: dict, action="list", ids=()):
    response.headers["Cache-Control"] = "private, no-store"
    try:
        data = supabase.rpc("notification_inbox", {
            "actor": user["sub"], "action": action, "ids": [str(i) for i in ids]
        }).execute().data
    except Exception:
        raise HTTPException(503, "Notifications are temporarily unavailable.") from None
    if not isinstance(data, list):
        raise HTTPException(404, "Notification no longer available.")
    return data


@app.get("/notifications")
def list_notifications(response: Response, user: dict = Depends(get_current_user)):
    return inbox(response, user)


@app.post("/notifications")
def update_notifications(body: InboxAction, response: Response, user: dict = Depends(get_current_user)):
    return inbox(response, user, body.action, body.ids)


class SessionReport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    op: Literal["report", "rate"]
    round: int = Field(strict=True, ge=1, le=2147483647)
    choice: int = Field(strict=True, ge=0, le=5)


@app.post("/sessions/{req_id}/outcome")
def record_outcome(req_id: uuid.UUID, body: SessionReport, response: Response,
                   user: dict = Depends(get_current_user)):
    response.headers["Cache-Control"] = "private, no-store"
    if body.op == "report" and body.round > 2:
        raise HTTPException(409, "Attendance is closed. Refresh your requests.")
    if body.choice not in (range(1, 6) if body.op == "rate" else (0, 1)):
        raise HTTPException(422, "Invalid response")
    try:
        result = supabase.rpc("outcome_action", dict(
            actor=user["sub"], target=str(req_id), op=body.op, expected=body.round, choice=body.choice
        )).execute().data
    except Exception:
        raise HTTPException(503, "Could not confirm the change. Refresh your requests.") from None
    if result == "unresolved":
        raise HTTPException(409, "Attendance is closed as unresolved. Refresh your requests.")
    if result == "forbidden":
        raise HTTPException(403, "This action is unavailable.")
    if not isinstance(result, dict):
        raise HTTPException(409, "This session has changed or isn’t eligible. Refresh your requests.")
    return result
