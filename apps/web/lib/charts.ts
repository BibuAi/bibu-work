// Native charts for ```chart blocks in answers, drawn as plain SVG in the BibuWork style.
// The agent writes a small JSON spec; this turns it into a figure with a legend, hover titles on
// every mark and a data table. Colours follow the validated categorical order (blue first, like the
// app accent), assigned per series in fixed order and never cycled; more than 8 series are cut.

export type ChartSpec = {
  type?: "line" | "area" | "bar" | "pie" | "donut" | "scatter";
  title?: string;
  subtitle?: string;
  labels?: Array<string | number>;
  x?: Array<string | number>;
  series?: Array<{ name: string; data: Array<number | null | [number, number]> }>;
  data?: Array<number | null>;
  unit?: string;
  xLabel?: string;
  yLabel?: string;
};

const COLORS = ["#257DE0", "#F47230", "#00B894", "#F2A600", "#EE7FAC", "#008A17", "#6A4CE2", "#EC4647"];
const OTHER = "#B8B6C4";

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const num = (v: number, unit = "") => `${v.toLocaleString("de-DE", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;
const short = (v: number) => (Math.abs(v) >= 1e6 ? `${num(v / 1e6)} Mio.` : Math.abs(v) >= 1e4 ? `${num(v / 1e3)} Tsd.` : num(v));

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  if (out[out.length - 1]! < max) out.push(out[out.length - 1]! + step);
  return out;
}

/** Bar path with 4px rounded data end and a square base. */
function barPath(x: number, y0: number, w: number, y1: number): string {
  const up = y1 < y0;
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (h < 0.5) return "";
  return up
    ? `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

function legend(items: Array<{ name: string; color: string; extra?: string }>): string {
  return `<div class="bchart-legend">${items.map((i) => `<span><i style="background:${i.color}"></i>${esc(i.name)}${i.extra ? ` <em>${esc(i.extra)}</em>` : ""}</span>`).join("")}</div>`;
}

function table(head: string[], rows: Array<Array<string | number>>): string {
  return `<details class="bchart-table"><summary>Daten als Tabelle</summary><div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
    .join("")}</tbody></table></div></details>`;
}

function normalize(spec: ChartSpec) {
  const labels = (spec.labels ?? spec.x ?? []).map(String);
  const series = (spec.series ?? (spec.data ? [{ name: spec.title ?? "Werte", data: spec.data }] : [])).slice(0, COLORS.length);
  if (!series.length) throw new Error("Keine Daten");
  return { labels, series };
}

function cartesian(spec: ChartSpec): string {
  const type = spec.type ?? "bar";
  const { labels, series } = normalize(spec);
  const scatter = type === "scatter";
  const pts = series.map((s) =>
    s.data.map((d, i) => (Array.isArray(d) ? { x: d[0], y: d[1] } : d === null || d === undefined ? null : { x: i, y: Number(d) })),
  );
  const ys = pts.flat().filter(Boolean).map((p) => p!.y);
  if (!ys.length) throw new Error("Keine Zahlen");
  // Bars and areas need the zero baseline; lines and dots may zoom in on their range.
  const zero = type === "bar" || type === "area" || Math.min(...ys) <= 0 || Math.min(...ys) < (Math.max(...ys) - Math.min(...ys)) * 0.5;
  const yTicks = zero ? niceTicks(Math.min(0, ...ys), Math.max(0, ...ys)) : niceTicks(Math.min(...ys), Math.max(...ys));
  const yMin = yTicks[0]!;
  const yMax = yTicks[yTicks.length - 1]!;
  const n = scatter ? 0 : Math.max(labels.length, ...series.map((s) => s.data.length));
  const xs = scatter ? pts.flat().filter(Boolean).map((p) => p!.x) : [];
  const xTicks = scatter ? niceTicks(Math.min(...xs), Math.max(...xs), 5) : [];

  // Room for tick labels, also when phones show them in larger type.
  const tickW = Math.max(...yTicks.map((t) => short(t).length)) * 10 + 16;
  const direct = (type === "line" || type === "area") && series.length > 1 && series.length <= 4;
  const W = 640;
  const H = 300;
  const m = { l: tickW, r: direct ? 110 : 16, t: 14, b: spec.xLabel ? 52 : 36 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const Y = (v: number) => m.t + ph - ((v - yMin) / (yMax - yMin)) * ph;
  const band = n ? pw / n : pw;
  const X = scatter ? (v: number) => m.l + ((v - xTicks[0]!) / (xTicks[xTicks.length - 1]! - xTicks[0]!)) * pw : (i: number) => m.l + band * i + band / 2;
  const unit = spec.unit ?? "";
  const label = (i: number) => labels[i] ?? String(i + 1);

  let g = "";
  // Grid and axes, recessive.
  for (const t of yTicks) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" style="stroke:${t === 0 ? "var(--line-strong,#CFCFD8)" : "var(--line,#ECECF0)"}" stroke-width="1"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end" class="ax">${esc(short(t))}</text>`;
  if (scatter) {
    for (const t of xTicks) g += `<text x="${X(t)}" y="${H - m.b + 22}" text-anchor="middle" class="ax">${esc(short(t))}</text>`;
  } else {
    const every = Math.max(1, Math.ceil(n / Math.floor(pw / 56)));
    for (let i = 0; i < n; i += every) g += `<text x="${X(i)}" y="${H - m.b + 22}" text-anchor="middle" class="ax">${esc(label(i).length > 12 ? `${label(i).slice(0, 11)}…` : label(i))}</text>`;
  }
  if (spec.xLabel) g += `<text x="${m.l + pw / 2}" y="${H - 6}" text-anchor="middle" class="ax-t">${esc(spec.xLabel)}</text>`;

  if (type === "bar") {
    const k = series.length;
    const bw = Math.max(3, Math.min(24, (band * 0.72 - 2 * (k - 1)) / k));
    const gw = bw * k + 2 * (k - 1);
    series.forEach((s, si) =>
      pts[si]!.forEach((p, i) => {
        if (!p) return;
        const x = m.l + band * i + (band - gw) / 2 + si * (bw + 2);
        g += `<path d="${barPath(x, Y(0), bw, Y(p.y))}" fill="${COLORS[si]}"><title>${esc(`${label(i)} · ${s.name}: ${num(p.y, unit)}`)}</title></path>`;
      }),
    );
  } else if (type === "line" || type === "area") {
    series.forEach((s, si) => {
      const c = COLORS[si]!;
      const seg = pts[si]!.map((p) => (p ? `${X(p.x)},${Y(p.y)}` : null));
      const path = seg.reduce((d, q, i) => (q ? `${d}${d && seg[i - 1] ? "L" : "M"}${q}` : d), "");
      if (type === "area") {
        const valid = pts[si]!.filter(Boolean) as Array<{ x: number; y: number }>;
        if (valid.length) g += `<path d="M${X(valid[0]!.x)},${Y(0)}${valid.map((p) => `L${X(p.x)},${Y(p.y)}`).join("")}L${X(valid[valid.length - 1]!.x)},${Y(0)}Z" fill="${c}" fill-opacity=".14"/>`;
      }
      g += `<path d="${path}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      pts[si]!.forEach((p, i) => {
        if (!p) return;
        g += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="9" fill="transparent"><title>${esc(`${label(i)} · ${s.name}: ${num(p.y, unit)}`)}</title></circle>`;
      });
      const last = [...pts[si]!].reverse().find(Boolean);
      if (last) g += `<circle cx="${X(last.x)}" cy="${Y(last.y)}" r="4" fill="${c}" style="stroke:var(--surface,#fff)" stroke-width="2"/>`;
    });
    if (direct) {
      // Name labels at the line ends, nudged apart so they never overlap.
      const ends = series
        .map((s, si) => ({ s, si, p: [...pts[si]!].reverse().find(Boolean) }))
        .filter((e) => e.p)
        .map((e) => ({ ...e, y: Y(e.p!.y) }))
        .sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 15) ends[i]!.y = ends[i - 1]!.y + 15;
      for (const e of ends) g += `<text x="${W - m.r + 10}" y="${e.y + 4}" class="lbl">${esc(e.s.name.length > 12 ? `${e.s.name.slice(0, 11)}…` : e.s.name)}</text>`;
    }
  } else {
    series.forEach((s, si) =>
      pts[si]!.forEach((p) => {
        if (!p) return;
        g += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="5" fill="${COLORS[si]}" style="stroke:var(--surface,#fff)" stroke-width="2"><title>${esc(`${s.name}: ${num(p.x)} · ${num(p.y, unit)}`)}</title></circle>`;
      }),
    );
  }

  const svg = `<svg class="bchart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(spec.title ?? "Diagramm")}">${g}</svg>`;
  const rows = scatter
    ? series.flatMap((s, si) => pts[si]!.filter(Boolean).map((p) => [s.name, num(p!.x), num(p!.y, unit)]))
    : Array.from({ length: n }, (_, i) => [label(i), ...series.map((s, si) => (pts[si]![i] ? num(pts[si]![i]!.y, unit) : "–"))]);
  const head = scatter ? ["Reihe", spec.xLabel ?? "x", spec.yLabel ?? "y"] : [spec.xLabel ?? "", ...series.map((s) => s.name)];
  return `${series.length > 1 ? legend(series.map((s, i) => ({ name: s.name, color: COLORS[i]! }))) : ""}${spec.yLabel ? `<div class="bchart-ylabel">${esc(spec.yLabel)}</div>` : ""}${svg}${table(head, rows)}`;
}

function donut(spec: ChartSpec): string {
  const { labels, series } = normalize(spec);
  const values = series[0]!.data.map((d) => (Array.isArray(d) ? d[1] : Number(d ?? 0)));
  let items = values.map((v, i) => ({ name: labels[i] ?? `Teil ${i + 1}`, v: Math.max(0, v), color: COLORS[i] ?? OTHER }));
  if (items.length > 6) {
    const rest = items.slice(5).reduce((a, b) => a + b.v, 0);
    items = [...items.slice(0, 5), { name: "Andere", v: rest, color: OTHER }];
  }
  const total = items.reduce((a, b) => a + b.v, 0) || 1;
  const R = 92;
  const r = 58;
  const cx = 110;
  const cy = 110;
  let a0 = -Math.PI / 2;
  let g = "";
  for (const it of items) {
    const a1 = a0 + (it.v / total) * Math.PI * 2;
    const big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
    const d = it.v / total >= 0.9999 ? `M${cx - R},${cy}A${R},${R} 0 1 1 ${cx + R},${cy}A${R},${R} 0 1 1 ${cx - R},${cy}M${cx - r},${cy}A${r},${r} 0 1 0 ${cx + r},${cy}A${r},${r} 0 1 0 ${cx - r},${cy}Z` : `M${p(R, a0)}A${R},${R} 0 ${big} 1 ${p(R, a1)}L${p(r, a1)}A${r},${r} 0 ${big} 0 ${p(r, a0)}Z`;
    g += `<path d="${d}" fill="${it.color}" style="stroke:var(--surface,#fff)" stroke-width="2" fill-rule="evenodd"><title>${esc(`${it.name}: ${num(it.v, spec.unit)} (${num((it.v / total) * 100)} %)`)}</title></path>`;
    a0 = a1;
  }
  g += `<text x="${cx}" y="${cy - 2}" text-anchor="middle" class="tot">${esc(short(total))}</text><text x="${cx}" y="${cy + 16}" text-anchor="middle" class="ax">${esc(spec.unit ?? "gesamt")}</text>`;
  const svg = `<svg class="bchart-svg donut" viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="${esc(spec.title ?? "Diagramm")}">${g}</svg>`;
  const leg = `<div class="bchart-legend col">${items.map((i) => `<span><i style="background:${i.color}"></i>${esc(i.name)} <em>${esc(`${num((i.v / total) * 100, "%")}`)}</em></span>`).join("")}</div>`;
  return `<div class="bchart-donut">${svg}${leg}</div>${table(["Teil", "Wert", "Anteil"], items.map((i) => [i.name, num(i.v, spec.unit), num((i.v / total) * 100, "%")]))}`;
}

/** HTML for a ```chart block. Invalid specs come back as a readable error card. */
export function renderChart(source: string): string {
  try {
    const spec = JSON.parse(source) as ChartSpec;
    const body = spec.type === "pie" || spec.type === "donut" ? donut(spec) : cartesian(spec);
    const head = spec.title || spec.subtitle ? `<figcaption>${spec.title ? `<b>${esc(spec.title)}</b>` : ""}${spec.subtitle ? `<span>${esc(spec.subtitle)}</span>` : ""}</figcaption>` : "";
    return `<figure class="bchart">${head}${body}</figure>`;
  } catch (err) {
    return `<div class="bchart bchart-err">Diagramm konnte nicht gezeichnet werden: ${esc(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

