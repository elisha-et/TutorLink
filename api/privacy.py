import re
from fastapi import HTTPException

FORMATS = {"pdf": b"%PDF-", "png": b"\x89PNG\r\n\x1a\n", "jpg": b"\xff\xd8\xff"}


def owned_extension(owner, path):
    folder, _, filename = path.partition("/")
    if folder != owner or not re.fullmatch(r"[a-f0-9-]{36}\.(pdf|png|jpe?g)", filename, re.I):
        raise HTTPException(403, "Invalid transcript reference")
    return filename.lower().split(".")[-1].replace("jpeg", "jpg")


def validate_file(content, extension, limit):
    if len(content) > limit or not content.startswith(FORMATS[extension]):
        raise HTTPException(400, "Invalid transcript format or size")


def evidence(result, subjects):
    rejected = {"verified_courses": [], "overall_status": "rejected"}
    if not isinstance(result, dict) or result.get("overall_status") != "verified":
        return rejected
    score = result.get("authenticity_score")
    courses = result.get("verified_courses")
    if type(score) not in (int, float) or not .7 <= score <= 1 or not isinstance(courses, list):
        return rejected
    supported = []
    for row in courses:
        if not isinstance(row, dict):
            return rejected
        name = row.get("course_name")
        points = row.get("grade_points")
        if (isinstance(name, str) and name.strip() and name == row.get("matches_subject")
                and name in subjects and row.get("grade") in ("B+", "A-", "A", "A+")
                and type(points) in (int, float) and 3.3 <= points <= 4):
            supported.append({"course_name": name, "matches_subject": name})
    # The UI has a single badge for the whole profile.
    if not subjects or set(subjects) != {c["course_name"] for c in supported}:
        return rejected
    return {"verified_courses": supported, "overall_status": "verified"}
