// The Bibu UI kit: injected into every render_html view (sandboxed iframe), so the agent's
// interactive answers look like part of BibuWork instead of picking their own style. Plain HTML
// elements are styled by default; a few classes cover the common building blocks. The agent is
// told about them in the render_html description and the system prompt.
export const BIBU_KIT_CSS = `
@import url("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;700&family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap");
:root {
  --bg: #F7F7F9; --surface: #FFFFFF; --sunken: #F0F0F4; --line: #E9E9EE; --line-strong: #DADAE2;
  --ink: #16141D; --ink-2: #4A4857; --ink-3: #7D7B8A;
  --accent: #2563EB; --accent-bg: #EEF3FF; --ok: #1F8A5B; --ok-bg: #E6F4EC; --warn: #9A5F0E; --warn-bg: #FBF1DF; --err: #B3261E; --err-bg: #FDF3F2;
  --c1: #257DE0; --c2: #F47230; --c3: #00B894; --c4: #F2A600; --c5: #EE7FAC; --c6: #008A17; --c7: #6A4CE2; --c8: #EC4647;
  --radius: 12px; --ease: cubic-bezier(.22,.8,.24,1);
  --ui: "Instrument Sans", "Segoe UI", system-ui, sans-serif; --display: "Bricolage Grotesque", var(--ui); --mono: "JetBrains Mono", ui-monospace, Consolas, monospace;
  color-scheme: light;
}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; background: var(--surface); color: var(--ink); font-family: var(--ui); font-size: 14.5px; line-height: 1.55; -webkit-font-smoothing: antialiased; }
body { padding: 18px; }
h1, h2, h3, h4 { font-family: var(--display); font-weight: 700; letter-spacing: -.02em; line-height: 1.2; margin: 0 0 8px; }
h1 { font-size: 24px; } h2 { font-size: 19px; } h3 { font-size: 16px; } h4 { font-size: 14.5px; }
p { margin: 0 0 10px; } small, .muted { color: var(--ink-3); } .small { font-size: 12.5px; }
a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(37,99,235,.35); }
hr, .divider { border: 0; border-top: 1px solid var(--line); margin: 14px 0; }
code, kbd { font-family: var(--mono); font-size: 12.5px; background: var(--sunken); padding: 1px 6px; border-radius: 6px; }
pre { font-family: var(--mono); font-size: 12.5px; background: #FBFBFD; border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 14px; overflow: auto; }
pre code { background: none; padding: 0; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Controls */
button, .btn { font: inherit; font-size: 13.5px; font-weight: 500; height: 36px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; transition: background .15s var(--ease), border-color .15s var(--ease), transform .12s var(--ease); }
button:hover, .btn:hover { background: var(--bg); border-color: #C9C9D3; }
button:active, .btn:active { transform: scale(.98); }
button:disabled { opacity: .5; cursor: default; }
button.primary, .btn.primary { background: var(--ink); color: #fff; border-color: var(--ink); }
button.primary:hover, .btn.primary:hover { background: #2C2838; }
button.accent, .btn.accent { background: var(--accent); color: #fff; border-color: var(--accent); }
button.ghost, .btn.ghost { border-color: transparent; background: transparent; color: var(--ink-2); }
button.ghost:hover { background: var(--sunken); color: var(--ink); }
button.danger { color: var(--err); }
button.sm { height: 30px; padding: 0 10px; font-size: 12.5px; border-radius: 8px; }
input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), select, textarea { font: inherit; font-size: 14px; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--surface); color: var(--ink); outline: 0; transition: border-color .15s var(--ease), box-shadow .15s var(--ease); }
textarea { min-height: 90px; resize: vertical; }
input:focus, select:focus, textarea:focus { border-color: #93B4F8; box-shadow: 0 0 0 4px rgba(37,99,235,.13); }
input[type=checkbox], input[type=radio], input[type=range] { accent-color: var(--accent); }
input[type=range] { width: 100%; height: 4px; }
label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 500; color: var(--ink-2); }
label:has(> input[type=checkbox]), label:has(> input[type=radio]) { flex-direction: row; align-items: center; gap: 8px; font-weight: 400; color: var(--ink); }
fieldset { border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 14px; margin: 0; }
legend { font-size: 12px; color: var(--ink-3); padding: 0 6px; }

/* Tables */
table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: 13.5px; font-variant-numeric: tabular-nums; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
th { text-align: left; font-weight: 600; font-size: 12px; color: var(--ink-2); background: var(--bg); padding: 9px 12px; border-bottom: 1px solid var(--line); }
td { padding: 9px 12px; border-bottom: 1px solid var(--line); }
tr:last-child td { border-bottom: 0; }
tbody tr:hover td { background: #FBFBFD; }
td.num, th.num { text-align: right; }

/* Layout */
.stack { display: flex; flex-direction: column; gap: 12px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.between { justify-content: space-between; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 560px) { .grid-2, .grid-3 { grid-template-columns: 1fr; } }

/* Building blocks */
.card { border: 1px solid var(--line); border-radius: 16px; background: var(--surface); padding: 16px; box-shadow: 0 1px 2px rgba(22,20,29,.05); }
.card.soft { background: var(--bg); box-shadow: none; }
.stat { display: flex; flex-direction: column; gap: 2px; }
.stat .label { font-size: 12.5px; color: var(--ink-3); }
.stat .value { font-family: var(--display); font-size: 26px; font-weight: 700; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.stat .delta { font-size: 12.5px; font-weight: 600; } .stat .delta.up { color: var(--ok); } .stat .delta.down { color: var(--err); }
.badge { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: var(--sunken); color: var(--ink-2); }
.badge.ok { background: var(--ok-bg); color: var(--ok); } .badge.warn { background: var(--warn-bg); color: var(--warn); } .badge.err { background: var(--err-bg); color: var(--err); } .badge.accent { background: var(--accent-bg); color: var(--accent); }
.callout { border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 10px; padding: 10px 14px; background: var(--accent-bg); }
.callout.ok { border-left-color: var(--ok); background: var(--ok-bg); } .callout.warn { border-left-color: #D89A2B; background: var(--warn-bg); } .callout.err { border-left-color: var(--err); background: var(--err-bg); }
.tabs { display: inline-flex; padding: 3px; gap: 2px; background: var(--sunken); border-radius: 10px; }
.tabs button { height: 30px; border: 0; background: transparent; color: var(--ink-3); border-radius: 8px; }
.tabs button:hover { background: transparent; color: var(--ink); }
.tabs button[aria-selected=true], .tabs button.on { background: var(--surface); color: var(--ink); box-shadow: 0 1px 2px rgba(22,20,29,.1); }
.progress { height: 8px; border-radius: 999px; background: var(--sunken); overflow: hidden; }
.progress > i { display: block; height: 100%; width: var(--v, 0%); background: var(--accent); border-radius: inherit; transition: width .3s var(--ease); }
.list { display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
.list > * { padding: 10px 14px; border-bottom: 1px solid var(--line); }
.list > :last-child { border-bottom: 0; }
`;
