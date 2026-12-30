/** Lecture d'un QR code dans une image (capture d'écran ou photo), sans l'envoyer nulle part. */

/** Côtés essayés, en pixels : une grande photo se lit souvent mieux réduite. */
const SIDES = [1600, 1000, 600];

/** Texte du QR code ; `null` si l'image n'en contient pas de lisible. */
export async function readQrImage(file: File): Promise<string | null> {
  const [{ default: jsQR }, image] = await Promise.all([
    import('jsqr'),
    createImageBitmap(file).catch(() => null),
  ]);
  if (!image) return null;
  try {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      context.canvas.width = width;
      context.canvas.height = height;
      // Fond blanc : une capture peut être transparente.
      context.fillStyle = 'white';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const text = jsQR(context.getImageData(0, 0, width, height).data, width, height)?.data;
      if (text) return text;
    }
    return null;
  } finally {
    image.close();
  }
}
