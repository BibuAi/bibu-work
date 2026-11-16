"use client";

import { useRef, useState } from "react";
import type { WorkflowStep } from "@/lib/types";
import type { IconName } from "@/lib/icons";
import { Icon } from "./Icon";

const NODE_W = 180;
const NODE_H = 60;
const GAP = 220;

type Pos = { x: number; y: number };
type Node = { step: WorkflowStep; index: number; x: number; y: number };

export function autoPosition(index: number): Pos {
  return { x: 30 + index * GAP, y: 120 };
}

function nodesOf(steps: WorkflowStep[], live: Record<string, Pos>): Node[] {
  return steps.map((step, index) => {
    const p = live[step.id] ?? step.position ?? autoPosition(index);
    return { step, index, x: p.x, y: p.y };
  });
}

function iconFor(s: WorkflowStep): IconName {
  if (s.script.trim()) return "terminal";
  if (s.runnerLabels.length) return "box";
  return "chat";
}

function subFor(s: WorkflowStep): string {
  if (s.script.trim()) return `Skript${s.runnerLabels.length ? ` auf ${s.runnerLabels.join(", ")}` : ""}`;
  if (s.runnerLabels.length) return `Agent auf ${s.runnerLabels.join(", ")}`;
  return "Agent in diesem Thread";
}

export function WorkflowCanvas(props: {
  steps: WorkflowStep[];
  selected: string | null;
  stateOf: (index: number) => "run" | "done" | "";
  onSelect: (id: string) => void;
  onMove: (id: string, pos: Pos) => void;
}) {
  const [live, setLive] = useState<Record<string, Pos>>({});
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const nodes = nodesOf(props.steps, live);
  const W = Math.max(360, ...nodes.map((n) => n.x + NODE_W + 40));
  const H = Math.max(320, ...nodes.map((n) => n.y + NODE_H + 50));

  return (
    <div className="cv">
      <div className="cv-in" style={{ width: W, height: H }}>
        <svg className="cv-edges" width={W} height={H} aria-hidden="true">
          <defs>
            <marker id="cv-ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0L8 4L0 8Z" fill="#B5BCC1" />
            </marker>
          </defs>
          {nodes.slice(1).map((b, i) => {
            const a = nodes[i] as Node;
            const x1 = a.x + NODE_W;
            const y1 = a.y + NODE_H / 2;
            const x2 = b.x;
            const y2 = b.y + NODE_H / 2;
            const c = Math.max(30, Math.abs(x2 - x1) / 2);
            return <path key={b.step.id} d={`M${x1} ${y1} C${x1 + c} ${y1},${x2 - c} ${y2},${x2} ${y2}`} fill="none" stroke="#B5BCC1" strokeWidth={1.5} markerEnd="url(#cv-ar)" />;
          })}
        </svg>
        {nodes.map((n) => {
          const st = props.stateOf(n.index);
          return (
            <div
              key={n.step.id}
              className={`cv-node${props.selected === n.step.id ? " sel" : ""}${st ? ` ${st}` : ""}${drag.current?.id === n.step.id && drag.current.moved ? " drag" : ""}`}
              style={{ left: n.x, top: n.y }}
              role="button"
              tabIndex={0}
              aria-label={`Schritt ${n.index + 1}: ${n.step.title || "ohne Titel"}`}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") props.onSelect(n.step.id);
              }}
              onPointerDown={(e) => {
                drag.current = { id: n.step.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || d.id !== n.step.id) return;
                const dx = e.clientX - d.sx;
                const dy = e.clientY - d.sy;
                if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
                d.moved = true;
                setLive((l) => ({ ...l, [d.id]: { x: Math.max(8, Math.round(d.ox + dx)), y: Math.max(8, Math.round(d.oy + dy)) } }));
              }}
              onPointerUp={() => {
                const d = drag.current;
                drag.current = null;
                if (!d) return;
                const p = live[d.id];
                if (d.moved && p) props.onMove(d.id, p);
                else props.onSelect(d.id);
                setLive((l) => {
                  const next = { ...l };
                  delete next[d.id];
                  return next;
                });
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
            >
              <Icon name={st === "done" ? "check" : iconFor(n.step)} />
              <span className="cv-t">{n.index + 1}. {n.step.title || "Schritt"}</span>
              <span className="cv-s">{subFor(n.step)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
