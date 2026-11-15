import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";

function runs(text: string): TextRun[] {
  const out: TextRun[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(new TextRun(text.slice(last, idx)));
    const tok = m[0];
    if (tok.startsWith("**")) out.push(new TextRun({ text: tok.slice(2, -2), bold: true }));
    else if (tok.startsWith("`")) out.push(new TextRun({ text: tok.slice(1, -1), font: "Consolas" }));
    else out.push(new TextRun({ text: tok.slice(1, -1), italics: true }));
    last = idx + tok.length;
  }
  if (last < text.length) out.push(new TextRun(text.slice(last)));
  return out;
}

const headingLevels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];

function tableFrom(lines: string[]): Table {
  const rows = lines
    .filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l))
    .map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()));
  const cols = Math.max(...rows.map((r) => r.length));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(
      (r, ri) =>
        new TableRow({
          children: Array.from({ length: cols }, (_, ci) =>
            new TableCell({ children: [new Paragraph({ children: ri === 0 ? [new TextRun({ text: r[ci] ?? "", bold: true })] : runs(r[ci] ?? "") })] }),
          ),
        }),
    ),
  });
}

export async function markdownToDocx(title: string | undefined, markdown: string): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [];
  if (title) children.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }));
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (/^\s*\|/.test(line)) {
      const block: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i] ?? "")) block.push(lines[i++] ?? "");
      children.push(tableFrom(block));
      children.push(new Paragraph(""));
      continue;
    }
    if (line.startsWith("```")) {
      i++;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) {
        children.push(new Paragraph({ children: [new TextRun({ text: lines[i] ?? "", font: "Consolas", size: 20 })] }));
        i++;
      }
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      children.push(new Paragraph({ heading: headingLevels[(h[1]?.length ?? 1) - 1], children: runs(h[2] ?? "") }));
    } else if (/^\s*[-*]\s+/.test(line)) {
      children.push(new Paragraph({ bullet: { level: /^\s{2,}/.test(line) ? 1 : 0 }, children: runs(line.replace(/^\s*[-*]\s+/, "")) }));
    } else if (/^\s*\d+[.)]\s+/.test(line)) {
      children.push(new Paragraph({ children: runs(line.trim()) }));
    } else if (line.trim() === "") {
      children.push(new Paragraph(""));
    } else {
      children.push(new Paragraph({ children: runs(line) }));
    }
    i++;
  }
  const doc = new Document({
    creator: "BibuWork",
    title: title ?? "Dokument",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}
