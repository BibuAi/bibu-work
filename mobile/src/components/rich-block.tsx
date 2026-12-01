import * as WebBrowser from 'expo-web-browser';
import { memo, useState } from 'react';
import { ActivityIndicator, StyleSheet, useColorScheme, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { getServer } from '@/lib/api';
import { C } from '@/lib/theme';

/**
 * Formulas on their own line, ```chart and ```mermaid blocks: drawn by the web app's /embed page in
 * a WebView, with exactly the renderer and design of the web. The page reports its height back.
 */
export const RichBlock = memo(function RichBlock({ markdown }: { markdown: string }) {
  const dark = useColorScheme() === 'dark';
  const [height, setHeight] = useState<number | null>(null);
  const server = getServer();
  const url = `${server}/embed${dark ? '?dark=1' : ''}`;
  return (
    <View style={[s.box, { height: height ?? 72 }]}>
      {height === null && <ActivityIndicator style={StyleSheet.absoluteFill} color={C.secondary} />}
      <WebView
        source={{ uri: url }}
        originWhitelist={['*']}
        injectedJavaScriptBeforeContentLoaded={`window.__BIBU_MD=${JSON.stringify(markdown)};true;`}
        onMessage={(e) => {
          try {
            const h = (JSON.parse(e.nativeEvent.data) as { h?: number }).h;
            if (typeof h === 'number' && h > 0) setHeight(Math.min(h, 2400));
          } catch {
            // ignore foreign messages
          }
        }}
        onShouldStartLoadWithRequest={(r) => {
          if (r.url.startsWith(`${server}/embed`) || r.url === 'about:blank') return true;
          if (/^https?:/.test(r.url)) void WebBrowser.openBrowserAsync(r.url);
          return false;
        }}
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        style={[s.web, { opacity: height === null ? 0 : 1 }]}
        containerStyle={s.web}
      />
    </View>
  );
});

const s = StyleSheet.create({
  box: { width: '100%', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: 'transparent' },
});
