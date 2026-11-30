import MaskedViewImpl from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  useColorScheme,
  type ColorValue,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

// The package's class typings do not match React 19's JSX types; the component itself works.
export const MaskedView = MaskedViewImpl as unknown as ComponentType<{
  style?: StyleProp<ViewStyle>;
  maskElement: ReactElement;
  children: ReactNode;
}>;

// Same tool → glyph mapping as apps/web/components/thread/ToolGlyph.tsx, drawn with SF Symbols.
// While a step runs, the symbol animates natively (pulse/bounce/variable colour).

export type GlyphKind =
  | 'fire'
  | 'browser'
  | 'terminal'
  | 'read'
  | 'write'
  | 'folder'
  | 'share'
  | 'send'
  | 'alarm'
  | 'screen'
  | 'skill'
  | 'plug'
  | 'blocks'
  | 'layout'
  | 'export'
  | 'bookmark'
  | 'shield'
  | 'box'
  | 'think'
  | 'idea';

const BY_TOOL: Record<string, GlyphKind> = {
  web_fetch: 'fire',
  web_search: 'fire',
  browser: 'browser',
  shell: 'terminal',
  read_file: 'read',
  write_file: 'write',
  list_files: 'folder',
  share_file: 'share',
  send_email: 'send',
  schedule_wakeup: 'alarm',
  screen: 'screen',
  use_skill: 'skill',
  read_skill_file: 'skill',
  render_html: 'layout',
  export_docx: 'export',
  remember: 'bookmark',
  request_mode: 'shield',
};

export function glyphFor(toolName: string): GlyphKind {
  const k = BY_TOOL[toolName];
  if (k) return k;
  if (toolName.startsWith('mcp__')) return 'plug';
  if (toolName.startsWith('plugin__')) return 'blocks';
  return 'box';
}

const SYMBOL: Record<GlyphKind, { name: SFSymbol; live: 'pulse' | 'bounce' | 'variable' }> = {
  fire: { name: 'flame.fill', live: 'pulse' },
  browser: { name: 'safari', live: 'pulse' },
  terminal: { name: 'apple.terminal', live: 'variable' },
  read: { name: 'doc.text.magnifyingglass', live: 'pulse' },
  write: { name: 'square.and.pencil', live: 'bounce' },
  folder: { name: 'folder', live: 'pulse' },
  share: { name: 'square.and.arrow.up', live: 'bounce' },
  send: { name: 'paperplane', live: 'bounce' },
  alarm: { name: 'alarm', live: 'bounce' },
  screen: { name: 'display', live: 'pulse' },
  skill: { name: 'wand.and.stars', live: 'variable' },
  plug: { name: 'powerplug', live: 'pulse' },
  blocks: { name: 'square.stack.3d.up', live: 'variable' },
  layout: { name: 'rectangle.3.group', live: 'pulse' },
  export: { name: 'arrow.down.doc', live: 'bounce' },
  bookmark: { name: 'bookmark', live: 'bounce' },
  shield: { name: 'lock.shield', live: 'pulse' },
  box: { name: 'shippingbox', live: 'pulse' },
  think: { name: 'ellipsis', live: 'variable' },
  idea: { name: 'lightbulb', live: 'pulse' },
};

export function Glyph({
  kind,
  active,
  size = 15,
  color,
}: {
  kind: GlyphKind;
  active?: boolean;
  size?: number;
  color: ColorValue;
}) {
  const s = SYMBOL[kind];
  const spec = !active
    ? undefined
    : s.live === 'variable'
      ? { repeating: true, variableAnimationSpec: { iterative: true, reversing: true } }
      : { repeating: true, effect: { type: s.live, wholeSymbol: true } };
  return <SymbolView name={s.name} size={size} tintColor={color} animationSpec={spec} />;
}

export function ToolGlyph({ toolName, active, color }: { toolName: string; active?: boolean; color: ColorValue }) {
  return <Glyph kind={glyphFor(toolName)} active={active} color={color} />;
}

/** Text with the moving highlight from the web app's live work label (`shimmer 2.4s linear infinite`). */
export function ShimmerText({ text, style }: { text: string; style: StyleProp<TextStyle> }) {
  const dark = useColorScheme() === 'dark';
  const [w, setW] = useState(0);
  const x = useSharedValue(0);
  useEffect(() => {
    x.value = withRepeat(withTiming(1, { duration: 2400, easing: Easing.linear }), -1, false);
  }, [x]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: -2 * w + x.value * 2 * w }] }));
  const base = dark ? '#8D8D93' : '#8A8A8E';
  const hi = dark ? '#FFFFFF' : '#000000';
  return (
    <MaskedView
      style={{ flexShrink: 1 }}
      maskElement={
        <Text style={style} numberOfLines={1}>
          {text}
        </Text>
      }>
      <Text style={[style, { opacity: 0 }]} numberOfLines={1} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {text}
      </Text>
      <Animated.View style={[StyleSheet.absoluteFill, { width: w * 3 }, anim]}>
        <LinearGradient
          colors={[base, base, hi, base, base]}
          locations={[0, 0.35, 0.5, 0.65, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ flex: 1 }}
        />
      </Animated.View>
    </MaskedView>
  );
}
