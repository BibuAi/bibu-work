import * as Clipboard from 'expo-clipboard';
import type { File } from 'expo-file-system';
import { GlassView } from 'expo-glass-effect';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { showActions } from '@/components/list';
import { Markdown } from '@/components/markdown';
import { getServer } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { C, MONO } from '@/lib/theme';
import { askAbout, localFile, viewerItem, viewerName } from '@/lib/viewer';

// Files and views in full screen, like an artifact in Claude: the content fills the screen, a round
// close button top left, and a glass bar top right to ask about it, share it or do more.

type Kind = 'image' | 'web' | 'markdown' | 'text' | 'html' | 'other';

const TEXT = ['txt', 'json', 'csv', 'log', 'py', 'js', 'ts', 'tsx', 'jsx', 'sh', 'yaml', 'yml', 'xml', 'css', 'toml', 'ini', 'sql', 'eml', 'env', 'conf'];
const WEB = ['pdf', 'html', 'htm', 'svg', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'pages', 'numbers', 'key', 'rtf'];

function kindOf(name: string, isHtmlView: boolean): Kind {
  if (isHtmlView) return 'html';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'bmp'].includes(ext)) return 'image';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (TEXT.includes(ext)) return 'text';
  if (WEB.includes(ext)) return 'web';
  return 'other';
}

function BarButton({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityLabel={label} hitSlop={6} onPress={onPress} style={({ pressed }) => [s.barBtn, pressed && { opacity: 0.6 }]}>
      <SymbolView name={icon} size={21} tintColor={C.label} />
    </Pressable>
  );
}

export default function Viewer() {
  const item = viewerItem();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = item ? viewerName(item) : '';
  const kind = item ? kindOf(name, item.kind === 'html') : 'other';

  useEffect(() => {
    if (!item) return;
    let alive = true;
    localFile(item)
      .then(async (f) => {
        if (!alive) return;
        setFile(f);
        if (kind === 'text' || kind === 'markdown') {
          const t = await f.text();
          if (alive) setText(t.length > 400_000 ? `${t.slice(0, 400_000)}\n…` : t);
        }
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [item, kind]);

  if (!item) return null;
  const top = insets.top + 68;

  const share = async () => {
    haptic.tap();
    if (file && (await Sharing.isAvailableAsync())) await Sharing.shareAsync(file.uri, { dialogTitle: name });
  };
  const ask = () => {
    haptic.tap();
    router.back();
    setTimeout(() => askAbout(item.kind === 'html' ? `Ansicht „${name}“` : `Datei „${name}“`), 350);
  };
  const more = () =>
    showActions(name, [
      ...(file ? [{ label: 'In Quick Look öffnen', run: () => void file.preview() }] : []),
      ...(text !== null ? [{ label: 'Text kopieren', run: () => void Clipboard.setStringAsync(text).then(() => haptic.success()) }] : []),
      ...(item.kind === 'html' ? [{ label: 'HTML kopieren', run: () => void Clipboard.setStringAsync(item.html).then(() => haptic.success()) }] : []),
      ...(file ? [{ label: 'Teilen', run: () => void share() }] : []),
    ]);

  let body: React.ReactNode = null;
  if (error) {
    body = (
      <View style={s.center}>
        <SymbolView name="exclamationmark.triangle" size={34} tintColor={C.tertiary} />
        <Text style={s.title}>Lässt sich nicht öffnen</Text>
        <Text style={s.sub}>{error}</Text>
      </View>
    );
  } else if (item.kind === 'html') {
    // render_html views get the Bibu UI kit, like the iframe on the web.
    const head = `<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="${getServer()}/bibu-kit.css">`;
    const html = /<head[^>]*>/i.test(item.html) ? item.html.replace(/<head[^>]*>/i, (h) => h + head) : head + item.html;
    body = <WebView originWhitelist={['*']} source={{ html }} style={s.web} contentInset={{ top: top - insets.top }} javaScriptEnabled />;
  } else if (!file) {
    body = (
      <View style={s.center}>
        <ActivityIndicator />
      </View>
    );
  } else if (kind === 'image') {
    body = (
      <ScrollView
        maximumZoomScale={5}
        minimumZoomScale={1}
        centerContent
        bouncesZoom
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ width, height }}>
        <Image source={{ uri: file.uri }} style={{ width, height }} contentFit="contain" transition={180} />
      </ScrollView>
    );
  } else if (kind === 'web') {
    body = <WebView originWhitelist={['*']} source={{ uri: file.uri }} allowFileAccess allowingReadAccessToURL={file.uri} style={s.web} contentInset={{ top: top - insets.top }} />;
  } else if (kind === 'markdown' && text !== null) {
    body = (
      <ScrollView contentContainerStyle={[s.doc, { paddingTop: top, paddingBottom: insets.bottom + 30 }]}>
        <Markdown text={text} />
      </ScrollView>
    );
  } else if (kind === 'text' && text !== null) {
    body = (
      <ScrollView contentContainerStyle={[s.doc, { paddingTop: top, paddingBottom: insets.bottom + 30 }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Text selectable style={s.code}>
            {text}
          </Text>
        </ScrollView>
      </ScrollView>
    );
  } else if (kind === 'other') {
    body = (
      <View style={s.center}>
        <SymbolView name="doc" size={40} tintColor={C.tertiary} />
        <Text style={s.title}>{name}</Text>
        <Text style={s.sub}>Für diese Datei gibt es hier keine Vorschau.</Text>
        <Pressable onPress={() => void file.preview()} style={({ pressed }) => [s.open, pressed && { opacity: 0.7 }]}>
          <Text style={s.openText}>In Quick Look öffnen</Text>
        </Pressable>
      </View>
    );
  } else {
    body = (
      <View style={s.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={s.root}>
      <Animated.View entering={FadeIn.duration(220)} style={StyleSheet.absoluteFill}>
        {body}
      </Animated.View>
      <View style={[s.bar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable accessibilityLabel="Schließen" onPress={() => router.back()}>
          <GlassView isInteractive style={s.close}>
            <SymbolView name="xmark" size={20} tintColor={C.label} weight="semibold" />
          </GlassView>
        </Pressable>
        <Text style={s.name} numberOfLines={1}>
          {name}
        </Text>
        <GlassView isInteractive style={s.pill}>
          <BarButton icon="bubble.left" label="Dazu fragen" onPress={ask} />
          <BarButton icon="square.and.arrow.up" label="Teilen" onPress={() => void share()} />
          <BarButton icon="ellipsis" label="Mehr" onPress={more} />
        </GlassView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.background },
  bar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  close: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '600', color: C.secondary },
  pill: { height: 50, borderRadius: 25, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  barBtn: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  web: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 32 },
  title: { fontSize: 20, fontWeight: '700', color: C.label, textAlign: 'center' },
  sub: { fontSize: 15, color: C.secondary, textAlign: 'center' },
  open: { marginTop: 8, height: 46, paddingHorizontal: 20, borderRadius: 23, backgroundColor: C.fillStrong, justifyContent: 'center' },
  openText: { fontSize: 16, fontWeight: '600', color: C.label },
  doc: { paddingHorizontal: 20 },
  code: { fontFamily: MONO, fontSize: 13, lineHeight: 19, color: C.label },
});
