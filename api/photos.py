"""Normalize untrusted image bytes before storing an opt-in thumbnail."""
import io
from PIL import Image, ImageOps
from fastapi import HTTPException

MAX_BYTES = 3 * 1024 * 1024
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG"}


def thumbnail(body, mime):
    if len(body) > MAX_BYTES:
        raise HTTPException(413, "Choose a photo smaller than 3 MB.")
    if mime not in FORMATS:
        raise HTTPException(415, "Choose a JPEG or PNG photo.")
    try:
        with Image.open(io.BytesIO(body), formats=[FORMATS[mime]]) as src:
            w, h = src.size
            if min(w,h) < 64 or max(w,h) > 6000 or w*h > 16_000_000 or src.is_animated:
                raise HTTPException(422, "Use one still photo, at least 64 pixels per side and at most 16 megapixels.")
            src.verify()
        with Image.open(io.BytesIO(body), formats=[FORMATS[mime]]) as src:
            square = ImageOps.fit(ImageOps.exif_transpose(src), (320,320), Image.Resampling.LANCZOS)
            rgba = square.convert("RGBA")
            clean = Image.new("RGB", square.size, "white")
            clean.paste(rgba, mask=rgba.getchannel("A"))
            out = io.BytesIO()
            clean.save(out, format="JPEG", quality=84)
            if out.tell() > 98304:
                raise HTTPException(413, "Try a simpler image.")
            return out.getvalue()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "This photo could not be read. Choose a valid JPEG or PNG.") from None
