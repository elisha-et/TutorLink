"""Meeting readiness. PostgREST filters privately and returns IDs only."""
from datetime import datetime, timezone
from fastapi import HTTPException
from scheduling import read_calendar

# PostgreSQL ARE, case-insensitive. Match the HTTPS join paths in web/src/meeting.js.
JOIN = (
    r"^https://(?:meet[.]google[.]com(?::443)?/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup/[a-z0-9_-]+)"
    r"|(?:[a-z0-9-]+[.])*zoom[.](?:us|com)(?::443)?/(?:[jw]/[0-9]{9,11}|my/[a-z0-9._-]+"
    r"|wc/(?:join/[0-9]{9,11}|[0-9]{9,11}/join)))/?(?:[?#][^[:space:]\\]*)?$"
)
# Existing pending bookings have no marker for this rule. Allow the deployment
# overlap, then recheck on acceptance. New requests always check on creation.
CUTOVER = datetime(2026, 12, 31, 8, tzinfo=timezone.utc)


def ready(db, ids):
    result=set()
    for offset in range(0,len(ids),80):
        chunk=ids[offset:offset+80]
        try:
            rows=read_calendar(lambda:db.table('tutor_profiles').select('id').in_('id',chunk)
                               .filter('scheduling_link','imatch',JOIN).execute().data)
            result.update(row['id'] for row in rows)
        except Exception:
            raise HTTPException(503,"Couldn't check meeting availability. Please retry.") from None
    return result


def require(db, tutor_id, actor):
    if tutor_id not in ready(db,[tutor_id]):
        raise HTTPException(409, "Add a Google Meet or Zoom link in My profile before accepting."
                            if actor==tutor_id else "This tutor needs to set a meeting link before booking.")


def check_confirmation(db, row, operation, actor):
    if operation in ('accept','approve') and row['status']=='pending':
        created = row.get('created_at')
        if created and datetime.fromisoformat(created)<CUTOVER:
            return
        require(db,row['tutor_id'],actor)
