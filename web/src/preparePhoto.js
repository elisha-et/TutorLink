// The server still validates uploads independently. Bound source dimensions
// before asking the browser to allocate an uncompressed camera image.
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_EDGE = 16384;
const MAX_PIXELS = 64_000_000;
const unreadable = "This photo couldn’t be opened. Export a new JPG or PNG and try again.";

export class PhotoError extends Error {}

function checkSize(width, height) {
  if (Math.min(width, height) < 64) {
    throw new PhotoError("Choose a photo at least 64 pixels wide and tall.");
  }
  if (Math.max(width, height) > MAX_EDGE || width * height > MAX_PIXELS) {
    throw new PhotoError("Choose a smaller copy, up to 64 megapixels and 16,384 pixels per side.");
  }
}

// Inspect the bytes, since file pickers sometimes supply an empty or incorrect MIME.
function inspect(data) {
  if (data.byteLength < 24) throw new PhotoError(unreadable);
  if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a) {
    if (data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452) throw new PhotoError(unreadable);
    checkSize(data.getUint32(16), data.getUint32(20));
    // An animated PNG declares acTL before its first IDAT chunk.
    for (let i = 8; i + 12 <= data.byteLength; i += 12 + data.getUint32(i)) {
      const type = data.getUint32(i + 4);
      if (type === 0x6163544c) throw new PhotoError("Choose a still photo instead of an animated PNG.");
      if (type === 0x49444154) return "image/png";
    }
    throw new PhotoError(unreadable);
  }
  if (data.getUint16(0) !== 0xffd8) {
    throw new PhotoError("Choose a JPG or PNG. For HEIC photos, export a JPEG first.");
  }
  // Skip length-prefixed JPEG metadata and read the first frame header.
  for (let i = 2; i + 4 <= data.byteLength;) {
    if (data.getUint8(i) !== 0xff) break;
    while (i < data.byteLength && data.getUint8(i) === 0xff) i++;
    if (i + 3 > data.byteLength) break;
    const marker = data.getUint8(i++);
    const size = data.getUint16(i);
    if (marker === 0xda || marker === 0xd9 || size < 2 || i + size > data.byteLength) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (size < 8) break;
      checkSize(data.getUint16(i + 5), data.getUint16(i + 3));
      return "image/jpeg";
    }
    i += size;
  }
  throw new PhotoError(unreadable);
}

export async function preparePhoto(file) {
  if (file.size > MAX_BYTES) throw new PhotoError("Choose a JPG or PNG up to 25 MB.");
  const type = inspect(new DataView(await file.arrayBuffer()));
  const url = URL.createObjectURL(file.slice(0, file.size, type));
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    image.src = url;
    // Decode in display orientation, including the camera's EXIF rotation.
    await image.decode();
    const {naturalWidth: w, naturalHeight: h} = image;
    checkSize(w, h);
    const side = Math.min(w, h);
    const edge = Math.min(1024, side);
    canvas.width = canvas.height = edge;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new PhotoError("Couldn’t prepare this photo. Try a smaller copy.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, edge, edge);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (w-side)/2, (h-side)/2, side, side, 0, 0, edge, edge);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!jpeg?.size || jpeg.type !== "image/jpeg" || jpeg.size > 3 * 1024 * 1024) {
      throw new PhotoError("Couldn’t prepare this photo. Try a smaller copy.");
    }
    return jpeg;
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError(unreadable);
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}
