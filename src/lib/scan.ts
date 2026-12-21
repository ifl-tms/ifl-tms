// Phone document scanning in the browser: shrink, auto-crop to the paper, boost contrast, and combine pages into one PDF.
// Runs entirely on the phone; nothing is sent until the driver presses Upload.

const MAX_SIDE = 2000;

async function loadImage(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
}

/** Finds the bright paper area on a darker background. Returns null when the photo has no clear page edge. */
export function findPaperBounds(gray: Uint8ClampedArray, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const mean = sum / gray.length;
  const thr = Math.min(235, mean + 20);
  const rowHits = new Array<number>(h).fill(0), colHits = new Array<number>(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (gray[y * w + x] > thr) { rowHits[y]++; colHits[x]++; }
  const rowMin = w * 0.3, colMin = h * 0.3;
  const top = rowHits.findIndex((v) => v > rowMin), bottom = h - 1 - [...rowHits].reverse().findIndex((v) => v > rowMin);
  const left = colHits.findIndex((v) => v > colMin), right = w - 1 - [...colHits].reverse().findIndex((v) => v > colMin);
  if (top < 0 || left < 0 || bottom <= top || right <= left) return null;
  const bw = right - left + 1, bh = bottom - top + 1;
  // Only crop when it removes a real border and keeps a page-sized area.
  if (bw * bh > w * h * 0.95 || bw * bh < w * h * 0.2) return null;
  const m = Math.round(Math.min(w, h) * 0.01);
  return { x: Math.max(0, left - m), y: Math.max(0, top - m), w: Math.min(w - left + m, bw + 2 * m), h: Math.min(h - top + m, bh + 2 * m) };
}

/** Returns an enhanced JPEG of one page. `rotate` is in quarter turns clockwise. */
export async function processPage(file: Blob, opts: { enhance: boolean; rotate: number }): Promise<Blob> {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  let w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  let canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  let ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  img.close();

  if (opts.enhance) {
    // Crop using a small grey copy, then stretch contrast so print stays dark and paper white.
    const sw = 200, sh = Math.max(1, Math.round((h / w) * 200));
    const small = document.createElement("canvas");
    small.width = sw; small.height = sh;
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    sctx.drawImage(canvas, 0, 0, sw, sh);
    const sd = sctx.getImageData(0, 0, sw, sh).data;
    const g = new Uint8ClampedArray(sw * sh);
    for (let i = 0; i < g.length; i++) g[i] = (sd[i * 4] * 299 + sd[i * 4 + 1] * 587 + sd[i * 4 + 2] * 114) / 1000;
    const b = findPaperBounds(g, sw, sh);
    if (b) {
      const fx = w / sw, fy = h / sh;
      const cw = Math.round(b.w * fx), ch = Math.round(b.h * fy);
      const c2 = document.createElement("canvas");
      c2.width = cw; c2.height = ch;
      c2.getContext("2d")!.drawImage(canvas, Math.round(b.x * fx), Math.round(b.y * fy), cw, ch, 0, 0, cw, ch);
      canvas = c2; w = cw; h = ch;
      ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    }
    const data = ctx.getImageData(0, 0, w, h);
    const d = data.data;
    const hist = new Array<number>(256).fill(0);
    for (let i = 0; i < d.length; i += 16) hist[(d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0]++;
    const total = hist.reduce((a, c) => a + c, 0);
    let lo = 0, hi = 255, acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > total * 0.02) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > total * 0.1) { hi = i; break; } }
    const span = Math.max(30, hi - lo);
    for (let i = 0; i < d.length; i += 4) {
      const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      const v = Math.max(0, Math.min(255, ((y - lo) * 255) / span));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
  }

  const turns = ((opts.rotate % 4) + 4) % 4;
  if (turns) {
    const r = document.createElement("canvas");
    r.width = turns % 2 ? h : w; r.height = turns % 2 ? w : h;
    const rctx = r.getContext("2d")!;
    rctx.translate(r.width / 2, r.height / 2);
    rctx.rotate((turns * Math.PI) / 2);
    rctx.drawImage(canvas, -w / 2, -h / 2);
    canvas = r;
  }
  return new Promise((res, rej) => canvas.toBlob((bl) => (bl ? res(bl) : rej(new Error("Could not process the photo"))), "image/jpeg", 0.82));
}

/** Combines page JPEGs into one PDF, each page sized to its photo (fits on letter paper when printed). */
export async function pagesToPdf(pages: Blob[]): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const p of pages) {
    const img = await pdf.embedJpg(new Uint8Array(await p.arrayBuffer()));
    const maxW = 612, maxH = 792;
    const s = Math.min(maxW / img.width, maxH / img.height);
    const page = pdf.addPage([img.width * s, img.height * s]);
    page.drawImage(img, { x: 0, y: 0, width: img.width * s, height: img.height * s });
  }
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}
