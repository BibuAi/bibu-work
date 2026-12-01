"use client";

import { useEffect, useRef } from "react";

// Three BibuWork coins floating in front of a white wall, rendered with three.js (loaded only here).
// Every texture is drawn at runtime: a height map with the raised rim, the rim lettering and Bibu,
// turned into a normal map, plus roughness and metalness maps (Bibu is a dark enamel inlay, the
// field is brushed metal). Drag a coin to spin it, it keeps its momentum; a tap flips it.

const S = 1024;
const ROT = Math.PI / 2;

type Ctx = CanvasRenderingContext2D;

function canvas(w = S, h = S): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}

// Seeded noise so every coin looks the same on every load.
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Lettering around the rim, centred at the top. */
function ringText(g: Ctx, text: string, radius: number, size: number) {
  g.save();
  g.translate(S / 2, S / 2);
  g.font = `700 ${size}px "Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width + size * 0.18);
  const total = widths.reduce((a, b) => a + b, 0);
  let angle = -Math.PI / 2 - total / radius / 2;
  chars.forEach((ch, i) => {
    const a = angle + widths[i]! / radius / 2;
    g.save();
    g.rotate(a);
    g.translate(radius, 0);
    g.rotate(Math.PI / 2);
    g.fillText(ch, 0, 0);
    g.restore();
    angle += widths[i]! / radius;
  });
  g.restore();
}

// Bibu in the coin's 1024 space, same proportions as the logo (ball radius 300 of 1024, eyes 84).
const BALL = { x: S / 2, y: S / 2 + 6, r: 250 };
const EYES = [
  { x: 594, y: 414 },
  { x: 714, y: 402 },
].map((e) => ({ x: S / 2 + (e.x - 512) * (BALL.r / 300), y: BALL.y + (e.y - 512) * (BALL.r / 300) }));
const EYE = 84 * (BALL.r / 300);

function roundRect(g: Ctx, cx: number, cy: number, size: number, r: number, rot: number) {
  g.save();
  g.translate(cx, cy);
  g.rotate(rot);
  g.beginPath();
  g.roundRect(-size / 2, -size / 2, size, size, r);
  g.fill();
  g.restore();
}

/** Height map of one face: rim, beads, lettering, and on the front Bibu, on the back the wordmark. */
function heightMap(side: "front" | "back") {
  const [c, g] = canvas();
  const rand = rng(side === "front" ? 7 : 11);
  g.fillStyle = "#000";
  g.fillRect(0, 0, S, S);
  // Field, slightly domed.
  const field = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.44);
  field.addColorStop(0, "rgb(92,92,92)");
  field.addColorStop(1, "rgb(70,70,70)");
  g.fillStyle = field;
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.5, 0, Math.PI * 2);
  g.fill();
  // Raised outer rim with a soft inner bevel.
  g.lineWidth = 34;
  g.strokeStyle = "rgb(235,235,235)";
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.5 - 20, 0, Math.PI * 2);
  g.stroke();
  g.filter = "blur(6px)";
  g.lineWidth = 10;
  g.strokeStyle = "rgb(160,160,160)";
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.5 - 42, 0, Math.PI * 2);
  g.stroke();
  g.filter = "none";
  // Bead circle inside the lettering.
  g.fillStyle = "rgb(190,190,190)";
  const beads = 120;
  for (let i = 0; i < beads; i++) {
    const a = (i / beads) * Math.PI * 2;
    g.beginPath();
    g.arc(S / 2 + Math.cos(a) * 352, S / 2 + Math.sin(a) * 352, 4.2, 0, Math.PI * 2);
    g.fill();
  }
  // Lettering.
  g.fillStyle = "rgb(205,205,205)";
  if (side === "front") {
    ringText(g, "BIBUWORK", 405, 64);
  } else {
    ringText(g, "SELBST GEHOSTET · OPEN SOURCE", 405, 44);
  }
  // Fine grain on the field, the texture you feel on a real coin.
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 7;
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
    img.data[i + 1] = img.data[i]!;
    img.data[i + 2] = img.data[i]!;
  }
  g.putImageData(img, 0, 0);

  g.filter = "blur(2.5px)";
  if (side === "front") {
    // Bibu: a raised ball with sunken eyes.
    g.fillStyle = "rgb(200,200,200)";
    g.beginPath();
    g.arc(BALL.x, BALL.y, BALL.r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgb(120,120,120)";
    for (const e of EYES) roundRect(g, e.x, e.y, EYE, EYE * 0.26, (-8 * Math.PI) / 180);
  } else {
    // Back: concentric grooves and the wordmark.
    g.strokeStyle = "rgb(110,110,110)";
    g.lineWidth = 3;
    for (let r = 40; r < 330; r += 14) {
      g.beginPath();
      g.arc(S / 2, S / 2, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = "rgb(215,215,215)";
    g.font = `700 132px "Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("Bibu", S / 2, S / 2 - 58);
    g.font = `500 132px "Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif`;
    g.fillText("Work", S / 2, S / 2 + 70);
  }
  g.filter = "none";
  return c;
}

/** Normal map from a height map (Sobel), in tangent space. */
function normalMap(height: HTMLCanvasElement, strength: number) {
  const g = height.getContext("2d", { willReadFrequently: true })!;
  const { width: w, height: h } = height;
  const src = g.getImageData(0, 0, w, h).data;
  const [c, o] = canvas(w, h);
  const out = o.createImageData(w, h);
  const at = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4]! / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) * strength;
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  o.putImageData(out, 0, 0);
  return c;
}

/** Colour, roughness and metalness of a face. */
function surfaceMaps(side: "front" | "back") {
  const rand = rng(side === "front" ? 3 : 5);
  const [color, cg] = canvas();
  const [rough, rg] = canvas();
  const [metal, mg] = canvas();
  // Satin silver with a lilac tint; brushed streaks in the roughness.
  cg.fillStyle = "#D9D3EE";
  cg.fillRect(0, 0, S, S);
  rg.fillStyle = "rgb(105,105,105)";
  rg.fillRect(0, 0, S, S);
  rg.globalAlpha = 0.07;
  for (let i = 0; i < 2600; i++) {
    rg.strokeStyle = rand() > 0.5 ? "#fff" : "#000";
    rg.lineWidth = 1 + rand() * 1.5;
    const y = rand() * S;
    rg.beginPath();
    rg.moveTo(rand() * S, y);
    rg.lineTo(rand() * S, y + (rand() - 0.5) * 6);
    rg.stroke();
  }
  rg.globalAlpha = 1;
  // Polished rim, lettering and beads.
  rg.lineWidth = 60;
  rg.strokeStyle = "rgb(40,40,40)";
  rg.beginPath();
  rg.arc(S / 2, S / 2, S * 0.5 - 26, 0, Math.PI * 2);
  rg.stroke();
  mg.fillStyle = "#fff";
  mg.fillRect(0, 0, S, S);
  if (side === "front") {
    // Dark enamel inlay for Bibu, the eyes stay polished metal.
    cg.fillStyle = "#17131F";
    rg.fillStyle = "rgb(70,70,70)";
    mg.fillStyle = "#000";
    for (const g of [cg, rg, mg]) {
      g.beginPath();
      g.arc(BALL.x, BALL.y, BALL.r - 4, 0, Math.PI * 2);
      g.fill();
    }
    cg.fillStyle = "#F4F1FF";
    rg.fillStyle = "rgb(30,30,30)";
    mg.fillStyle = "#fff";
    for (const g of [cg, rg, mg]) for (const e of EYES) roundRect(g, e.x, e.y, EYE - 6, EYE * 0.24, (-8 * Math.PI) / 180);
  }
  return { color, rough, metal };
}

/** The reeded edge: fine vertical ridges. */
function edgeMaps() {
  const [h, g] = canvas(2048, 32);
  for (let x = 0; x < 2048; x++) {
    const v = Math.round((0.5 + 0.5 * Math.sin((x / 2048) * Math.PI * 2 * 180)) * 255);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, 32);
  }
  return normalMap(h, 2.2);
}

export function Coins({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    void (async () => {
      const THREE = await import("three");
      const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
      await document.fonts?.ready;
      if (disposed) return;

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.VSMShadowMap;
      renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      // Studio light from the front left; it casts soft shadows onto the wall behind the coins.
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(-3, 4, 6);
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.radius = 14;
      key.shadow.blurSamples = 20;
      key.shadow.bias = -0.0004;
      Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 30 });
      scene.add(key);
      // The white wall: invisible except for the shadows it catches (the panel's CSS is the wall).
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ color: 0x1b1530, opacity: 0.14 }));
      wall.position.z = -3.6;
      wall.receiveShadow = true;
      scene.add(wall);

      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
      camera.position.set(0, 0, 11);

      const tex = (c: HTMLCanvasElement, srgb = false) => {
        const t = new THREE.CanvasTexture(c);
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
      };
      const face = (side: "front" | "back") => {
        const m = surfaceMaps(side);
        const h = heightMap(side);
        return new THREE.MeshStandardMaterial({
          map: tex(m.color, true),
          roughnessMap: tex(m.rough),
          metalnessMap: tex(m.metal),
          normalMap: tex(normalMap(h, 3)),
          normalScale: new THREE.Vector2(1.1, 1.1),
          metalness: 1,
          roughness: 1,
          envMapIntensity: 1.25,
        });
      };
      const front = face("front");
      const back = face("back");
      // The cylinder caps map the texture turned by a quarter; turn it upright (both faces).
      for (const m of [front, back])
        for (const t of [m.map, m.roughnessMap, m.metalnessMap, m.normalMap]) {
          if (!t) continue;
          t.center.set(0.5, 0.5);
          t.rotation = ROT;
        }
      const edgeNormal = tex(edgeMaps());
      const edge = new THREE.MeshStandardMaterial({ color: 0xcfc8e6, metalness: 1, roughness: 0.32, normalMap: edgeNormal, normalScale: new THREE.Vector2(1, 1), envMapIntensity: 1.2 });
      const geometry = new THREE.CylinderGeometry(1, 1, 0.13, 160, 1);

      type Coin = {
        mesh: InstanceType<typeof THREE.Mesh>;
        home: InstanceType<typeof THREE.Vector3>;
        rx: number;
        ry: number;
        vx: number;
        vy: number;
        spin: number;
        phase: number;
      };
      const layout: Array<[number, number, number, number, number]> = [
        // x, y, z, scale, idle spin speed
        [0.15, 0.15, 0, 1.55, 0.18],
        [2.05, 2.35, -2.2, 0.72, -0.32],
        [2.0, -1.75, -1.2, 0.86, 0.26],
      ];
      const coins: Coin[] = layout.map(([x, y, z, s, spin], i) => {
        const mesh = new THREE.Mesh(geometry, [edge, front, back]);
        mesh.scale.setScalar(s);
        mesh.castShadow = true;
        scene.add(mesh);
        return { mesh, home: new THREE.Vector3(x, y, z), rx: 0.25 - i * 0.2, ry: -0.5 + i * 0.9, vx: 0, vy: 0, spin, phase: i * 1.7 };
      });

      const resize = () => {
        const w = el.clientWidth || 1;
        const h = el.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Keep the whole group in view on narrow panels.
        camera.position.z = w / h < 0.8 ? 11 / Math.max(0.55, (w / h) / 0.8) : 11;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      // Dragging: grab a coin and spin it; on release it keeps its momentum. A tap flips it.
      const raycaster = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      let drag: { coin: Coin; x: number; y: number; t: number; moved: number } | null = null;
      const pick = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hit = raycaster.intersectObjects(coins.map((c) => c.mesh))[0];
        return coins.find((c) => c.mesh === hit?.object) ?? null;
      };
      const down = (e: PointerEvent) => {
        const coin = pick(e);
        if (!coin) return;
        drag = { coin, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
        renderer.domElement.setPointerCapture(e.pointerId);
        renderer.domElement.style.cursor = "grabbing";
      };
      const move = (e: PointerEvent) => {
        if (!drag) {
          renderer.domElement.style.cursor = pick(e) ? "grab" : "default";
          return;
        }
        const now = performance.now();
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        const dt = Math.max(1, now - drag.t) / 1000;
        const k = 0.011;
        drag.coin.ry += dx * k;
        drag.coin.rx += dy * k;
        drag.coin.vy = (dx * k) / dt;
        drag.coin.vx = (dy * k) / dt;
        drag.moved += Math.abs(dx) + Math.abs(dy);
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.t = now;
      };
      const up = () => {
        if (!drag) return;
        if (drag.moved < 6) drag.coin.vy += 14 * (drag.coin.ry % (Math.PI * 2) > 0 ? 1 : -1);
        if (performance.now() - drag.t > 80 && drag.moved >= 6) {
          drag.coin.vx = 0;
          drag.coin.vy = 0;
        }
        drag = null;
        renderer.domElement.style.cursor = "grab";
      };
      renderer.domElement.addEventListener("pointerdown", down);
      renderer.domElement.addEventListener("pointermove", move);
      renderer.domElement.addEventListener("pointerup", up);
      renderer.domElement.addEventListener("pointercancel", up);

      // Light follows the pointer a little, so the metal glints while you move.
      const target = new THREE.Vector3(-3, 4, 6);
      const onWindowMove = (e: PointerEvent) => target.set(-3 + (e.clientX / window.innerWidth) * 4, 4 - (e.clientY / window.innerHeight) * 4, 6);
      window.addEventListener("pointermove", onWindowMove, { passive: true });

      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let raf = 0;
      let last = performance.now();
      let visible = true;
      const io = new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting);
      });
      io.observe(el);

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        if (!visible) return;
        const dt = Math.min(0.033, (now - last) / 1000);
        last = now;
        const t = now / 1000;
        key.position.lerp(target, 0.05);
        for (const c of coins) {
          if (drag?.coin !== c) {
            // Momentum with friction, then a gentle idle spin and a slow return to an upright tilt.
            c.ry += c.vy * dt;
            c.rx += c.vx * dt;
            const f = Math.exp(-dt * 1.6);
            c.vy *= f;
            c.vx *= f;
            if (!reduce) c.ry += c.spin * dt * (1 - Math.min(1, Math.abs(c.vy) / 2));
            // Take the shortest way back to the resting tilt, however often it was flipped over.
            c.rx = ((((c.rx + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
            c.rx += (Math.sin(t * 0.5 + c.phase) * 0.22 - c.rx) * (1 - Math.exp(-dt * 0.9)) * (1 - Math.min(1, Math.abs(c.vx) / 2));
          }
          c.mesh.rotation.set(Math.PI / 2 + c.rx, 0, 0);
          c.mesh.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), c.ry);
          const bob = reduce ? 0 : Math.sin(t * 0.9 + c.phase) * 0.12;
          c.mesh.position.set(c.home.x, c.home.y + bob, c.home.z);
        }
        renderer.render(scene, camera);
      };
      raf = requestAnimationFrame(frame);
      el.dataset.ready = "1";

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        window.removeEventListener("pointermove", onWindowMove);
        geometry.dispose();
        wall.geometry.dispose();
        wall.material.dispose();
        for (const m of [front, back, edge]) {
          for (const t of [m.map, m.roughnessMap, m.metalnessMap, m.normalMap]) t?.dispose();
          m.dispose();
        }
        pmrem.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <div ref={host} className={className} aria-label="BibuWork Münzen, zum Drehen ziehen" role="img" />;
}
