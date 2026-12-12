// aivis-lint-tokens: allow rgb — canvas 2D cannot resolve CSS variables, so this is the single place that turns a
// design token into an rgba() string for ctx.fillStyle / strokeStyle. Callers pass token names, never literal colors.

export type RGB = [number, number, number];

/** Resolve a color token (e.g. '--accent') from :root to RGB channels. Supports #rgb/#rrggbb and rgb()/rgba(). */
export function tokenRgb(name: string): RGB {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
  }
  const fn = raw.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  return [128, 128, 128];
}

/** Canvas color string from RGB channels and alpha. */
export function withAlpha([r, g, b]: RGB, alpha: number): string {
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}
