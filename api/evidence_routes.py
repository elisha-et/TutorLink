"""Authenticated PDF checks and independent course publication."""
import os
import threading
from anyio import fail_after
from starlette.requests import ClientDisconnect
from fastapi import Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

import course_check
from catalog import COURSES
from sample_records import SAMPLES, sample

worker = threading.BoundedSemaphore(1)
UPLOAD_SECONDS = 20


async def read_body(request, expected, raw):
    try:
        with fail_after(UPLOAD_SECONDS):
            async for chunk in request.stream():
                if len(raw)+len(chunk)>expected:
                    raise HTTPException(413,'Invalid PDF size.')
                raw.extend(chunk)
    except TimeoutError:
        raise HTTPException(408,'Upload timed out. Please try again.') from None
    except ClientDisconnect:
        raise HTTPException(400,'Upload interrupted.') from None
    if len(raw)!=expected:
        raise HTTPException(422,'Incomplete PDF.')


class Selection(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    revision: int = Field(ge=0,le=2147483647)
    courses: list[str] = Field(max_length=24)


def install(app, auth, database, has_role):
    def tutor(user=Depends(auth)):
        if not has_role(user['sub'],'tutor'):
            raise HTTPException(403, 'Tutor profile required.')
        return user

    def options():
        demo = app.state.synthetic_evidence
        enabled = demo or os.getenv('ENABLE_COURSE_EVIDENCE')=='true'
        ai = bool(enabled and (demo or os.getenv('ENABLE_LUNA_CHECK')=='true')
                  and os.getenv('OPENAI_API_KEY'))
        return dict(enabled=enabled, ai=ai, samples=list(SAMPLES) if demo else [])

    def action(user, operation, **values):
        try:
            data = database().rpc('evidence_action',dict(actor=user['sub'], operation=operation, **values)).execute().data
        except Exception:
            raise HTTPException(503, "Check unavailable. Refresh to confirm your current badges.") from None
        if data=='limit':
            raise HTTPException(429,'Ten checks per hour. Please try again later.')
        if data=='denied':
            raise HTTPException(403,'A confirmed Howard tutor account is required.')
        if not isinstance(data,dict):
            raise HTTPException(409,'Your courses or badges changed. Refresh before trying again.')
        return data

    @app.get('/me/course-evidence')
    def status(user=Depends(tutor)):
        info=options()
        return {**info, **(action(user,'read') if info['enabled'] else {})}

    @app.get('/me/course-evidence/sample/{kind}')
    def example(kind: str, user=Depends(tutor)):
        if not app.state.synthetic_evidence or kind not in SAMPLES:
            raise HTTPException(404)
        name = database().table('profiles').select('name').eq('id',user['sub']).single().execute().data['name']
        try:
            raw = sample(kind,name,user['email'].lower())
        except Exception:
            raise HTTPException(403, 'Use the supplied demo account.') from None
        return Response(raw,media_type='application/pdf',headers={
            'Content-Disposition':f'attachment; filename="synthetic-{kind}.pdf"'})

    @app.put('/me/course-evidence')
    def publish(body: Selection, user=Depends(tutor)):
        if not options()['enabled']:
            raise HTTPException(503,'Checks are paused.')
        if len(set(body.courses))!=len(body.courses) or any(c not in COURSES for c in body.courses):
            raise HTTPException(422,'Select eligible catalog courses only.')
        return action(user,'publish',expected=body.revision,passed=body.courses)

    @app.post('/me/course-evidence')
    async def check(request: Request, user=Depends(tutor)):
        settings = options()
        if not settings['enabled']:
            raise HTTPException(503,'Checks are paused.')
        consent = request.headers.get('x-transcript-consent')
        if consent not in ('local','luna') or (consent=='luna' and not settings['ai']):
            raise HTTPException(400,'Confirm the selected processing method first.')
        if request.headers.get('content-type')!='application/pdf' or request.headers.get('content-encoding'):
            raise HTTPException(415,'Select a PDF.')
        size = request.headers.get('content-length','')
        if (request.headers.get("transfer-encoding") or len(request.headers.getlist("content-length"))!=1
                or not size.isdecimal() or len(size)>7 or not 1<=int(size)<=course_check.MAX_BYTES):
            raise HTTPException(413,'Use a PDF up to 3 MB.')
        # Bound concurrent buffers as well as PDF workers, including slow uploads.
        if not worker.acquire(blocking=False):
            raise HTTPException(429,'Another check is running. Try again shortly.')
        usage = {}
        raw = bytearray()
        try:
            context = await run_in_threadpool(action,user,'reserve')
            if context['email']!=user['email'].lower():
                raise HTTPException(409,'Please sign in again.')
            await read_body(request,int(size),raw)

            def process():
                demo = bool(settings['samples'])
                name,email = context['name'],context['email']
                if demo:
                    kind=next((k for k in SAMPLES if raw==sample(k,name,email)),None)
                    if not kind:
                        raise HTTPException(422,'Only original synthetic samples are allowed.')
                    if (consent=='luna') != (kind=='luna'):
                        raise HTTPException(400,'Use the Luna sample with AI consent or a local sample without AI.')

                def reserve(rows):
                    if rows != [['MATH 156','B'],['MATH 157','B-']]:
                        raise HTTPException(422,'Unsupported sample. Nothing was sent.')
                    try:
                        allowed=database().rpc('review_upload_reserve',{'actor':user['sub']}).execute().data
                    except Exception:
                        raise HTTPException(503,'Sample checks are temporarily unavailable.') from None
                    if allowed is not True:
                        raise HTTPException(429,'Use Avery and allow one minute between attempts. Three sample calls total.')

                pages = course_check.read_pdf(raw)
                raw.clear()
                checked = course_check.evaluate(pages,name,email,consent=='luna',demo,usage,
                                                 before_send=reserve if demo else None)
                if demo and consent=='luna' and not usage:
                    raise HTTPException(422,'Luna could not check this sample.')
                return checked
            result, skipped = await run_in_threadpool(process)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(422,course_check.BAD_FILE) from None
        finally:
            raw.clear()
            worker.release()
        state = await run_in_threadpool(action,user,'apply',expected=context['revision'],
                                         binding=context['binding'],**result)
        if settings['samples'] and usage:
            state['diagnostic']=usage
        return dict(**state,passed=result['passed'],ineligible=result['failed'],skipped=skipped)

    # No retained document or legacy evidence read path, even when enabled.
    @app.post('/tutors/transcript/upload')
    @app.post('/tutors/transcript/verify')
    @app.get('/tutors/transcript/status')
    def retired(user=Depends(tutor)):
        return JSONResponse({'detail':'Use course checks in your tutor profile.'},410)
