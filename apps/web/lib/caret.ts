let ctx: CanvasRenderingContext2D | null = null;

/** Rough viewport position of the text caret in a single line input, for the login bot to look at. */
export function caretPoint(el: HTMLInputElement): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  ctx ??= document.createElement("canvas").getContext("2d");
  const text = el.type === "password" ? "•".repeat(el.value.length) : el.value.slice(0, el.selectionEnd ?? el.value.length);
  let width = text.length * 8;
  if (ctx) {
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    width = ctx.measureText(text).width;
  }
  const left = parseFloat(cs.paddingLeft) || 0;
  const right = parseFloat(cs.paddingRight) || 0;
  return { x: r.left + left + Math.min(width - el.scrollLeft, r.width - left - right), y: r.top + r.height / 2 };
}
