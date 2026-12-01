import { StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { getServer } from '@/lib/api';
import { takePreviewHtml } from '@/lib/files';
import { C } from '@/lib/theme';

const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';

export default function Preview() {
  const p = takePreviewHtml();
  if (!p) return null;
  // Views from render_html get the Bibu UI kit, like the iframe on the web.
  const head = `${VIEWPORT}<link rel="stylesheet" href="${getServer()}/bibu-kit.css">`;
  const html = /<head[^>]*>/i.test(p.html) ? p.html.replace(/<head[^>]*>/i, (h) => h + head) : head + p.html;
  return (
    <View style={s.root}>
      <Text style={s.title} numberOfLines={1}>
        {p.title || 'Ansicht'}
      </Text>
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        style={s.web}
        javaScriptEnabled
        // Generated views run sandboxed in the WebView, like the iframe in the web app.
        allowsLinkPreview
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.background, paddingTop: 22 },
  title: { fontSize: 17, fontWeight: '600', color: C.label, textAlign: 'center', paddingHorizontal: 20, paddingBottom: 10 },
  web: { flex: 1, backgroundColor: 'transparent' },
});
