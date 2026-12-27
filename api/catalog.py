"""Single catalog for discovery and validation. Only the code identifies a course."""
import json
import re
from collections import defaultdict
from pathlib import Path

SOURCE = Path(__file__).with_name("courses.json")
COURSES = {row["code"]: row for row in json.loads(SOURCE.read_text())}


def normalize(text):
    spaced = re.sub(r"([a-z])(\d)", r"\1 \2", text.lower())
    return re.sub(r"[\s._-]+", " ", spaced).strip()


def canonical(text):
    match = re.fullmatch(r"([a-z]{3,5}) ?(\d{1,3})", normalize(text))
    if match:
        code = f"{match[1].upper()} {match[2].zfill(3)}"
        if code in COURSES:
            return code
    return None


INDEX = defaultdict(set)
for code, row in COURSES.items():
    for term in [row["title"], row["department"], *row["aliases"]]:
        INDEX[normalize(term)].add(code)


def resolve(term):
    code = canonical(term)
    return {code} if code else INDEX.get(normalize(term), set())


def public_tutor(row):
    verified = set(row.get("verified_codes") or [])
    codes = [code for code in dict.fromkeys(row.get("course_codes") or []) if code in COURSES]
    courses = [dict(code=code, title=COURSES[code]["title"], verified=code in verified)
               for code in codes]
    legacy = [s for s in row.get("legacy") or [] if s and s.strip()] if row.get("course_codes") is None else []
    return dict(tutor_id=row["id"], name=row.get("name"), bio=row.get("bio"),
                availability=row.get("availability") or [], courses=courses, legacy=legacy,
                # Phase 0 clients must never show a general verified badge.
                subjects=codes or legacy, is_verified=False)


def matches(tutor, term, verified_only):
    codes = resolve(term)
    if any((not term or item["code"] in codes) and
           (not verified_only or item["verified"]) for item in tutor["courses"]):
        return True
    # No legacy string, even a code-shaped one, is an exact course claim.
    return not verified_only and (not term or (not codes and any(
        normalize(s) == normalize(term) for s in tutor["legacy"])))
