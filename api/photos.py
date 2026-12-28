"""Normalize untrusted image bytes before storing an opt-in thumbnail."""
import io
import struct
from PIL import Image, ImageOps
from fastapi import HTTPException

MAX_BYTES = 3 * 1024 * 1024
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG"}


def thumbnail(body, mime):
    if len(body) > MAX_BYTES:
        raise HTTPException(413, "The upload is too large. Choose a smaller photo.")
    if mime not in FORMATS:
        raise HTTPException(415, "Choose a JPEG or PNG photo.")
    try:
        with Image.open(io.BytesIO(body), formats=[FORMATS[mime]]) as src:
            w, h = src.size
            if min(w, h) < 64:
                raise HTTPException(422, "Choose a photo at least 64 pixels wide and tall.")
            if max(w, h) > 6000 or w*h > 16_000_000:
                raise HTTPException(422, "The upload exceeds 16 megapixels or 6,000 pixels per side. Try a smaller copy.")
            # Pillow exposes animation attributes only on some image plugins.
            if (src.format != FORMATS[mime] or getattr(src, "is_animated", False)
                    or getattr(src, "n_frames", 1) != 1):
                raise HTTPException(422, "Choose a single, still JPEG or PNG photo.")
            src.verify()
        with Image.open(io.BytesIO(body), formats=[FORMATS[mime]]) as src:
            square = ImageOps.fit(ImageOps.exif_transpose(src), (320,320), Image.Resampling.LANCZOS)
            rgba = square.convert("RGBA")
    except Image.DecompressionBombError:
        raise HTTPException(422, "This image is too large to process. Choose a smaller copy.") from None
    except (OSError, SyntaxError, ValueError, EOFError, struct.error):
        raise HTTPException(422, "The upload could not be decoded. Export a new JPEG or PNG and try again.") from None

    clean = Image.new("RGB", square.size, "white")
    clean.paste(rgba, mask=rgba.getchannel("A"))
    out = io.BytesIO()
    clean.save(out, format="JPEG", quality=84)
    if out.tell() > 98304:
        raise HTTPException(413, "Try a photo with less detail.")
    return out.getvalue()
