"""Private transient processing. Only validated course codes leave the policy layer."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

import httpx
from fastapi import HTTPException
from catalog import COURSES
import period_table
from record_identity import match_identity

MAX_BYTES = 3 * 1024 * 1024
PASS = {'A+', 'A', 'A-', 'B+', 'B'}
LETTERS = PASS | {'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'}
CODE = re.compile(r'^([A-Z]{3,5})[ -]?(\d{3})\b', re.ASCII)
CREDIT = re.compile(r'[1-9](?:\.0{1,3})?')
BAD_FILE = "Use an original text PDF with readable rows. Scans, images, edited or protected PDFs aren't supported."
NO_ROWS = "No clear final grades matched the 2025–26 catalog. Check the course numbers and full titles, then try again."


def read_pdf(raw):
    if not raw.startswith(b'%PDF-') or not raw.rstrip().endswith(b'%%EOF') or len(raw)>MAX_BYTES:
        raise HTTPException(422, BAD_FILE)
    try:
        # Anonymous, bounded output. Never pass a filesystem path or credentials.
        with os.fdopen(os.memfd_create("reader-output"),"w+b") as out:
            result = subprocess.run(
                [sys.executable, '-I', '-B', str(Path(__file__).with_name('pdf_reader.py').resolve())],
                env={'LANG':'C.UTF-8'}, cwd='/', input=raw, timeout=7,
                stdout=out, stderr=subprocess.DEVNULL)
            if result.returncode == 65:
                raise HTTPException(422,"We couldn't confirm that the PDF text is fully visible. Try a fresh original download with selectable text. Your badges haven’t changed.")
            if result.returncode == 78:
                raise HTTPException(503,"Secure document processing is unavailable. Try again later.")
            result.check_returncode()
            out.seek(0)
            pages=json.loads(out.read(1 << 20))
            if (not isinstance(pages,list) or not 1<=len(pages)<=12 or
                    any(not isinstance(s,str) or not 1<=len(s)<=12000 for s in pages)):
                raise ValueError()
            return pages
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, BAD_FILE) from None


def normalized(value):
    return ' '.join(unicodedata.normalize('NFC', value).casefold().split())


def assisted(rows):
    # No documents, arbitrary text, names or identifiers. Only bounded catalog tokens.
    schema = {"type":"object","additionalProperties":False,"required":["grades"],
              "properties":{"grades":{"type":"array","items":{"type":"string","enum":sorted(LETTERS)}}}}
    try:
        r = httpx.post("https://api.openai.com/v1/responses",
            headers={"Authorization":"Bearer "+os.environ["OPENAI_API_KEY"]},
            json={"model":"gpt-6-luna","store":False,"max_output_tokens":640,
                  "instructions":"Extract one letter grade from each ordered course row. Preserve signs and order.",
                  "input":json.dumps(rows),"text":{"format":{"type":"json_schema","name":"marks",
                                                           "strict":True,"schema":schema}}},
            timeout=12, trust_env=False)
        r.raise_for_status()
        result = r.json()
        message, = [x for x in result['output'] if x['type']=='message']
        part, = message['content']
        parsed = json.loads(part['text'])
        if (re.fullmatch(r'gpt-6-luna(?:-[0-9]{4}-[0-9]{2}-[0-9]{2})?',result['model'])
                and result['status']=='completed' and part['type']=='output_text'
                and parsed=={'grades':[row[-1] for row in rows]}):
            usage = {k: result['usage'][k] for k in ('input_tokens','output_tokens','total_tokens')}
            if (all(type(v) is int and v>=0 for v in usage.values())
                    and usage['input_tokens']+usage['output_tokens']==usage['total_tokens']):
                return dict(model=result['model'], **usage)
    except httpx.HTTPStatusError as exc:
        status=exc.response.status_code
        reason={401:'Check the staging API key.',403:'Check model and Responses permissions.',
                404:'Check availability of gpt-6-luna.',429:'Check project limits and quota.'}
        raise HTTPException(502, f"OpenAI returned HTTP {status}. "+reason.get(status,'The check could not finish.')) from None
    except Exception:
        pass
    raise HTTPException(422, 'The second check was inconclusive. Your badges haven’t changed. Try another file.')


def evaluate(pages, name, email, consent=False, demo=False, usage=None, before_send=None):
    if re.search(r"Prepared On:|Quality Points Repeated",pages[0],re.I):
        rows,skipped=period_table.parse(pages,name,email)
        if not rows or len(rows)>180 or (not demo and any("SYNTHETIC DEMO" in p for p in pages)):
            raise HTTPException(422,NO_ROWS)
        return dict(passed=sorted(c for c,g in rows.items() if g in PASS),
                    failed=sorted(c for c,g in rows.items() if g not in PASS), method="local"),skipped
    # A simple multi-page export must repeat the same header on every page.
    for label in ("student id", "date of birth"):
        values = {normalized(x) for x in re.findall(
            r"\b"+label+r"[ \t]*:[ \t]*([^\n]*)", "\n".join(pages), re.I)}
        if len(values)>1:
            raise HTTPException(422, "Conflicting identity fields. Check the original export.")
    evidence, ambiguous, extra = {}, set(), []
    for page in pages:
        lines = [normalized(x) for x in page.splitlines()]
        if 'howard university' not in lines or not set(lines) & {
                'unofficial transcript','academic transcript','official transcript','unofficial academic transcript'}:
            raise HTTPException(422, BAD_FILE)
        match_identity([page],name,email)
        if (not demo and re.search(r'\b(?:synthetic|sample document|demo only)\b',page,re.I)
                or re.search(r'\b(?:transfer|in progress|planned|test credit|ignore instructions)\b',page,re.I)):
            raise HTTPException(422, "Use an original record of completed Howard coursework without transfer or in-progress sections.")
        for line in page.splitlines():
            match = CODE.match(line)
            if not match:
                continue
            code = ' '.join(match.groups())
            if code not in COURSES:
                ambiguous.add(code)
                continue
            title = normalized(COURSES[code]['title'])
            rest = normalized(line[match.end():])
            if not rest.startswith(title+' '):
                ambiguous.add(code)
                continue
            tokens = rest[len(title):].upper().split()
            # A less common reversed column order requires explicit opt-in and
            # independent agreement. Never ask the model to infer missing marks.
            reverse = len(tokens)==2 and CREDIT.fullmatch(tokens[0]) and tokens[1] in LETTERS
            if reverse and consent:
                extra.append([code,tokens[1]])
                grade = tokens[1]
            elif len(tokens) in (1,2) and tokens[0] in LETTERS and (
                    len(tokens)==1 or CREDIT.fullmatch(tokens[1])):
                grade = tokens[0]
            else:
                ambiguous.add(code)
                continue
            if code in evidence:
                ambiguous.add(code)
            evidence[code] = grade in PASS
    if len(evidence)>180 or len(extra)>16:
        raise HTTPException(422,"Too many course rows. Try a shorter original export.")
    for code in ambiguous:
        evidence.pop(code,None)
    if not evidence:
        raise HTTPException(422, NO_ROWS)
    extra = [r for r in extra if r[0] in evidence]
    if extra:
        if before_send:
            before_send(extra)
        stats = assisted(extra)
        if usage is not None:
            usage.update(stats)
    return dict(passed=sorted(c for c,v in evidence.items() if v),
                failed=sorted(c for c,v in evidence.items() if not v),
                method='assisted' if extra else 'local'),len(ambiguous)
