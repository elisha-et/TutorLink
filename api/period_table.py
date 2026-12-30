"""Parse the paginated academic-period table separately from owner proof."""
from decimal import Decimal
import re
import unicodedata

from fastapi import HTTPException
from catalog import COURSES

HEADER = re.compile(r'Course Course Title Credits Grade Quality Points Repeated', re.I)
PAGE = re.compile(r'Page\s*:?[ ]*(\d+)\s*(?:/|of)\s*(\d+)',re.I)
COURSE = re.compile(r'^([A-Z]{3,5})[ -]?(\d{3})\s+(.+)$',re.ASCII)
ROW = re.compile(r'(.+?) ([1-9](?:\.0{1,3})?) ([A-DF][+-]?) (\d{1,2}(?:\.\d{1,3})?)(?: No)?')
OWNER_ERROR = "This layout needs a matching full name and an independent account match. A name or student ID alone cannot verify ownership."


def folded(text):
    return ' '.join(unicodedata.normalize('NFC',text).casefold().split())


def title(text):
    return re.sub(r'[^a-z0-9]+',' ',folded(text).replace('&',' and ')).strip()


def consistent(hours, grade, points):
    # Conservative cross-check only. Never infer a grade from points.
    if grade in ('A+', 'F+', 'F-'):
        return False
    base = Decimal({'A':4,'B':3,'C':2,'D':1,'F':0}[grade[0]])
    direction = 1 if grade.endswith('+') else -1 if grade.endswith('-') else 0
    return any(abs((base+direction*Decimal(step))*Decimal(hours)-Decimal(points))<=Decimal('0.005')
               for step in ('0.3','0.33','0.333333'))


def check_header(pages, name, email, fixture):
    first = pages[0]
    names = re.findall(r'Student Name:\s*([^\n]+)', '\n'.join(pages),re.I)
    ids = re.findall(r'Student ID:\s*([0-9]{6,12})\b', '\n'.join(pages),re.I)
    if (not re.search('Prepared On:',first,re.I) or not re.search('Date of Birth:',first,re.I)
            or not ids or len(set(ids))!=1 or not names or len(name.split())<2
            or any(folded(n)!=folded(name) for n in names)):
        raise HTTPException(422, OWNER_ERROR)
    # The reviewed sample format has no email. Only byte-allowlisted staging
    # fixtures can exercise this path without a second identifier.
    emails = re.findall(r'[^\s:]+@[^\s]+','\n'.join(pages))
    if not fixture and (not emails or any(folded(x)!=folded(email) for x in emails)):
        raise HTTPException(422, OWNER_ERROR)
    for i,page in enumerate(pages,1):
        if PAGE.findall(page)!=[(str(i),str(len(pages)))]:
            raise HTTPException(422, "Use a complete record with all numbered pages in order.")
    if not re.search(r'End of Transcript\s*$', PAGE.sub('',pages[-1]),re.I):
        raise HTTPException(422, "The last page must include the end of the transcript.")


def parse(pages,name,email,fixture):
    check_header(pages,name,email,fixture)
    rows, skipped = {},set()
    table = False
    transfer = False
    for page in pages:
        if re.search(r'ignore instructions|test credit|planned|transfer coursework',page,re.I):
            raise HTTPException(422,"Use a record with clearly separated Howard coursework.")
        text = re.sub(r'Course Course Title\s*\nCredits Grade','Course Course Title Credits Grade',page,flags=re.I)
        for line in text.splitlines():
            if re.search(r'\btransfer\b',line,re.I):
                table=False
                transfer=True
                continue
            if re.search(r'^(?:Academic Period|Period GPA|Cumulative GPA|End of Transcript)\b',line,re.I):
                table=False
                continue
            if HEADER.fullmatch(line):
                table=not transfer
                continue
            match=COURSE.fullmatch(line)
            if not match:
                continue
            prefix,number,rest=match.groups()
            code=prefix+' '+number
            row=ROW.fullmatch(rest.replace('−','-'))
            if not table or not row or code in rows or code not in COURSES:
                skipped.add(code)
                continue
            label,hours,grade,points=row.groups()
            if title(label)!=title(COURSES[code]['title']) or not consistent(hours,grade,points):
                skipped.add(code)
                continue
            rows[code]=grade
    return {k:v for k,v in rows.items() if k not in skipped},len(skipped)
