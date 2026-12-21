const LONGEST_SIDE = 1600;

/**
 * Draws a picture or a video frame at a size worth sending. Drawing it again also leaves behind
 * the place and device details that phones hide in photos; the server repeats this to be sure.
 */
export function drawPhoto(source, width, height) {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { url: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height };
}

const FACE_SIDE = 512;
/** The middle of a picture as a square, for a profile. */
function drawFace(image) {
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(FACE_SIDE, side);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return { url: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height };
}

export async function readPhoto(file, { face = false } = {}) {
  let image;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error("That file couldn't be opened as a photo. Try a JPEG or PNG.");
  }
  const photo = face ? drawFace(image) : drawPhoto(image, image.width, image.height);
  image.close();
  return photo;
}
