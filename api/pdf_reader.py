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

import pymupdf as pdf

pdf.TOOLS.mupdf_display_errors(False)
pdf.TOOLS.mupdf_display_warnings(False)


def pages(raw):
    with pdf.open(stream=raw, filetype="pdf") as doc:
        if (doc.needs_pass or doc.is_repaired or doc.version_count != 1 or doc.is_form_pdf
                or not 1 <= len(doc) <= 12 or doc.embfile_count() or doc.xref_length() > 4000
                or doc.get_ocgs()):
            raise ValueError()
        for i in range(1, doc.xref_length()):
            obj = doc.xref_object(i)
            if any(key in obj for key in ('/JavaScript', '/OpenAction', '/Launch', '/RichMedia',
                                          '/EmbeddedFile', '/JS ', '/XFA', '/SubmitForm')):
                raise ValueError()
        out = []
        for page in doc:
            if (page.first_annot or page.get_images() or page.rotation or
                    max(page.rect.width, page.rect.height) > 1600):
                raise ValueError()
            # Reject invisible, clipped and overlaid text, including OCR layers.
            spans = page.get_texttrace()
            if not spans or len(spans) > 1600:
                raise ValueError()
            boxes = []
            for span in spans:
                box = pdf.Rect(span['bbox'])
                if (span['type'] != 0 or span['opacity'] < .99 or span['size'] < 6
                        or span['dir'] != (1., 0.) or min(span['color']) > .65
                        or not page.rect.contains(box) or box.is_empty
                        or any((box & old).get_area() > .15 * min(box.get_area(),old.get_area())
                               for old in boxes)):
                    raise ValueError()
                boxes.append(box)
            for kind, rect in page.get_bboxlog():
                if kind not in ('fill-text', 'stroke-path') and any(
                        (b & pdf.Rect(rect)).get_area() > .15*b.get_area() for b in boxes):
                    raise ValueError()
            lines = []
            for x, y, _, _, word, *_ in sorted(page.get_text('words'), key=lambda w: (round(w[1]),w[0])):
                if not lines or abs(y-lines[-1][0]) > 2:
                    lines.append((y, []))
                lines[-1][1].append((x,word))
            text = '\n'.join(' '.join(w for _,w in sorted(line)) for _,line in lines)
            if not text or len(text)>12000 or '\ufffd' in text:
                raise ValueError()
            out.append(text)
        return out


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
    except Exception:
        sys.exit(1)
