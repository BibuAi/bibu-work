import * as WebBrowser from 'expo-web-browser';
import { createContext, memo, use, useRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, type ColorValue, type TextStyle } from 'react-native';

import { Callout, INLINE_MATH, mathText, parse, type Block } from '@/components/markdown';
import { RichBlock } from '@/components/rich-block';
import { C, MONO } from '@/lib/theme';

// Agent answers as real, range-selectable text. React Native's <Text selectable> only copies whole
// blocks on iOS, so the text goes into a read-only multiline TextInput with styled children:
// the native selection handles work, across paragraphs, and we learn what is selected.

/** Lets the chat show "Dazu fragen" while something is selected. */
export const SelectionContext = createContext<(text: string | null) => void>(() => {});

type Seg = { t: string; style?: TextStyle; url?: string };

// Formulas first, so their _ and * are not read as italics.
const MARKS = /\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_/;
const INLINE = new RegExp(`(${INLINE_MATH.source}|${MARKS.source})`);

function inlineSegs(text: string, base?: TextStyle): Seg[] {
  const out: Seg[] = [];
  let rest = text;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m || m.index === undefined) {
      out.push({ t: rest, style: base });
      break;
    }
    if (m.index > 0) out.push({ t: rest.slice(0, m.index), style: base });
    const tok = m[0];
    if (tok.startsWith('\\(') || tok.startsWith('\\[') || tok.startsWith('$')) out.push({ t: mathText(tok), style: { ...base, ...s.math } });
    else if (tok.startsWith('**') || tok.startsWith('__')) out.push(...inlineSegs(tok.slice(2, -2), { ...base, ...s.bold }));
    else if (tok.startsWith('`')) out.push({ t: tok.slice(1, -1), style: { ...base, ...s.code } });
    else if (tok.startsWith('[')) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      out.push({ t: lm?.[1] ?? tok, style: { ...base, ...s.link }, url: lm?.[2] });
    } else out.push(...inlineSegs(tok.slice(1, -1), { ...base, ...s.italic }));
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

const HEADING: Record<number, TextStyle> = {
  1: { fontSize: 23, lineHeight: 30, fontWeight: '700' },
  2: { fontSize: 20, lineHeight: 27, fontWeight: '700' },
  3: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
};

/** Flowing blocks (paragraphs, headings, lists, quotes) → one list of segments separated by blank lines. */
function flowSegs(blocks: Block[], muted: boolean): Seg[] {
  const out: Seg[] = [];
  const quoteStyle: TextStyle = { color: C.secondary, fontStyle: 'italic' };
  blocks.forEach((b, i) => {
    if (i > 0) out.push({ t: '\n\n', style: { fontSize: 8, lineHeight: 10 } });
    if (b.t === 'p') out.push(...inlineSegs(b.text));
    else if (b.t === 'h') out.push(...inlineSegs(b.text, HEADING[b.level] ?? HEADING[3]));
    else if (b.t === 'quote') out.push(...inlineSegs(b.text, quoteStyle));
    else if (b.t === 'list')
      b.items.forEach((it, j) => {
        if (j > 0) out.push({ t: '\n' });
        out.push({ t: b.ordered ? `${j + 1}.  ` : '•  ', style: { color: C.secondary } });
        out.push(...inlineSegs(it));
      });
  });
  if (muted) return out.map((x) => ({ ...x, style: { color: C.secondary, ...x.style } }));
  return out;
}

function SelectableFlow({ segs, style }: { segs: Seg[]; style: TextStyle }) {
  const report = use(SelectionContext);
  const plain = segs.map((x) => x.t).join('');
  const hadSelection = useRef(false);
  return (
    <TextInput
      editable={false}
      multiline
      scrollEnabled={false}
      dataDetectorTypes={['link']}
      style={[s.flow, style]}
      onSelectionChange={(e) => {
        const { start, end } = e.nativeEvent.selection;
        if (end > start) {
          hadSelection.current = true;
          report(plain.slice(start, end));
        } else if (hadSelection.current) {
          hadSelection.current = false;
          report(null);
        }
      }}>
      {segs.map((x, i) =>
        x.url ? (
          <Text key={i} style={x.style} onPress={() => /^https?:/.test(x.url!) && WebBrowser.openBrowserAsync(x.url!)}>
            {x.t}
          </Text>
        ) : (
          <Text key={i} style={x.style}>
            {x.t}
          </Text>
        ),
      )}
    </TextInput>
  );
}

function CodeBlock({ text }: { text: string }) {
  return (
    <ScrollView horizontal style={s.codeBlock} showsHorizontalScrollIndicator={false}>
      <SelectableFlow segs={[{ t: text }]} style={s.codeText} />
    </ScrollView>
  );
}

function Table({ rows, color }: { rows: string[][]; color: ColorValue }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={s.table}>
        {rows.map((r, j) => (
          <View key={j} style={[s.tr, j === 0 && s.th]}>
            {r.map((c, k) => (
              <Text key={k} selectable style={[s.td, { color }, j === 0 && s.bold]}>
                {c.replace(/\*\*/g, '')}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export const SelectableMarkdown = memo(function SelectableMarkdown({ text, muted = false }: { text: string; muted?: boolean }) {
  const blocks = parse(text);
  const color = (muted ? C.secondary : C.label);
  // Group consecutive flowing blocks so a selection can span them.
  const parts: ReactNode[] = [];
  let flow: Block[] = [];
  const flush = (key: string) => {
    if (!flow.length) return;
    parts.push(<SelectableFlow key={key} segs={flowSegs(flow, muted)} style={{ color }} />);
    flow = [];
  };
  blocks.forEach((b, i) => {
    if (b.t === 'code') {
      flush(`f${i}`);
      parts.push(<CodeBlock key={`c${i}`} text={b.text} />);
    } else if (b.t === 'table') {
      flush(`f${i}`);
      parts.push(<Table key={`t${i}`} rows={b.rows} color={color} />);
    } else if (b.t === 'hr') {
      flush(`f${i}`);
      parts.push(<View key={`h${i}`} style={s.hr} />);
    } else if (b.t === 'rich') {
      flush(`f${i}`);
      parts.push(<RichBlock key={`r${i}`} markdown={b.text} />);
    } else if (b.t === 'callout') {
      flush(`f${i}`);
      parts.push(<Callout key={`b${i}`} block={b} muted={muted} />);
    } else flow.push(b);
  });
  flush('end');
  return <View style={{ gap: 10 }}>{parts}</View>;
});

const s = StyleSheet.create({
  flow: { fontSize: 16, lineHeight: 23, padding: 0, margin: 0, paddingTop: 0, paddingBottom: 0 },
  bold: { fontWeight: '600' },
  italic: { fontStyle: 'italic' },
  link: { color: C.accent, textDecorationLine: 'underline' },
  code: { fontFamily: MONO, fontSize: 14, backgroundColor: C.fill },
  codeBlock: { backgroundColor: C.fill, borderRadius: 12, padding: 12 },
  codeText: { fontFamily: MONO, fontSize: 13, lineHeight: 19, color: C.label },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  th: { backgroundColor: C.fill },
  td: { minWidth: 90, maxWidth: 220, padding: 8, fontSize: 14, lineHeight: 19 },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator },
  math: { fontFamily: 'Times New Roman', fontSize: 17 },
});
