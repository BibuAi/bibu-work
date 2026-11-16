"use client";

import { useEffect, useState } from "react";
import { get } from "@/lib/api";
import type { Decision } from "@/lib/types";
import { Seg } from "./ui";

export type PolicyRule = { key: string; label: string; default: Decision };
export type PolicyMap = Record<string, Decision>;

const decisionLabel: Record<Decision, string> = { allow: "Erlauben", ask: "Fragen", deny: "Verbieten" };

export function usePolicyRules(): PolicyRule[] {
  const [rules, setRules] = useState<PolicyRule[]>([]);
  useEffect(() => {
    let alive = true;
    get<PolicyRule[]>("/policy/rules").then((r) => alive && setRules(r), () => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return rules;
}

export function PolicyEditor({ rules, value, inherited, inheritLabel, onChange }: { rules: PolicyRule[]; value: PolicyMap; inherited: (key: string) => Decision; inheritLabel: string; onChange: (next: PolicyMap) => void }) {
  return (
    <div className="policy-grid">
      {rules.map((r) => {
        const own = value[r.key];
        return [
          <span className="lbl" key={`${r.key}-l`}>
            {r.label}
            <span className="sub">{own ? `Eigene Regel` : `${inheritLabel}: ${decisionLabel[inherited(r.key)]}`}</span>
          </span>,
          <Seg<"inherit" | Decision>
            key={`${r.key}-s`}
            value={own ?? "inherit"}
            options={[
              ["inherit", "Standard"],
              ["allow", decisionLabel.allow],
              ["ask", decisionLabel.ask],
              ["deny", decisionLabel.deny],
            ]}
            onChange={(v) => {
              const next = { ...value };
              if (v === "inherit") delete next[r.key];
              else next[r.key] = v;
              onChange(next);
            }}
          />,
        ];
      })}
    </div>
  );
}

export function policyLabelOf(rules: PolicyRule[], key: string): string {
  if (key.startsWith("tool:")) return `Werkzeug ${key.slice(5)}`;
  return rules.find((r) => r.key === key)?.label ?? key;
}
