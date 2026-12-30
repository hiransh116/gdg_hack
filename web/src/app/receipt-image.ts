export async function receiptImage(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('Choose a JPEG, PNG or WebP receipt image. PDFs and SVGs are not supported.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose an image under 10 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    if (
      !bitmap.width ||
      !bitmap.height ||
      bitmap.width > 15000 ||
      bitmap.height > 15000 ||
      bitmap.width * bitmap.height > 50000000
    )
      throw new Error('Receipt image dimensions are too large.');
    const canvas = document.createElement('canvas'),
      ratio = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable in this browser.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.58, 0.45]) {
      const result = canvas.toDataURL('image/jpeg', quality);
      if (result.length <= 240000) return result;
    }
    throw new Error(
      'Receipt is too detailed for the free upload limit. Crop or resize it, keeping totals legible.',
    );
  } finally {
    bitmap.close();
  }
}
