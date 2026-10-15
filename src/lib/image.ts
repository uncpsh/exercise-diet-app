/** 前端图片处理：发给 AI 前压缩到长边 ≤ 1024px；另做一张小缩略图存本地（原图不保存） */

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // decode 完成后图片数据已在内存里，可以释放 URL
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function draw(img: HTMLImageElement, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持图片处理');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export interface CompressedImage {
  /** 不含 data: 前缀的 base64 */
  base64: string;
  mediaType: 'image/jpeg';
  width: number;
  height: number;
}

export async function compressImage(file: Blob, maxEdge = 1024, quality = 0.8): Promise<CompressedImage> {
  const img = await loadImage(file);
  const canvas = draw(img, maxEdge);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mediaType: 'image/jpeg', width: canvas.width, height: canvas.height };
}

export async function makeThumbnail(file: Blob, maxEdge = 160): Promise<string> {
  const img = await loadImage(file);
  return draw(img, maxEdge).toDataURL('image/jpeg', 0.6);
}
