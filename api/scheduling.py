"""Eastern wall-clock availability. Absolute times cross the booking API."""
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo
import uuid
from threading import Lock
from httpx import TransportError

from fastapi import HTTPException, Response
from pydantic import BaseModel, Field, StrictInt, AwareDatetime, model_validator

ET = ZoneInfo("America/New_York")
Duration = Literal[30, 60]
Ranges = list[tuple[StrictInt, StrictInt]]


def today():
    return datetime.now(ET).date()


class Hours(BaseModel):
    week: list[Ranges] = Field(min_length=7, max_length=7)
    dates: dict[date, Ranges] = Field(max_length=90)
    starts_on: date | None = None
    ends_on: date | None = None
    breaks: list[tuple[date, date]] = Field(default_factory=list, max_length=60)
    revision: int = Field(ge=0, le=2147483646)

    @model_validator(mode="after")
    def check(self):
        if self.model_fields_set.intersection({"starts_on","ends_on","breaks"}):
            if not self.starts_on or self.ends_on and self.ends_on < self.starts_on:
                raise ValueError("Choose a start date and an end on or after it.")
        previous = None
        for start, end in sorted(self.breaks):
            if end < start or (previous and start <= previous):
                raise ValueError("Choose separate breaks with an end on or after the start.")
            previous = end
        if any(d < today() or d > today()+timedelta(days=365) for d in self.dates):
            raise ValueError("Choose dates within the next year.")
        for ranges in [*self.week, *self.dates.values()]:
            end = 0
            for a, b in sorted(ranges):
                if not (end <= a < b <= 1440) or a % 30 or b % 30:
                    raise ValueError("Use non-overlapping half-hour ranges.")
                end = b
        return self

    def normalized(self):
        data = self.model_dump(mode="json", exclude={"revision"}, exclude_unset=True)
        for ranges in [*data["week"], *data["dates"].values()]:
            merged = []
            for a, b in sorted(ranges):
                if merged and merged[-1][1] == a:
                    merged[-1][1] = b
                else:
                    merged.append([a, b])
            ranges[:] = merged
        return data


class Action(BaseModel):
    op: Literal["cancel", "decline", "accept", "propose", "approve", "reject", "withdraw"]
    revision: int = Field(gt=0, le=2147483646)
    start: AwareDatetime | None = None
    minutes: Duration | None = None


_read_recovery = Lock()


def read_calendar(fetch):
    """One fresh read after a dropped connection. Never replay a mutation."""
    try:
        return fetch()
    except TransportError:
        # Concurrent HTTP/2 readers can lose the same connection together.
        with _read_recovery:
            try:
                return fetch()
            except TransportError:
                raise HTTPException(503, "Calendar unavailable. Refresh and try again.") from None


def rpc(db, function, args):
    try:
        if function == "find_times":
            return read_calendar(lambda: db.rpc(function, args).execute().data)
        return db.rpc(function, args).execute().data
    except Exception:
        raise HTTPException(503, "Could not reach the calendar. Refresh before trying again.") from None


def find(db, ids, day, days, minutes, at=None):
    if minutes not in (30,60):
        raise HTTPException(400, "Choose a 30 or 60 minute session.")
    if day < today() or day > today()+timedelta(days=60):
        raise HTTPException(400, "Choose a date within the next 60 days.")
    if at is not None and (not 0 <= at < 1440 or at % 30):
        raise HTTPException(400, "Choose a half-hour start time.")
    results = {}
    for i in range(0, len(ids), 100):
        results.update(rpc(db, "find_times", dict(ids=ids[i:i+100], day=str(day),
                       days=days, duration=minutes, minute_of_day=at)))
    return results


def action(db, actor, op, payload):
    result = rpc(db, "session_action", dict(actor=actor, op=op, payload=payload))
    if isinstance(result, dict):
        return result
    messages = {
        "forbidden": "This action is not available to you.",
        "same": "Choose a different time or duration.",
        "past": "The original start time has passed.",
        "duplicate": "You already requested this time. Check My requests.",
        "unavailable": "That time is no longer open. Choose another slot.",
        "conflict": "This overlaps another confirmed session. Choose another time.",
    }
    raise HTTPException(403 if result == "forbidden" else 409,
                        messages.get(result, "The request changed. Refresh and try again."))


def require_role(db, req_id, actor, roles):
    rows = read_calendar(lambda: db.table("help_requests").select(
        "student_id,tutor_id,status,booking,course_code,created_at"
    ).eq("id", str(req_id)).limit(1).execute().data)
    if not rows or not rows[0]["booking"] or not any(
        role in roles and rows[0][role+"_id"] == actor for role in ("student", "tutor")
    ):
        raise HTTPException(404, "Session not found.")
    return rows[0]


def ended(booking):
    return datetime.fromisoformat(booking["start"]) + timedelta(
        minutes=booking["minutes"]) <= datetime.now(timezone.utc)


def calendar(row, req_id: uuid.UUID):
    if row["status"] != "accepted" or ended(row["booking"]):
        raise HTTPException(409, "Only confirmed sessions have a calendar event.")
    b = row["booking"]
    start = datetime.fromisoformat(b["start"]).astimezone(timezone.utc)
    end = start + timedelta(minutes=b["minutes"])
    fmt = "%Y%m%dT%H%M%SZ"
    # No student names, descriptions, phone numbers or arbitrary user text.
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TutorLink//Sessions//EN",
             "BEGIN:VEVENT", f"UID:{req_id}@tutorlink", f"SEQUENCE:{b['revision']}",
             "DTSTAMP:"+datetime.now(timezone.utc).strftime(fmt), "DTSTART:"+start.strftime(fmt),
             "DTEND:"+end.strftime(fmt), "SUMMARY:TutorLink tutoring session",
             "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR", ""]
    return Response("\r\n".join(lines), media_type="text/calendar", headers={
        "Content-Disposition": 'attachment; filename="tutorlink.ics"', "Cache-Control": "private, no-store"})
