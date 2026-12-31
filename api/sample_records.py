"""Generate deterministic fictional downloads only for the isolated review."""
from catalog import COURSES

SAMPLES = ('luna','periods', 'mixed', 'replacement', 'mismatch', 'unreadable', 'uncertain')


def sample(kind, name, email):
    import pymupdf
    if kind not in SAMPLES or 'review' not in email or not email.endswith('@bison.howard.edu'):
        raise ValueError()
    if kind == 'periods':
        return periods(name)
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
    if kind == 'luna':
        lines = [lines[0],lines[1],lines[2],lines[3],'Fall 2025',
                 'Course       Title                               Credits   Grade',
                 'MATH 156     Calculus I                          3.00      B',
                 'MATH 157     Calculus II                         3.00      B-']
    if kind == 'uncertain':
        lines = lines[:7] + ['MATH 156  Calculus II  A  3.00', 'ABCD 999  Imaginary Course  B  3.00']
    if kind == 'unreadable':
        lines = [lines[0], 'Simulated scan without readable text']
    with pymupdf.open() as doc:
        page = doc.new_page()
        for i,line in enumerate(lines):
            page.insert_text((42,64+i*25),line,fontsize=10,fontname='cour')
        return doc.tobytes(no_new_id=True)


def periods(name):
    """Fictional two-page table. No actual account email, ID or birth date."""
    import pymupdf
    heading=('Course','Course Title','Credits','Grade','Quality Points','Repeated')
    sheets=[
        ['Prepared On: June 1, 2026                 Student Name: '+name,
         'Student ID: 000000000', 'Date of Birth: fictional', 'Program of Study: Example',
         'Fall 2025', heading,
         ('MATH 156','Calculus I','3','B','9.00',''),
         ('MATH 157','Calculus II','3','B-','8.10',''),
         ('CHEM 003','Gen Chemistry I','3','A','12.00',''),
         'Academic Period', 'Period GPA 3.23     Period Quality Points 29.10     Period Credits Earned 9'],
        ['Spring 2026', heading,
         ('PHYS 013','Physics for Sci & Eng I','4','A','16.00',''),
         ('CHEM 141','Organic Chemistry I','3','B','9.00',''),
         'Academic Period', 'Period GPA 3.57     Period Quality Points 25.00     Period Credits Earned 7',
         'Fall 2026', heading,
         ('CSCI 135','Computer Science I','3','In Progress','0.00',''),
         'Total Transfer Credits 0', 'End of Transcript']]
    with pymupdf.open() as doc:
        for i,lines in enumerate(sheets,1):
            page=doc.new_page()
            page.insert_text((32,34),'SYNTHETIC DEMO ONLY   /   NO ACADEMIC VALUE',fontsize=10)
            for j,line in enumerate(lines):
                for x,text in zip([32,104,293,340,410,499],line if isinstance(line,tuple) else [line]):
                    if text:
                        page.insert_text((x,75+25*j),text,fontsize=9)
            page.insert_text((470,800),f'Page {i} / {len(sheets)}',fontsize=9)
        return doc.tobytes(no_new_id=True)
