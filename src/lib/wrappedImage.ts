import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { hiRes } from './ytm';
import type { Wrapped } from './wrapped';

/** The shareable summary picture, drawn on a canvas so it can be copied to the clipboard. */

const W = 1080;
const H = 1350;
const FONT = 'system-ui, "Segoe UI", Roboto, sans-serif';

/**
 * Fetch artwork through the app's HTTP plugin. Drawing an ordinary cross-site image onto a canvas would
 * make the canvas unreadable (and the copy fail), but bytes fetched this way are ours to use.
 */
export async function loadCover(url: string): Promise<ImageBitmap | null> {
  if (!url.startsWith('http')) return null;
  try {
    const res = await tauriFetch(hiRes(url, 600));
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}

/** Shorten text with an ellipsis until it fits. */
function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderCard(w: Wrapped, cover: ImageBitmap | null): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#ff1f3d');
  bg.addColorStop(0.55, '#7a0a24');
  bg.addColorStop(1, '#14040a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath(); ctx.arc(960, 120, 360, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(80, 1260, 300, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';

  // Header
  ctx.globalAlpha = 0.85;
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText('YOUTUBE MUSIC', 72, 104);
  ctx.globalAlpha = 1;
  ctx.font = `900 150px ${FONT}`;
  ctx.fillText(w.period.label, 66, 250);
  ctx.font = `800 64px ${FONT}`;
  ctx.fillText('Wrapped', 72, 326);

  // Big numbers
  ctx.font = `900 104px ${FONT}`;
  ctx.fillText(w.minutes.toLocaleString(), 72, 520);
  ctx.globalAlpha = 0.8;
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText('minutes listened', 72, 566);
  ctx.globalAlpha = 1;
  ctx.font = `900 104px ${FONT}`;
  ctx.fillText(w.plays.toLocaleString(), 72, 700);
  ctx.globalAlpha = 0.8;
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText('songs played', 72, 746);
  ctx.globalAlpha = 1;

  // Artwork of the top song
  if (cover) {
    ctx.save();
    roundRect(ctx, 640, 400, 368, 368, 28);
    ctx.clip();
    ctx.drawImage(cover, 640, 400, 368, 368);
    ctx.restore();
  } else {
    // No artwork available: a tile with a play symbol, so it still looks deliberate.
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, 640, 400, 368, 368, 28);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.moveTo(790, 530);
    ctx.lineTo(790, 638);
    ctx.lineTo(884, 584);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
  }

  // Lists
  const list = (title: string, rows: string[], x: number) => {
    ctx.fillStyle = '#fff';
    ctx.globalAlpha = 0.75;
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(title.toUpperCase(), x, 876);
    ctx.globalAlpha = 1;
    rows.forEach((row, i) => {
      const y = 940 + i * 66;
      ctx.font = `800 36px ${FONT}`;
      ctx.fillText(String(i + 1), x, y);
      ctx.font = `600 36px ${FONT}`;
      ctx.fillText(fit(ctx, row, 410), x + 48, y);
    });
  };
  list('Top artists', w.topArtists.slice(0, 5).map((a) => a.name), 72);
  list('Top songs', w.topSongs.slice(0, 5).map((s) => s.title), 568);

  ctx.globalAlpha = 0.6;
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText('Made with Youtube Music for Desktop', 72, 1290);
  ctx.globalAlpha = 1;

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the picture'))), 'image/png'));
}

export async function copyImage(blob: Blob): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}
