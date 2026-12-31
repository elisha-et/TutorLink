"""Short-lived worker. Only stdin and stdout, no application credentials."""
import ctypes
import errno
import json
import resource
import sys

resource.setrlimit(resource.RLIMIT_AS, (320 << 20, 320 << 20))
resource.setrlimit(resource.RLIMIT_CPU, (4, 4))
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
resource.setrlimit(resource.RLIMIT_FSIZE, (1 << 20, 1 << 20))

import io
import re
import unicodedata
import codecs
import logging
import math
import pypdfium2 as pdfium
from pypdfium2 import raw as pdfraw
from PIL import Image
from pypdf.generic import ContentStream
import pypdf.filters  # Load before restricting filesystem access.
from pypdf import PdfReader
from pypdf.generic import IndirectObject
from pypdf.generic._font import Font

# Import codecs before the filter. No filesystem access during parsing.
for encoding in ("cp1252","utf-16-be","utf-16-le","mac_roman","latin-1","utf-8"):
    codecs.lookup(encoding)

class RejectWarnings(logging.Handler):
    def emit(self, record):
        # Reject repaired or ambiguous records without printing parser diagnostics.
        raise ValueError()


parser_log = logging.getLogger("pypdf")
parser_log.propagate = False
parser_log.addHandler(RejectWarnings(logging.WARNING))

# Reject executable actions even in unused objects. Never open attached files.
ACTIVE = set("""
/XFA /JavaScript /JS /AA /Launch /SubmitForm /RichMedia /ActualText /Pattern
/Shading /Type3 /Prev /XRefStm /GoToE /GoToR /ImportData /Rendition /URI
/Sound /Movie /SetOCGState /Hide /Screen /Encrypt /Collection
""".split())


class LayoutError(ValueError):
    pass


def inspect_object(obj, depth=0):
    if depth>40:
        raise LayoutError()
    if isinstance(obj,dict):
        if ACTIVE.intersection(obj):
            raise LayoutError()
        for item in obj.values():
            inspect_object(item,depth+1)
    elif isinstance(obj,list):
        for item in obj:
            inspect_object(item,depth+1)
    elif isinstance(obj,str) and obj in ACTIVE:
        raise LayoutError()


def check_package(reader,companions):
    root=reader.root_object
    if '/OpenAction' in root:
        action=root['/OpenAction']
        if (not isinstance(action,dict) or action.get('/S')!='/GoTo'
                or not isinstance(action.get('/D'),list) or set(action)-{'/S','/D','/Type'}):
            raise LayoutError()
    widgets=[]
    for page in reader.pages:
        if '/OC' in page:
            raise LayoutError()
        if '/Group' in page:
            group=page['/Group']
            if group.get('/S')!='/Transparency' or group.get('/CS')!='/DeviceRGB':
                raise LayoutError()
        if '/Annots' in page:
            for ref in page['/Annots']:
                widget=ref.get_object()
                if (widget.get('/Subtype')!='/Widget' or widget.get('/FT')!='/Sig'
                        or widget.get('/Rect')!=[0,0,0,0] or any(k in widget for k in ('/A','/AP','/Kids'))):
                    raise LayoutError()
                widgets.append(ref)
    if len(widgets)>1 or widgets!=list(root['/AcroForm']['/Fields'] if '/AcroForm' in root else []):
        raise LayoutError()
    # Signed exports can have a passive companion file. Do not read its stream,
    # follow external references or use any attachment as evidence.
    if '/Names' in root and '/EmbeddedFiles' in root['/Names']:
        tree=root['/Names']['/EmbeddedFiles']
        if not widgets or '/Kids' in tree or len(tree.get('/Names',[]))!=2:
            raise LayoutError()
        spec=tree['/Names'][1].get_object()
        if (spec.get('/Type')!='/Filespec' or '/EF' not in spec or '/FS' in spec
                or spec['/EF']['/F'].get('/Type')!='/EmbeddedFile'
                or sorted(companions)!=['/EmbeddedFile','/Filespec']):
            raise LayoutError()
    elif companions:
        raise LayoutError()


def pagination(obj,reader,total):
    # The running footer uses a separate tiny form for the total page count.
    # Inline only this literal number, with its real transform and bounds.
    if (obj.get('/Subtype')!='/Form' or '/OC' in obj or '/Group' in obj
            or obj.get('/Matrix',[1,0,0,1,0,0])!=[1,0,0,1,0,0]):
        raise LayoutError()
    x,y,w,h=map(float,obj['/BBox'])
    ops=ContentStream(obj,reader).operations
    if (x or y or not 5<=w<=40 or not 6<=h<=20 or
            [op for args,op in ops]!=[b'q',b'BT',b'Tf',b'cm',b'Tm',b'Tj',b'ET',b'Q']):
        raise LayoutError()
    key,size=ops[2][0]
    font=obj['/Resources']['/Font'][key]
    a,b,c,d,u,v=map(float,ops[3][0])
    digits=ops[5][0][0]
    if (font.get('/Subtype')!='/Type1' or font.get('/BaseFont') not in ('/Helvetica','/Helvetica-Bold')
            or font.get('/Encoding')!='/WinAnsiEncoding' or '/ToUnicode' in font
            or [a,b,c,d]!=[1,0,0,1] or ops[4][0]!=[1,0,0,1,0,0]
            or digits.original_bytes!=str(total).encode('ascii') or not 6<=size<=14
            or u<0 or v<0 or u+size*.56*len(str(total))>w or v+size*.8>h):
        raise LayoutError()
    return u,v,size,str(total)


def verify_backdrop(doc,index,spans,footer):
    # PDFium supplies no evidence text. Render just the background and require
    # light pixels beneath all body text. No output files, forms, JS or OCR.
    pg=doc[index]
    bitmap=None
    try:
        if pg.get_width()>900 or pg.get_height()>1200:
            raise LayoutError()
        objects=list(pg.get_objects(max_depth=1))
        if len(objects)>3000:
            raise LayoutError()
        for obj in objects:
            if obj.type in (pdfraw.FPDF_PAGEOBJ_TEXT,pdfraw.FPDF_PAGEOBJ_PATH):
                if not pdfraw.FPDFPageObj_SetIsActive(obj,False):
                    raise LayoutError()
        bitmap=pg.render(scale=1.5,grayscale=True,may_draw_forms=False)
        image=bitmap.to_pil()
        for base,left,right,height,_ in spans:
            if footer and (base,left)==footer:
                continue
            region=(int(1.5*max(0,left-3)),int(bitmap.height-1.5*(base+.72*height)),
                    math.ceil(1.5*min(right+4,pg.get_width())),math.ceil(bitmap.height-1.5*(base-.12*height)))
            if image.crop(region).getextrema()[0]<175:
                raise LayoutError()
    finally:
        if bitmap:
            bitmap.close()
        pg.close()


def pages(raw):
    if raw.count(b'%%EOF') != 1 or len(re.findall(rb'\bstartxref\b', raw)) != 1:
        raise ValueError()
    reader = PdfReader(io.BytesIO(raw), strict=True, root_object_recovery_limit=0,
                       xref_stream_maximum_entries=4000, xref_rebuild_maximum_entries=4000)
    if reader.is_encrypted or not 1 <= len(reader.pages) <= 12:
        raise ValueError()
    inspect_object(reader.trailer)
    if not 1 <= int(reader.trailer['/Size']) <= 4000:
        raise ValueError()
    refs = {(n,g) for g,table in reader.xref.items() for n in table if n and g != 65535}
    refs.update((n,0) for n in reader.xref_objStm)
    if len(refs)>4000:
        raise ValueError()
    companions=[]
    for n,g in refs:
        obj=reader.get_object(IndirectObject(n,g,reader))
        inspect_object(obj)
        if isinstance(obj,dict) and obj.get('/Type') in ('/EmbeddedFile','/Filespec'):
            companions.append(obj['/Type'])
    check_package(reader,companions)
    render=None
    try:
        if any('/XObject' in page['/Resources'] for page in reader.pages):
            render=pdfium.PdfDocument(raw)
            if len(render)!=len(reader.pages):
                raise LayoutError()
        return [page_text(page,reader,render,i) for i,page in enumerate(reader.pages)]
    finally:
        if render:
            render.close()


def page_text(page,reader,render,index):
    box = tuple(map(float,page.mediabox))
    if (page.rotation or page.user_unit != 1 or tuple(page.cropbox)!=box
            or box[:2]!=(0,0) or not 0<min(box[2:])<=max(box[2:])<=1600):
        raise ValueError()
    fonts = {}
    spans = []
    stack = []
    path, rules, pen = [], [], 1
    # Axis-aligned graphics and text matrices, in PDF points.
    sx,sy,dx,dy = 1,1,0,0
    font, size, leading, dark = None,0,0,True
    inside = False
    clip=box
    footer=None
    drawn=skip=0
    ops = page.get_contents().operations
    if len(ops)>24000:
        raise ValueError()
    for pos,(args,op) in enumerate(ops):
        if skip:
            skip-=1
            continue
        # A thin straight table rule is allowed only outside every text box.
        if path and op not in (b'l',b'S',b'w',b'RG',b'G',b'K'):
            raise ValueError()
        if op==b're' and not inside and stack:
            if [k for _,k in ops[pos+1:pos+3]]!=[b'W',b'n']:
                raise LayoutError()
            x,y,w,h=map(float,args)
            if min(w,h,sx,sy)<=0:
                raise LayoutError()
            clip=(max(clip[0],dx+x*sx),max(clip[1],dy+y*sy),
                  min(clip[2],dx+(x+w)*sx),min(clip[3],dy+(y+h)*sy))
            skip=2
        elif op==b'gs' and not inside:
            state=page['/Resources']['/ExtGState'][args[0]]
            if set(state)-{'/Type','/ca','/CA'} or state.get('/ca',1)!=1 or state.get('/CA',1)!=1:
                raise LayoutError()
        elif op==b'Do' and not inside:
            obj=page['/Resources']['/XObject'][args[0]]
            if render is None or obj.get('/Subtype') not in ('/Image','/Form') or drawn>=12:
                raise LayoutError()
            if spans:
                if footer or sx!=1 or sy!=1 or dy>box[3]*.15 or not dark:
                    raise LayoutError()
                u,v,h,value=pagination(obj,reader,len(reader.pages))
                foot=(dy+v,dx+u,dx+u+h*.56*len(value),float(h),value)
                if not (clip[0]<=foot[1]<foot[2]<=clip[2] and clip[1]<=foot[0]<=clip[3]-.8*h):
                    raise LayoutError()
                footer=foot[:2]
                spans.append(foot)
            drawn+=1
        elif op == b'w' and not inside:
            pen, = map(float,args)
        elif op in (b'RG',b'G',b'K') and not inside:
            continue  # stroke colour never affects filled text
        elif op in (b'm',b'l') and not inside and len(path)==int(op==b'l'):
            u,v=map(float,args)
            path.append((dx+sx*u,dy+sy*v))
        elif op==b'S' and len(path)==2:
            (x1,y1),(x2,y2)=path
            if (x1!=x2 and y1!=y2) or not 0<=pen*max(abs(sx),abs(sy))<=1.5 or len(rules)>=400:
                raise ValueError()
            radius=max(.1,pen*max(abs(sx),abs(sy))/2)
            rules.append((min(x1,x2)-radius,min(y1,y2)-radius,max(x1,x2)+radius,max(y1,y2)+radius))
            path.clear()
        elif op == b'q' and not inside and len(stack)<32:
            stack.append((sx,sy,dx,dy,font,size,leading,dark,pen,clip))
        elif op == b'Q' and not inside:
            sx,sy,dx,dy,font,size,leading,dark,pen,clip = stack.pop()
        elif op == b'cm':
            a,b,c,d,e,f = map(float,args)
            if b or c:
                raise ValueError()
            sx,sy,dx,dy = sx*a,sy*d,dx+sx*e,dy+sy*f
        elif op == b'BT' and not inside:
            inside = True
            ax,ay,x,y,origin = 1,1,0,0,0
        elif op == b'ET' and inside:
            inside = False
        elif op in (b'g',b'rg',b'k'):
            colors = tuple(map(float,args))
            if len(colors)!={b'g':1,b'rg':3,b'k':4}[op] or not 0<=min(colors)<=max(colors)<=1:
                raise ValueError()
            dark = colors[3]>=.55 if op==b'k' else max(colors)<=.65
        elif op in (b'Tr',b'Tc',b'Tw',b'Ts',b'Tz') and args==([100] if op==b'Tz' else [0]):
            continue
        elif op == b'Tf':
            key,scale = args
            if key not in fonts:
                obj = page['/Resources']['/Font'][key]
                if obj['/Subtype'] not in ('/Type0','/Type1','/TrueType'):
                    raise ValueError()
                if render is not None and (obj.get('/Subtype')!='/Type1' or
                        obj.get('/BaseFont') not in ('/Helvetica','/Helvetica-Bold','/Courier','/Times-Roman')
                        or obj.get('/Encoding')!='/WinAnsiEncoding' or set(obj)-{'/Subtype','/Type','/BaseFont','/Encoding'}):
                    raise LayoutError()
                fonts[key] = Font.from_font_resource(obj)
            font, size = fonts[key],float(scale)
        elif op == b'Tm' and inside:
            ax,b,c,ay,x,y = map(float,args)
            if b or c:
                raise ValueError()
            origin=x
        elif op == b'TL':
            leading, = map(float,args)
        elif op in (b'Td',b'TD',b'T*') and inside:
            u,v = (0,-leading) if op==b'T*' else map(float,args)
            if op==b'TD':
                leading = -v
            origin += ax*u
            x,y = origin,y+ay*v
        elif op in (b'Tj',b'TJ') and inside:
            height = size*ay*sy
            if (not dark or not font or not font.interpretable or not 6<=height<=90
                    or not .5<=size*ax*sx/height<=2 or len(args)!=1):
                raise ValueError()
            items = args if op==b'Tj' else args[0]
            if not isinstance(items,list):
                raise ValueError()
            for item in items:
                if op==b'TJ' and isinstance(item,(float,int)):
                    x -= float(item)*ax*size/1000
                    continue
                data = item if isinstance(item,bytes) else item.original_bytes
                codes = font.decode(data)
                value = ''.join(font.get_unicode_characters(codes))
                value = value.strip('\t')  # Ignore padding only. Retain the full glyph advance.
                if (not value or '\ufffd' in value or any(unicodedata.category(ch).startswith('C') for ch in value)):
                    raise ValueError()
                width = font.get_advance(codes,font_size=size,character_spacing=0,word_spacing=0,horizontal_scaling=1)/1000
                left,base,right = dx+x*sx,dy+y*sy,dx+(x+width*ax)*sx
                if (not 0<=left<right<=box[2] or not height*.2<=base<=box[3]-.8*height
                        or len(spans)>=1600):
                    raise ValueError()
                if not (clip[0]<=left<right<=clip[2] and clip[1]<=base-.15*height<=base+.75*height<=clip[3]):
                    raise LayoutError()
                spans.append((base,left,right,height,value))
                x += width*ax
        else:
            # Reject unknown paint, clipping and visibility operations.
            raise LayoutError()
    if inside or stack or path or not spans:
        raise ValueError()
    for base,left,right,height,_ in spans:
        if any(right>x1 and left<x2 and base+.8*height>y1 and base-.04*height<y2
               for x1,y1,x2,y2 in rules):
            raise ValueError()
    if drawn:
        verify_backdrop(render,index,spans,footer)
    return join_spans(spans)


def join_spans(spans):
    lines=[]
    for base,left,right,height,value in sorted(spans, key=lambda s:-s[0]):
        if not lines or abs(lines[-1][0]-base)>2:
            lines.append((base,[]))
        for prev_y,prev in reversed(lines):
            if prev_y-base>90:
                break
            for x1,x2,h,_ in prev:
                if (prev_y-base < .2*h+.8*height-.15*min(h,height) and
                        min(right,x2)-max(left,x1)>.15*min(right-left,x2-x1)):
                    raise ValueError()
        lines[-1][1].append((left,right,height,value))
    out=[]
    for _,line in lines:
        end=0
        parts=[]
        for left,right,height,value in sorted(line):
            if left-end>.18*height:
                parts.append(' ')
            parts.append(value)
            end=right
        out.append(' '.join(''.join(parts).split()))
    text='\n'.join(out)
    if not text.strip() or len(text)>12000:
        raise ValueError()
    return text


def restrict():
    """Linux only. After imports, prohibit opening files, processes and network I/O.
    Fail closed before reading stdin when the runtime cannot enforce this policy.
    """
    lib = ctypes.CDLL("libseccomp.so.2")
    ptr, number, action = ctypes.c_void_p, ctypes.c_int, ctypes.c_uint32
    lib.seccomp_init.argtypes = [action]
    lib.seccomp_init.restype = ptr
    lib.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    lib.seccomp_rule_add.argtypes = [ptr, action, number, ctypes.c_uint]
    lib.seccomp_load.argtypes = [ptr]
    lib.seccomp_release.argtypes = [ptr]
    ctx = lib.seccomp_init(0x00050000 | errno.EPERM)  # SCMP_ACT_ERRNO
    if not ctx:
        raise RuntimeError()
    try:
        for call in (b"read write close fstat lseek brk mmap munmap mremap mprotect "
                     b"madvise futex clock_gettime gettimeofday getpid gettid getrandom "
                     b"rt_sigaction rt_sigprocmask rt_sigreturn sigaltstack exit exit_group").split():
            nr = lib.seccomp_syscall_resolve_name(call)
            if nr < 0 or lib.seccomp_rule_add(ctx, 0x7fff0000, nr, 0):  # SCMP_ACT_ALLOW
                raise RuntimeError()
        # libseccomp sets no_new_privs before installing the filter.
        if lib.seccomp_load(ctx):
            raise RuntimeError()
    finally:
        lib.seccomp_release(ctx)


if __name__ == "__main__":
    try:
        restrict()
    except Exception:
        sys.exit(78)
    try:
        print(json.dumps(pages(sys.stdin.buffer.read(3*1024*1024+1)),ensure_ascii=False))
    except LayoutError:
        sys.exit(65)
    except Exception:
        sys.exit(1)
