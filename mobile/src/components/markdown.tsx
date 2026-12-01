import { SymbolView, type SFSymbol } from 'expo-symbols';
import * as WebBrowser from 'expo-web-browser';
import { memo, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { RichBlock } from '@/components/rich-block';
import { latexToUnicode } from '@/lib/latex';
import { C, MONO } from '@/lib/theme';

// Markdown renderer for agent answers: headings, lists, quotes, boxes, code blocks, tables,
// inline bold/italic/code/links and formulas. Formulas on their own line, charts and diagrams are
// drawn by the web renderer (RichBlock), so they match the web exactly.

export type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; level: number; text: string }
  | { t: 'code'; lang: string; text: string }
  | { t: 'list'; ordered: boolean; items: string[] }
  | { t: 'quote'; text: string }
  | { t: 'table'; rows: string[][] }
  | { t: 'hr' }
  // Drawn by the web renderer in a WebView: formulas on their own line, charts, diagrams.
  | { t: 'rich'; text: string }
  | { t: 'callout'; kind: CalloutKind; title: string; text: string };

type CalloutKind = 'info' | 'tip' | 'important' | 'warn' | 'ok' | 'danger';

// Quotes that start with a marker become boxes, like on the web: "> [!TIPP] Optionaler Titel".
const CALLOUTS: Record<string, [CalloutKind, string]> = {
  NOTE: ['info', 'Hinweis'], HINWEIS: ['info', 'Hinweis'], INFO: ['info', 'Hinweis'],
  TIP: ['tip', 'Tipp'], TIPP: ['tip', 'Tipp'],
  IMPORTANT: ['important', 'Wichtig'], WICHTIG: ['important', 'Wichtig'],
  WARNING: ['warn', 'Achtung'], WARNUNG: ['warn', 'Achtung'], ACHTUNG: ['warn', 'Achtung'],
  SUCCESS: ['ok', 'Erledigt'], ERFOLG: ['ok', 'Erledigt'], OK: ['ok', 'Erledigt'], FERTIG: ['ok', 'Erledigt'],
  CAUTION: ['danger', 'Vorsicht'], GEFAHR: ['danger', 'Vorsicht'], VORSICHT: ['danger', 'Vorsicht'],
};

const CALLOUT_STYLE: Record<CalloutKind, { color: string; icon: SFSymbol }> = {
  info: { color: '#0A84FF', icon: 'info.circle' },
  tip: { color: '#30D158', icon: 'lightbulb' },
  important: { color: '#BF5AF2', icon: 'exclamationmark.triangle' },
  warn: { color: '#FF9F0A', icon: 'exclamationmark.circle' },
  ok: { color: '#30D158', icon: 'checkmark.circle' },
  danger: { color: '#FF453A', icon: 'xmark.octagon' },
};

const MATH_OPEN = /^\s*(\\\[|\$\$)/;

export function parse(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const fence = /^\s*```(\w*)/.exec(line);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i] ?? '')) buf.push(lines[i++] ?? '');
      i++;
      const lang = fence[1] ?? '';
      if (lang === 'chart' || lang === 'mermaid') out.push({ t: 'rich', text: `\`\`\`${lang}\n${buf.join('\n')}\n\`\`\`` });
      else out.push({ t: 'code', lang, text: buf.join('\n') });
      continue;
    }
    const mathOpen = MATH_OPEN.exec(line);
    if (mathOpen) {
      // A formula on its own line(s), up to the closing \] or $$.
      const close = mathOpen[1] === '$$' ? '$$' : '\\]';
      const buf: string[] = [];
      let rest = line.slice(line.indexOf(mathOpen[1]!) + mathOpen[1]!.length);
      for (;;) {
        const end = rest.indexOf(close);
        if (end >= 0) {
          buf.push(rest.slice(0, end));
          i++;
          break;
        }
        buf.push(rest);
        i++;
        if (i >= lines.length) break;
        rest = lines[i] ?? '';
      }
      out.push({ t: 'rich', text: `$$\n${buf.join('\n').trim()}\n$$` });
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ t: 'h', level: h[1]!.length, text: h[2] ?? '' });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i] ?? '')) {
        const l = (lines[i++] ?? '').trim();
        if (/^\|[\s:|-]+\|$/.test(l)) continue;
        rows.push(
          l
            .slice(1, -1)
            .split('|')
            .map((c) => c.trim()),
        );
      }
      out.push({ t: 'table', rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] ?? '')) buf.push((lines[i++] ?? '').replace(/^\s*>\s?/, ''));
      const marker = /^\[!([A-Za-zÄÖÜäöü]+)\][ \t]*(.*)$/.exec(buf[0] ?? '');
      const def = marker ? CALLOUTS[marker[1]!.toUpperCase()] : undefined;
      if (marker && def) out.push({ t: 'callout', kind: def[0], title: marker[2]?.trim() || def[1], text: buf.slice(1).join('\n') });
      else out.push({ t: 'quote', text: buf.join('\n') });
      continue;
    }
    const li = /^\s*([-*+]|\d+[.)])\s+/.exec(line);
    if (li) {
      const ordered = /\d/.test(li[1] ?? '');
      const items: string[] = [];
      while (i < lines.length) {
        const l = lines[i] ?? '';
        const m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(l);
        if (m) {
          items.push(m[2] ?? '');
          i++;
        } else if (l.trim() && /^\s{2,}/.test(l) && items.length) {
          items[items.length - 1] += `\n${l.trim()}`;
          i++;
        } else break;
      }
      out.push({ t: 'list', ordered, items });
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length) {
      const l = lines[i] ?? '';
      if (!l.trim() || /^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s+|\s*\|)/.test(l) || MATH_OPEN.test(l)) break;
      buf.push(l);
      i++;
    }
    out.push({ t: 'p', text: buf.join('\n') });
  }
  return out;
}

// Inline formulas (\( \), \[ \] inside a sentence, $…$) come first, so their _ and * are not read
// as italics. A "$" followed by a space ("5 $ oder 10 $") stays text.
const INLINE = /(\\\(.+?\\\)|\\\[.+?\\\]|\$[^$\s](?:[^$\n]*?[^$\s\\])?\$|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/;

function inline(text: string, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m || m.index === undefined) {
      out.push(rest);
      break;
    }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const tok = m[0];
    const k = `${key}-${n++}`;
    if (tok.startsWith('\\(') || tok.startsWith('\\[') || tok.startsWith('$'))
      out.push(
        <Text key={k} style={s.math}>
          {latexToUnicode(tok.startsWith('$') ? tok.slice(1, -1) : tok.slice(2, -2))}
        </Text>,
      );
    else if (tok.startsWith('**') || tok.startsWith('__'))
      out.push(
        <Text key={k} style={s.bold}>
          {inline(tok.slice(2, -2), k)}
        </Text>,
      );
    else if (tok.startsWith('`'))
      out.push(
        <Text key={k} style={s.code}>
          {tok.slice(1, -1)}
        </Text>,
      );
    else if (tok.startsWith('[')) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      const url = lm?.[2] ?? '';
      out.push(
        <Text
          key={k}
          style={s.link}
          onPress={() => (/^https?:/.test(url) ? WebBrowser.openBrowserAsync(url) : undefined)}>
          {lm?.[1]}
        </Text>,
      );
    } else
      out.push(
        <Text key={k} style={s.italic}>
          {inline(tok.slice(1, -1), k)}
        </Text>,
      );
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

const HEADING: Record<number, TextStyle> = {
  1: { fontSize: 24, fontWeight: '700' },
  2: { fontSize: 20, fontWeight: '700' },
  3: { fontSize: 17, fontWeight: '600' },
};

/** A box from "> [!TIPP]" and friends. */
export function Callout({ block, muted }: { block: Extract<Block, { t: 'callout' }>; muted?: boolean }) {
  const st = CALLOUT_STYLE[block.kind];
  return (
    <View style={[s.callout, { backgroundColor: `${st.color}1F`, borderColor: `${st.color}40` }]}>
      <View style={s.calloutHead}>
        <SymbolView name={st.icon} size={16} tintColor={st.color} weight="semibold" />
        <Text style={[s.calloutTitle, { color: st.color }]}>{block.title}</Text>
      </View>
      {!!block.text.trim() && (
        <View style={s.calloutBody}>
          <Markdown text={block.text} muted={muted} />
        </View>
      )}
    </View>
  );
}

/** Inline formula tokens recognised by both renderers. */
export const INLINE_MATH = /\\\(.+?\\\)|\\\[.+?\\\]|\$[^$\s](?:[^$\n]*?[^$\s\\])?\$/;

export function mathText(tok: string): string {
  return latexToUnicode(tok.startsWith('$') ? tok.slice(1, -1) : tok.slice(2, -2));
}

export const Markdown = memo(function Markdown({ text, muted }: { text: string; muted?: boolean }) {
  const blocks = parse(text);
  const color = muted ? C.secondary : C.label;
  return (
    <View style={s.root}>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'p':
            return (
              <Text key={i} selectable style={[s.p, { color }]}>
                {inline(b.text)}
              </Text>
            );
          case 'h':
            return (
              <Text key={i} selectable style={[s.p, { color }, HEADING[b.level] ?? HEADING[3]]}>
                {inline(b.text)}
              </Text>
            );
          case 'code':
            return (
              <ScrollView key={i} horizontal style={s.codeBlock} showsHorizontalScrollIndicator={false}>
                <Text selectable style={s.codeText}>
                  {b.text}
                </Text>
              </ScrollView>
            );
          case 'list':
            return (
              <View key={i} style={{ gap: 4 }}>
                {b.items.map((it, j) => (
                  <View key={j} style={s.li}>
                    <Text style={[s.p, s.bullet, { color: C.secondary }]}>{b.ordered ? `${j + 1}.` : '•'}</Text>
                    <Text selectable style={[s.p, { color, flex: 1 }]}>
                      {inline(it)}
                    </Text>
                  </View>
                ))}
              </View>
            );
          case 'quote':
            return (
              <View key={i} style={s.quote}>
                <Text selectable style={[s.p, { color: C.secondary }]}>
                  {inline(b.text)}
                </Text>
              </View>
            );
          case 'table':
            return (
              <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false}>
                <View style={s.table}>
                  {b.rows.map((r, j) => (
                    <View key={j} style={[s.tr, j === 0 && s.th]}>
                      {r.map((c, k) => (
                        <Text key={k} selectable style={[s.td, { color }, j === 0 && s.bold]}>
                          {inline(c)}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          case 'hr':
            return <View key={i} style={s.hr} />;
          case 'rich':
            return <RichBlock key={i} markdown={b.text} />;
          case 'callout':
            return <Callout key={i} block={b} muted={muted} />;
        }
      })}
    </View>
  );
});

const s = StyleSheet.create({
  root: { gap: 10 },
  p: { fontSize: 16, lineHeight: 23 },
  bold: { fontWeight: '600' },
  italic: { fontStyle: 'italic' },
  link: { color: C.accent, textDecorationLine: 'underline' },
  code: { fontFamily: MONO, fontSize: 14, backgroundColor: C.fill },
  codeBlock: { backgroundColor: C.fill, borderRadius: 12, padding: 12 },
  codeText: { fontFamily: MONO, fontSize: 13, lineHeight: 19, color: C.label },
  li: { flexDirection: 'row', gap: 8 },
  bullet: { minWidth: 16 },
  quote: { borderLeftWidth: 3, borderLeftColor: C.separator, paddingLeft: 12 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  th: { backgroundColor: C.fill },
  td: { minWidth: 90, maxWidth: 220, padding: 8, fontSize: 14, lineHeight: 19 },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator },
  math: { fontFamily: 'Times New Roman', fontSize: 17 },
  callout: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 12, gap: 6 },
  calloutHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  calloutTitle: { fontSize: 15, fontWeight: '600' },
  calloutBody: { paddingLeft: 23 },
});
