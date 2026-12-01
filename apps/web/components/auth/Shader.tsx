"use client";

import { useEffect, useRef } from "react";

// A living topographic map on deep ink, rendered with WebGL on a full panel canvas: thin contour
// lines of a slowly drifting noise field, a violet glow that follows the pointer, film grain
// against banding. Falls back to the CSS gradient behind the canvas when WebGL is missing, renders a
// single still frame for reduced motion and pauses when the tab is hidden.

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec2 res;
uniform float time;
uniform vec2 mouse;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = r * p * 2.03 + 1.7; a *= 0.5; }
  return v;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);
  float t = time * 0.05;

  // A slowly drifting height field, gently warped.
  vec2 w = vec2(fbm(p * 0.9 + vec2(t, -t * 0.6)), fbm(p * 0.9 + vec2(4.1 - t * 0.7, 2.3)));
  float h = fbm(p * 0.75 + 1.4 * w + vec2(0.0, t * 0.4));

  // Pointer light, softly following.
  vec2 m = (mouse - 0.5 * res) / min(res.x, res.y);
  float glowM = exp(-2.6 * length(p - m));
  // Fixed glow lower left, behind the claim.
  float glowA = exp(-1.6 * length(p - vec2(-0.45, -0.35)));

  // Contour lines of the field, one pixel thin, fading in and out by region.
  float lv = h * 26.0;
  float d = abs(fract(lv) - 0.5);
  float fw = fwidth(lv);
  float line = smoothstep(fw * 1.2, 0.0, 0.5 - d);
  float region = smoothstep(0.25, 0.75, fbm(p * 0.6 - vec2(t * 0.5, 0.0) + 7.0));
  // Every fourth line is a little brighter, like on a map.
  float major = mod(floor(lv + 0.5), 4.0) < 0.5 ? 1.0 : 0.45;

  vec3 ink = vec3(0.043, 0.035, 0.066);
  vec3 deep = vec3(0.16, 0.10, 0.33);
  vec3 violet = vec3(0.56, 0.44, 0.98);
  vec3 lilac = vec3(0.88, 0.84, 1.0);

  vec3 col = mix(ink, deep, clamp(glowA * 0.9 + h * 0.35 - 0.1, 0.0, 1.0));
  col += violet * glowM * 0.22;
  float li = line * major * (0.10 + 0.35 * region + 0.75 * glowM + 0.35 * glowA);
  col = mix(col, mix(violet, lilac, glowM), clamp(li, 0.0, 1.0));

  col *= 1.0 - 0.45 * smoothstep(0.4, 1.3, length(p));
  col += (hash(gl_FragCoord.xy + fract(time) * 100.0) - 0.5) * 0.024;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function Shader({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const gl = el?.getContext("webgl", { antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
    if (!el || !gl || !gl.getExtension("OES_standard_derivatives")) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "res");
    const uTime = gl.getUniformLocation(prog, "time");
    const uMouse = gl.getUniformLocation(prog, "mouse");

    // Render below device resolution: the image is soft anyway and this keeps laptops cool.
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.6;
    const resize = () => {
      const w = Math.max(1, Math.round(el.clientWidth * scale));
      const h = Math.max(1, Math.round(el.clientHeight * scale));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const mouse = { x: el.width * 0.3, y: el.height * 0.7, tx: el.width * 0.3, ty: el.height * 0.7 };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mouse.tx = (e.clientX - r.left) * scale;
      mouse.ty = (r.bottom - e.clientY) * scale;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now() - 40_000;
    let raf = 0;
    const draw = (now: number) => {
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
      gl.uniform2f(uRes, el.width, el.height);
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      el.dataset.ready = "1";
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduce) raf = requestAnimationFrame(draw);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVisible);
      // Free the GPU objects but keep the context: the canvas may be reused (React strict mode).
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
    };
  }, []);

  return <canvas ref={canvas} className={className} aria-hidden="true" />;
}
