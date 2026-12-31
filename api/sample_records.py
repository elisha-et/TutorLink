"""Generate deterministic fictional downloads only for the isolated review."""
from catalog import COURSES

SAMPLES = ('luna','periods','decorated', 'mixed', 'replacement', 'mismatch', 'unreadable', 'uncertain')



def text_pdf(sheets, *, face="Courier", size=10):
    """Deterministic review fixtures. Hex strings keep labels out of PDF syntax."""
    from io import BytesIO
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject as N

    writer = PdfWriter()
    font = DictionaryObject({N("/Type"):N("/Font"), N("/Subtype"):N("/Type1"),
                             N("/BaseFont"):N("/"+face), N("/Encoding"):N("/WinAnsiEncoding")})
    for sheet in sheets:
        page = writer.add_blank_page(width=595,height=842)
        page[N("/Resources")] = DictionaryObject({N("/Font"):DictionaryObject({N("/F1"):font})})
        stream = DecodedStreamObject()
        commands = []
        for x,y,text in sheet:
            data = text.encode("cp1252").hex()
            commands.append(f"BT /F1 {size} Tf 1 0 0 1 {x} {842-y} Tm <{data}> Tj ET")
        stream.set_data("\n".join(commands).encode("ascii"))
        page[N("/Contents")] = writer._add_object(stream.flate_encode())
    out = BytesIO()
    writer.write(out)
    return out.getvalue()


def sample(kind, name, email):
    if kind not in SAMPLES or 'review' not in email or not email.endswith('@bison.howard.edu'):
        raise ValueError()
    if kind == 'decorated':
        return decorated(name)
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
    return text_pdf([[(42,64+i*25,line) for i,line in enumerate(lines)]])


def periods(name):
    """Fictional two-page table. No actual account email, ID or birth date."""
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
    result=[]
    for i,lines in enumerate(sheets,1):
        page=[(32,34,'SYNTHETIC DEMO ONLY   /   NO ACADEMIC VALUE')]
        for j,line in enumerate(lines):
            for x,text in zip([32,104,293,340,410,499],line if isinstance(line,tuple) else [line]):
                if text:
                    page.append((x,75+25*j,text))
        page.append((470,800,f'Page {i} / {len(sheets)}'))
        result.append(page)
    return text_pdf(result,face="Helvetica",size=9)


def decorated(name, *, variant=""):
    """Fictional table with a background, footer counter and empty signature widget."""
    from io import BytesIO
    from pypdf import PdfWriter
    from pypdf.generic import (
        ArrayObject, DecodedStreamObject, DictionaryObject, FloatObject,
        NameObject as N, NumberObject as Num
    )

    writer=PdfWriter(clone_from=BytesIO(periods(name)))
    def array(*numbers):
        return ArrayObject(FloatObject(v) for v in numbers)

    def stream(data, **attrs):
        item=DecodedStreamObject()
        item.set_data(data)
        for key,value in attrs.items():
            item[N('/'+key)]=value
        return writer._add_object(item)

    def stamp(data,w,h,res):
        return stream(data,Type=N('/XObject'),Subtype=N('/Form'),
                      BBox=array(0,0,w,h),Resources=res)

    font=writer.pages[0]['/Resources']['/Font']
    counter=stamp(b'q BT /F1 9 Tf 1 0 0 1 1 1 cm 1 0 0 1 0 0 Tm (2) Tj ET Q',
                  20,12,DictionaryObject({N('/Font'):font}))
    pixel=dict(Type=N('/XObject'),Subtype=N('/Image'),Width=Num(1),Height=Num(1),
               BitsPerComponent=Num(8),ColorSpace=N('/DeviceGray'))
    mask=stream(b'\xff',**pixel)
    tile=stream(b'\x20',SMask=mask,**pixel)
    mark=stamp(b'q 8 0 0 8 1 1 cm /Dot Do Q',12,12,DictionaryObject({
        N('/XObject'):DictionaryObject({N('/Dot'):tile})}))
    for i,page in enumerate(writer.pages,1):
        page[N('/Group')]=DictionaryObject({N('/Type'):N('/Group'),N('/S'):N('/Transparency'),N('/CS'):N('/DeviceRGB')})
        res=page['/Resources']
        res[N('/XObject')]=DictionaryObject({N('/Mark'):mark,N('/Count'):counter})
        alpha=0 if variant=="invisible" else 1
        res[N('/ExtGState')]=DictionaryObject({N('/Normal'):DictionaryObject({
            N('/Type'):N('/ExtGState'),N('/ca'):Num(alpha),N('/CA'):Num(1)})})
        body=page.get_contents().get_data()
        label=f'Page {i} / 2'.encode().hex().encode()
        body=body.replace(label,f'Page {i} /'.encode().hex().encode())
        if variant=='badclip':
            frame=b'0 20 100 800 re W n '
        else:
            frame=b'0 10 595 820 re W n '
        mark_cmd=(b'q 1 0 0 1 33 616 cm /Mark Do Q ' if variant=='covered'
                  else b'q 1 0 0 1 10 805 cm /Mark Do Q ')
        tail=b' q 1 0 0 1 512 41 cm /Count Do Q Q'
        if variant=="overlay":
            tail+=b' /Mark Do'
        page[N('/Contents')]=stream(b'q /Normal gs '+mark_cmd+frame+
            b'22 786 m 555 786 l 0.5 w 0 0 0 RG S '+body+tail)
    page=writer.pages[0]
    widget=writer._add_object(DictionaryObject({
        N('/Type'):N('/Annot'),N('/Subtype'):N('/Widget'),N('/FT'):N('/Sig'),
        N('/Rect'):array(0,0,20 if variant=="widget" else 0,0)}))
    page[N('/Annots')]=ArrayObject([widget])
    root=writer.root_object
    root[N('/AcroForm')]=DictionaryObject({N('/Fields'):ArrayObject([widget])})
    root[N('/OpenAction')]=DictionaryObject({
        N('/S'):N('/Launch' if variant=='action' else '/GoTo'),
        N('/D'):ArrayObject([page.indirect_reference,N('/Fit')])})
    writer.add_attachment("fixture.txt",b"Fictional companion. Never use as evidence.")
    out=BytesIO()
    writer.write(out)
    return out.getvalue()
