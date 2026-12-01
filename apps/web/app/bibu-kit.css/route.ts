import { BIBU_KIT_CSS } from "@/lib/bibuKit";

// The Bibu UI kit as a stylesheet, for render_html views in the iPhone app's WebView.
export function GET() {
  return new Response(BIBU_KIT_CSS, { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=600" } });
}
