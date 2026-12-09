// Reading fonts that aren't on the phone: Literata, included with BookNest (SIL Open Font License).
const asset = name => new URL(`../vendor/fonts/${name}`, import.meta.url).href;
const LITERATA = [['400', 'normal'], ['400', 'italic'], ['700', 'normal'], ['700', 'italic']]
  .map(([w, s]) => `@font-face{font-family:"Literata";font-weight:${w};font-style:${s};font-display:swap;src:url("${asset(`literata-latin-${w}-${s}.woff2`)}") format("woff2");}`)
  .join('');

/** @font-face rules a book page needs for the chosen font. */
export async function fontFaceCSS(fontId) {
  return fontId === 'literata' ? LITERATA : '';
}
