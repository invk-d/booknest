// Reading fonts that aren't on the phone: Literata (included, open licence) and Bookerly
// (Amazon's font, which can't be included, so readers add their own copy of the font files).
import { db } from './db.js';

const asset = name => new URL(`../vendor/fonts/${name}`, import.meta.url).href;
const LITERATA = [['400', 'normal'], ['400', 'italic'], ['700', 'normal'], ['700', 'italic']]
  .map(([w, s]) => `@font-face{font-family:"Literata";font-weight:${w};font-style:${s};font-display:swap;src:url("${asset(`literata-latin-${w}-${s}.woff2`)}") format("woff2");}`)
  .join('');

let bookerly = null;   // [{ url, weight, style }] once loaded from storage

async function bookerlyFaces() {
  if (bookerly) return bookerly;
  const rec = await db.get('fonts', 'Bookerly').catch(() => null);
  bookerly = (rec?.files || []).map(f => ({ url: URL.createObjectURL(f.blob), weight: f.weight, style: f.style }));
  return bookerly;
}

export async function hasBookerly() { return (await bookerlyFaces()).length > 0; }

/** @font-face rules a book page needs for the chosen font. */
export async function fontFaceCSS(fontId) {
  if (fontId === 'literata') return LITERATA;
  if (fontId === 'bookerly') {
    const faces = (await bookerlyFaces()).map(f =>
      `@font-face{font-family:"Bookerly";font-weight:${f.weight};font-style:${f.style};src:url("${f.url}");}`).join('');
    return faces + LITERATA;   // Literata stands in for any style that wasn't added
  }
  return '';
}

/** Lets the font buttons in the Appearance sheet show each font in its own face. */
export async function registerPreviewFonts() {
  if (!document.getElementById('bn-font-preview')) {
    const st = document.createElement('style');
    st.id = 'bn-font-preview';
    document.head.appendChild(st);
  }
  document.getElementById('bn-font-preview').textContent = await fontFaceCSS('bookerly');
}

/** Saves the chosen Bookerly font files (regular, italic, bold…). Returns how many were usable. */
export async function installBookerly(files) {
  const out = [];
  for (const file of files) {
    if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) continue;
    const buf = await file.arrayBuffer();
    try { await new FontFace('BookNestCheck', buf).load(); } catch (e) { continue; }   // not a font
    const n = file.name.toLowerCase();
    out.push({ blob: new Blob([buf], { type: file.type || 'font/ttf' }), name: file.name,
               weight: /bold|black|heavy|semibold/.test(n) ? '700' : '400',
               style: /italic|oblique/.test(n) ? 'italic' : 'normal' });
  }
  if (!out.length) return 0;
  await db.put('fonts', { name: 'Bookerly', files: out });
  bookerly?.forEach(f => URL.revokeObjectURL(f.url));
  bookerly = null;
  return out.length;
}

export async function removeBookerly() {
  await db.del('fonts', 'Bookerly');
  bookerly?.forEach(f => URL.revokeObjectURL(f.url));
  bookerly = null;
}
