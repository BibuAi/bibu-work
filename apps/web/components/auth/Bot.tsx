"use client";

import { useEffect, useId, useRef } from "react";
import { botAccessory, botShape, type AccessoryPiece } from "@bibu/shared";
import { eyeShape } from "@/lib/bibu";

// Bibu, the BibuWork character: a flat, single colour ball (like the logo) whose two
// rounded square eyes sit on its surface. The head turns (yaw/pitch), so the eyes slide over the
// sphere and foreshorten towards the edge. Every motion runs on springs in one requestAnimationFrame
// loop that writes straight to the SVG, so React does not re-render per frame.
// The resting pose matches the flat logo (scripts/make-logo.mjs).

export type BotMood =
  | "idle" | "email" | "password" | "peek" | "busy" | "error" | "success"
  // What Bibu does while an answer is being worked on:
  | "search" | "read" | "write" | "shell" | "browse" | "wait" | "talk";

type Point = { x: number; y: number };

// Head pose of the logo: looking up and to the right.
const REST = { yaw: 0.49, pitch: 0.41 };
// Eye layout in the face's own frame (units of the ball radius): half the distance between the
// eyes, a slight roll of the pair (right eye a bit higher), eye size and corner radius.
const EYE_GAP = 0.227;
const PAIR_ROLL = 0.3;
const EYE = 0.28;
const TILT = (-8 * Math.PI) / 180;
const LIMIT = { yaw: 0.78, pitch: 0.66 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

class Spring {
  v = 0;
  constructor(
    public x: number,
    public k = 120,
    public c = 18,
  ) {}
  step(target: number, dt: number) {
    const a = this.k * (target - this.x) - this.c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

type Vec = [number, number, number];

function rotate([x, y, z]: Vec, yaw: number, pitch: number): Vec {
  // Screen axes: x right, y down, z towards the viewer. Positive yaw turns the face right,
  // positive pitch turns it up.
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
}

const norm = (v: Vec): Vec => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The SVG matrix that maps an eye's local frame (centred, units of the radius) onto the sphere. */
function eyeMatrix(side: -1 | 1, yaw: number, pitch: number, lid: number, squint: number) {
  const x = side * EYE_GAP * Math.cos(PAIR_ROLL);
  const y = -side * EYE_GAP * Math.sin(PAIR_ROLL);
  const p: Vec = [x, y, Math.sqrt(1 - x * x - y * y)];
  // Tangent frame at the eye: v points down the sphere, u to the right.
  const v0 = norm([-p[0] * p[1], 1 - p[1] * p[1], -p[2] * p[1]]);
  const u0 = cross(v0, p);
  // Slant of the eyes, like in the logo. It follows the head a little, so they keep hugging the
  // sphere's curve: upright when Bibu looks straight ahead, mirrored when looking left.
  const t = TILT * clamp(yaw / REST.yaw, -1.2, 1.2);
  const ct = Math.cos(t), st = Math.sin(t);
  const u: Vec = [ct * u0[0] + st * v0[0], ct * u0[1] + st * v0[1], ct * u0[2] + st * v0[2]];
  const v: Vec = [-st * u0[0] + ct * v0[0], -st * u0[1] + ct * v0[1], -st * u0[2] + ct * v0[2]];
  const P = rotate(p, yaw, pitch);
  const U = rotate(u, yaw, pitch);
  const V = rotate(v, yaw, pitch);
  const h = lid * (1 - 0.25 * squint);
  return { m: `matrix(${U[0]} ${U[1]} ${V[0] * h} ${V[1] * h} ${P[0]} ${P[1] + 0.02 * squint})`, z: P[2] };
}

export function Bot({
  mood = "idle",
  lookAt,
  size = 96,
  eyes: eyeShapeId,
  shape: shapeId,
  accessory: accessoryId,
  className,
}: {
  mood?: BotMood;
  /** Body shape and accessory of a Bot (packages/shared/src/botshapes.ts). */
  shape?: string;
  accessory?: string;
  /** Eye shape of a Bot (see EYE_SHAPES), the logo's rounded squares by default. */
  eyes?: string;
  /** Where Bibu should look while typing, in viewport coordinates. */
  lookAt?: () => Point | null;
  size?: number;
  className?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const body = useRef<SVGGElement>(null);
  const eyes = useRef<Array<SVGGElement | null>>([]);
  const happy = useRef<Array<SVGPathElement | null>>([]);
  const open = useRef<Array<SVGRectElement | null>>([]);
  const moodRef = useRef(mood);
  const lookRef = useRef(lookAt);
  const kick = useRef<{ kind: "error" | "success" | "boop"; at: number } | null>(null);

  lookRef.current = lookAt;
  useEffect(() => {
    const prev = moodRef.current;
    moodRef.current = mood;
    if (mood === "error" && prev !== "error") kick.current = { kind: "error", at: performance.now() };
    if (mood === "success" && prev !== "success") kick.current = { kind: "success", at: performance.now() };
  }, [mood]);

  useEffect(() => {
    const reduceSystem = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const yaw = new Spring(REST.yaw, 90, 15);
    const pitch = new Spring(REST.pitch, 90, 15);
    const lidL = new Spring(1, 520, 34);
    const lidR = new Spring(1, 520, 34);
    const smile = new Spring(0, 160, 20);
    const hop = new Spring(0, 220, 13);
    const squash = new Spring(0, 380, 12);

    let pointer: Point | null = null;
    let pointerAt = 0;
    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      pointerAt = performance.now();
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    // Idle glances: [yaw, pitch, hold in ms], relative to the resting pose.
    const glances: Array<[number, number, number]> = [
      [0, 0, 2600], [-0.75, -0.2, 1400], [0, 0, 2200], [-0.35, -0.62, 1200], [-0.2, -0.25, 900], [0, 0, 3000], [-1.05, -0.4, 1100],
    ];
    let glance = 0;
    let glanceUntil = performance.now() + 2600;
    let nextBlink = performance.now() + 1800;
    let blinkAt = -1;
    let double = false;

    const start = performance.now();
    let last = start;
    let raf = 0;

    const aim = (to: Point) => {
      const r = svg.current?.getBoundingClientRect();
      if (!r) return null;
      const dx = to.x - (r.left + r.width / 2);
      const dy = to.y - (r.top + r.height / 2);
      const depth = 520;
      return { yaw: clamp(Math.atan2(dx, depth), -LIMIT.yaw, LIMIT.yaw), pitch: clamp(Math.atan2(-dy, depth), -LIMIT.pitch, LIMIT.pitch) };
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;
      const m = moodRef.current;
      // Settings › Darstellung can keep Bibu still, like the system's reduced motion.
      const reduce = reduceSystem || document.documentElement.dataset.bibuStill === "1";

      // Where to look.
      let ty = REST.yaw;
      let tp = REST.pitch;
      let openL = 1;
      let openR = 1;
      let tSmile = 0;
      let extraLift = 0;
      if (m === "email" || m === "peek") {
        const p = lookRef.current?.();
        const a = p ? aim(p) : null;
        if (a) ({ yaw: ty, pitch: tp } = a);
        if (m === "peek") {
          // Password shown: one eye squeezed shut, the other peeking at the field.
          openL = 0.12;
          openR = 0.75;
        }
      } else if (m === "password") {
        // Looks away politely and closes its eyes.
        ty = -0.62;
        tp = 0.5;
        openL = openR = 0.07;
        tSmile = 0.35;
      } else if (m === "busy") {
        ty = 0.25 + 0.32 * Math.sin(t * 2.4);
        tp = 0.5 + 0.18 * Math.cos(t * 2.4);
      } else if (m === "search") {
        // Scans results: quick sweeps left and right, a line further down each time.
        ty = 0.05 + 0.42 * Math.sin(t * 4.2);
        tp = 0.25 - 0.12 * (Math.floor(t * 0.67) % 3);
        openL = openR = 0.85;
      } else if (m === "read") {
        // Reads line by line: the eyes travel right, jump back and drop to the next line.
        const line = t * 0.55;
        ty = -0.38 + 0.8 * (line % 1);
        tp = 0.18 - 0.11 * (Math.floor(line) % 4);
      } else if (m === "write") {
        // Looks down at its work and writes along, with small nods.
        ty = -0.2 + 0.4 * ((t * 0.4) % 1);
        tp = -0.42;
        openL = openR = 0.8;
        extraLift = -0.025 * Math.abs(Math.sin(t * 7));
      } else if (m === "shell") {
        // Concentrates on the terminal: narrowed eyes, a tiny focused jitter.
        ty = 0.08 + 0.03 * Math.sin(t * 17);
        tp = -0.12;
        openL = openR = 0.5;
      } else if (m === "browse") {
        // Looks all around the page.
        ty = 0.62 * Math.sin(t * 1.25);
        tp = 0.1 + 0.3 * Math.sin(t * 0.83 + 1);
      } else if (m === "wait") {
        // Waits for you: looks straight at you and tilts its head curiously.
        ty = 0.18 * Math.sin(t * 1.4);
        tp = 0.05;
      } else if (m === "talk") {
        // Tells you the answer: faces you with a lively bob.
        ty = 0.12 * Math.sin(t * 0.9);
        tp = 0.08 + 0.05 * Math.sin(t * 2.1);
        extraLift = -0.03 * Math.abs(Math.sin(t * 5.2));
      } else if (m === "success") {
        ty = 0;
        tp = 0.12;
        tSmile = 1;
      } else if (m === "error") {
        ty = 0;
        tp = -0.28;
        openL = openR = 0.62;
      } else if (pointer && now - pointerAt < 2600 && !reduce) {
        const a = aim(pointer);
        if (a) ({ yaw: ty, pitch: tp } = a);
      } else if (!reduce) {
        if (now > glanceUntil) {
          glance = (glance + 1) % glances.length;
          glanceUntil = now + (glances[glance]?.[2] ?? 2000);
        }
        const [gy, gp] = glances[glance] ?? [0, 0];
        ty = REST.yaw + gy;
        tp = REST.pitch + gp;
      }

      // Error: a quick, decaying head shake. Success: a hop. Boop: a squish.
      let shake = 0;
      const k = kick.current;
      if (k) {
        const e = (now - k.at) / 1000;
        if (k.kind === "error") shake = 0.42 * Math.exp(-e * 5) * Math.sin(e * 30);
        if (e < 0.05 && k.kind !== "error") {
          hop.v = k.kind === "success" ? -5.2 : -2.6;
          squash.v = 7;
        }
        if (e > 1.2) kick.current = null;
      }

      // Blinks every few seconds, sometimes twice.
      if (now > nextBlink && blinkAt < 0) {
        blinkAt = now;
        double = Math.random() < 0.18;
      }
      let blink = 1;
      if (blinkAt >= 0) {
        const e = now - blinkAt;
        const one = (x: number) => (x < 70 ? 1 - x / 70 : x < 190 ? (x - 70) / 120 : 1);
        blink = e < 190 ? one(e) : double && e > 260 && e < 450 ? one(e - 260) : 1;
        if (e > (double ? 450 : 190)) {
          blinkAt = -1;
          nextBlink = now + 2400 + Math.random() * 3200;
        }
      }

      const Y = yaw.step(ty, dt) + shake;
      const P = pitch.step(tp, dt);
      const lL = lidL.step(openL, dt) * blink;
      const lR = lidR.step(openR, dt) * blink;
      const s = smile.step(tSmile, dt);

      // Floating: a slow bob, with squash on the way down and a hop that lands with a squish.
      const float = reduce ? 0 : 0.045 * Math.sin(t * 1.7);
      const h = hop.step(0, dt);
      const sq = squash.step(0, dt) * 0.02 + (reduce ? 0 : 0.012 * Math.cos(t * 1.7));
      const lift = float + Math.min(0, h * 0.35) + extraLift;
      if (body.current) body.current.setAttribute("transform", `translate(0 ${lift}) translate(0 1) scale(${1 + sq} ${1 - sq}) translate(0 -1)`);

      ([-1, 1] as const).forEach((side, i) => {
        const lid = side === -1 ? lL : lR;
        const { m: mat, z } = eyeMatrix(side, Y, P, Math.max(0.15, lid), s);
        eyes.current[i]?.setAttribute("transform", mat);
        eyes.current[i]?.setAttribute("opacity", z < 0.08 ? "0" : "1");
        open.current[i]?.setAttribute("opacity", String(1 - s));
        happy.current[i]?.setAttribute("opacity", String(s));
      });
    };
    raf = requestAnimationFrame(frame);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const shape = eyeShape(eyeShapeId);
  const bodyShape = botShape(shapeId);
  const acc = botAccessory(accessoryId);
  const clipId = `bibu-body-${useId().replace(/:/g, "")}`;
  // The 100 × 100 shapes in the ball's unit frame (radius 1 around the centre).
  const UNIT = "scale(0.021739) translate(-50 -50)";
  // With an accessory the body shrinks a little, the same as ACCESSORY_FRAME in 100 × 100.
  const frame = acc.pieces.length ? "translate(0 0.13) scale(0.84)" : undefined;
  const pieceStyle = (p: AccessoryPiece) => ({ fill: p.fill === "body" ? "var(--bibu-ball, #17131F)" : (p.fill ?? "none"), stroke: p.stroke === "body" ? "var(--bibu-ball, #17131F)" : p.stroke });
  return (
    <svg
      ref={svg}
      className={className}
      width={size}
      height={size}
      viewBox="-1.25 -1.25 2.5 2.5"
      role="img"
      aria-label="Bibu"
      onPointerDown={() => (kick.current = { kind: "boop", at: performance.now() })}
      style={{ overflow: "visible", cursor: "pointer", touchAction: "manipulation" }}>
      <defs>
        <clipPath id={clipId}>
          <path d={bodyShape.d} transform={UNIT} />
        </clipPath>
      </defs>
      <g ref={body}>
        <g transform={frame}>
        {acc.id === "headphones" && (
          <g transform={UNIT}>
            <path d={acc.pieces[0]!.d} fill="none" stroke={acc.pieces[0]!.stroke} strokeWidth={acc.pieces[0]!.width} strokeLinecap="round" />
          </g>
        )}
        <g clipPath={`url(#${clipId})`}>
          {/* Flat, one colour, exactly like the logo. */}
          <path d={bodyShape.d} transform={UNIT} style={{ fill: "var(--bibu-ball, #17131F)" }} />
          {([-1, 1] as const).map((side, i) => (
            <g key={side} ref={(el) => void (eyes.current[i] = el)} transform={eyeMatrix(side, REST.yaw, REST.pitch, 1, 0).m}>
              <rect ref={(el) => void (open.current[i] = el)} x={(-EYE * shape.w) / 2} y={(-EYE * shape.h) / 2} width={EYE * shape.w} height={EYE * shape.h} rx={Math.min(EYE * shape.r, (EYE * shape.w) / 2, (EYE * shape.h) / 2)} style={{ fill: "var(--bibu-eye, #FFFFFF)" }} />
              <path ref={(el) => void (happy.current[i] = el)} d="M -0.13 0.06 Q 0 -0.14 0.13 0.06" fill="none" style={{ stroke: "var(--bibu-eye, #FFFFFF)" }} strokeWidth="0.075" strokeLinecap="round" opacity="0" />
            </g>
          ))}
        </g>
        {acc.id === "headphones" && (
          <g transform={UNIT}>
            {acc.pieces.slice(1).map((p) => <path key={p.d} d={p.d} style={pieceStyle(p)} />)}
          </g>
        )}
        </g>
        {acc.id !== "headphones" && (
          <g transform={UNIT}>
            {acc.pieces.map((p) => <path key={p.d} d={p.d} style={pieceStyle(p)} strokeWidth={p.width} strokeLinecap="round" />)}
          </g>
        )}
      </g>
    </svg>
  );
}
