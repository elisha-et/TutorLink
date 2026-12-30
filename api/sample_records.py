"""Generate deterministic fictional downloads only for the isolated review."""
from catalog import COURSES

SAMPLES = ('mixed', 'replacement', 'mismatch', 'unreadable', 'uncertain')


def sample(kind, name, email):
    import pymupdf
    if kind not in SAMPLES or 'review' not in email or not email.endswith('@bison.howard.edu'):
        raise ValueError()
    if kind == 'mismatch':
        name, email = 'Other Sample', 'other@example.invalid'
    lines = ['SYNTHETIC DEMO ONLY   /   NO ACADEMIC VALUE', 'Howard University',
             'Unofficial Transcript', 'Student Name: '+name, 'Email: '+email,
             'Fall 2025', 'Course       Title                                         Grade   Credits']
    entries = [('MATH 156','B'),('MATH 157','B-'),('PHYS 013','A'),('CSCI 135','C'),
               ('CHEM 003','B+'), ('CHEM 004','B-'), ('CHEM 141','A')]
    if kind == 'replacement':
        entries = [('MATH 156','C'),('MATH 157','B+'),('CHEM 004','B')]
    for code, grade in entries:
        lines.append(f"{code:13}{COURSES[code]['title']:46}{grade:8}3.00")
    if kind == 'uncertain':
        lines = lines[:7] + ['MATH 156  Calculus II  A  3.00', 'ABCD 999  Imaginary Course  B  3.00']
    if kind == 'unreadable':
        lines = [lines[0], 'Simulated scan without readable text']
    with pymupdf.open() as doc:
        page = doc.new_page()
        for i,line in enumerate(lines):
            page.insert_text((42,64+i*25),line,fontsize=10,fontname='cour')
        return doc.tobytes(no_new_id=True)
