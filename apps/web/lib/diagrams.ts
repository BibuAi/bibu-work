// Flowcharts, sequence and state diagrams from ```mermaid blocks, themed in the BibuWork style.
// Mermaid is large, so it is only loaded once an answer actually contains a diagram.
type Mermaid = (typeof import("mermaid"))["default"];

let loading: Promise<Mermaid> | null = null;
let seq = 0;

function load(): Promise<Mermaid> {
  loading ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      fontFamily: '"Instrument Sans", "Segoe UI", system-ui, sans-serif',
      themeVariables: {
        fontSize: "14px",
        primaryColor: "#F4F4F7",
        primaryBorderColor: "#DADAE2",
        primaryTextColor: "#16141D",
        secondaryColor: "#EEF3FF",
        secondaryBorderColor: "#93B4F8",
        tertiaryColor: "#FFFFFF",
        tertiaryBorderColor: "#E9E9EE",
        lineColor: "#7D7B8A",
        textColor: "#16141D",
        mainBkg: "#F4F4F7",
        nodeBorder: "#DADAE2",
        clusterBkg: "#FAFAFC",
        clusterBorder: "#E9E9EE",
        edgeLabelBackground: "#FFFFFF",
        actorBkg: "#F4F4F7",
        actorBorder: "#DADAE2",
        signalColor: "#4A4857",
        noteBkgColor: "#FFF8E6",
        noteBorderColor: "#F2D48A",
      },
      flowchart: { curve: "basis", padding: 14, htmlLabels: true },
    });
    return mermaid;
  });
  return loading;
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** Draws every not yet drawn diagram placeholder inside `root`. */
export async function renderDiagrams(root: HTMLElement | null) {
  const nodes = root ? [...root.querySelectorAll<HTMLElement>(".diagram:not([data-done])")] : [];
  if (!nodes.length) return;
  const mermaid = await load();
  for (const node of nodes) {
    node.dataset.done = "1";
    const src = node.dataset.src ?? "";
    try {
      const { svg } = await mermaid.render(`bibu-diagram-${++seq}`, src);
      node.innerHTML = svg;
      node.classList.add("ready");
    } catch (err) {
      node.innerHTML = `<div class="diagram-err">Diagramm konnte nicht gezeichnet werden: ${esc(err instanceof Error ? err.message.split("\n")[0] ?? "" : String(err))}</div><pre>${esc(src)}</pre>`;
    }
  }
}
