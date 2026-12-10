// A photo picked on a phone or computer, shrunk to a small WebP data URL before it's sent: at most 1280 px on its
// longest side, compressed hard, and stepped down further until it's under the target size. Browsers that can't make
// WebP themselves (Safari on iPhone, iPad and Mac) use a small WebP encoder that's only downloaded when needed.

const TARGET = 110_000;   // characters of data URL, about 80 KB of image
const STEPS = [[1280, 0.6], [1280, 0.5], [1080, 0.5], [960, 0.45], [800, 0.42], [640, 0.4]];

let nativeWebp;
function canvasMakesWebp() {
  if (nativeWebp === undefined) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    nativeWebp = c.toDataURL("image/webp").startsWith("data:image/webp");
  }
  return nativeWebp;
}

async function open(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // older browsers: through an <img>
    const src = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    } catch {
      throw new Error("This browser can't open that photo. Use a JPG or PNG (on iPhone, set the camera to Most Compatible).");
    } finally {
      URL.revokeObjectURL(src);
    }
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Couldn't read the shrunk photo."));
    r.readAsDataURL(blob);
  });
}

async function encode(canvas, quality) {
  if (canvasMakesWebp()) return canvas.toDataURL("image/webp", quality);
  const { default: encodeWebp } = await import("@jsquash/webp/encode");
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  const buffer = await encodeWebp(data, { quality: Math.round(quality * 100), method: 4 });
  return blobToDataUrl(new Blob([buffer], { type: "image/webp" }));
}

/** The image file as a WebP data URL, as small as it can be while still showing the vehicle clearly. */
export async function photoToWebp(file) {
  if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) throw new Error("That file isn't a photo.");
  const img = await open(file);
  const w0 = img.width, h0 = img.height;
  let best = null;
  for (const [side, quality] of STEPS) {
    const scale = Math.min(1, side / Math.max(w0, h0));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = await encode(canvas, quality);
    if (!best || url.length < best.length) best = url;
    if (url.length <= TARGET) break;
  }
  img.close?.();
  return best;
}
