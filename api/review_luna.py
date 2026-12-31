"""Installed ONLY on the isolated review entrypoint. No document inputs."""
import os
from fastapi import Depends, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from course_check import evaluate


def diagnostic():
    # Neither account nor file data is used. Exercise the normal policy and
    # Responses contract, including preservation of the minus sign.
    usage = {}
    result, skipped = evaluate([
        "Howard University\nUnofficial Transcript\nName: Test Example\nEmail: review@bison.howard.edu\n"
        "MATH 156 Calculus I 3.00 B\nMATH 157 Calculus II 3.00 B-"
    ], "Test Example", "review@bison.howard.edu", consent=True, demo=True, usage=usage)
    if skipped or result != dict(passed=['MATH 156'],failed=['MATH 157'],method='assisted') or not usage:
        raise HTTPException(502, "The fixed sample did not pass validation.")
    return dict(validated=True, **usage)


def install(app, auth, database, has_role):
    @app.post("/me/course-evidence/luna-test")
    async def run(request: Request, user=Depends(auth)):
        if (not app.state.synthetic_evidence or not await run_in_threadpool(has_role,user['sub'],'tutor')
                or 'review' not in user['email'] or 'tutor' not in user['email']):
            raise HTTPException(403, "Use the original tutor demo account.")
        if (request.query_params or request.headers.get('x-synthetic-test')!='luna-v1'
                or request.headers.get('content-length','0')!='0'):
            raise HTTPException(400, "Only the fixed sample is allowed.")
        async for chunk in request.stream():
            if chunk:
                raise HTTPException(400, "This test accepts no data.")
        if not os.getenv('OPENAI_API_KEY','').strip():
            raise HTTPException(503, "Staging needs an OpenAI key. No model call was made.")
        try:
            reserved=await run_in_threadpool(
                lambda:database.rpc('review_luna_reserve',{'actor':user['sub']}).execute().data)
        except Exception:
            raise HTTPException(503, "The staging test limit could not be checked.") from None
        if reserved is not True:
            raise HTTPException(429, "Test unavailable. Use Avery and allow one minute between attempts. Three attempts total.")
        return await run_in_threadpool(diagnostic)
