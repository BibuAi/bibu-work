"use client";

import { useCallback, useEffect, useState } from "react";
import { del, get, put } from "@/lib/api";
import type { Decision } from "@/lib/types";
import { useApp } from "../AppContext";
import { Icon } from "../Icon";
import { PolicyEditor, policyLabelOf, usePolicyRules, type PolicyMap } from "../PolicyEditor";
import { Dialog } from "../ui";

type UserPolicy = { user: PolicyMap; admin: PolicyMap; approvalTimeoutMinutes: number };

export function ThreadPolicyButton({ threadId }: { threadId: string }) {
  const { toast } = useApp();
  const rules = usePolicyRules();
  const [open, setOpen] = useState(false);
  const [policy, setPolicy] = useState<PolicyMap>({});
  const [approved, setApproved] = useState<string[]>([]);
  const [base, setBase] = useState<UserPolicy | null>(null);

  const load = useCallback(async () => {
    const [t, u] = await Promise.all([get<{ policy: PolicyMap; approved: string[] }>(`/threads/${threadId}/policy`), get<UserPolicy>("/policy")]);
    setPolicy(t.policy);
    setApproved(t.approved);
    setBase(u);
  }, [threadId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const inherited = (key: string): Decision => base?.user[key] ?? base?.admin[key] ?? rules.find((r) => r.key === key)?.default ?? "ask";

  async function save(next: PolicyMap) {
    setPolicy(next);
    try {
      await put(`/threads/${threadId}/policy`, { policy: next });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Speichern fehlgeschlagen");
      void load();
    }
  }

  async function revoke(key: string) {
    await del(`/threads/${threadId}/approved/${encodeURIComponent(key)}`);
    setApproved((a) => a.filter((k) => k !== key));
  }

  return (
    <>
      <button className="icon-btn sm" type="button" title="Freigaben in diesem Thread" aria-label="Freigaben in diesem Thread" onClick={() => setOpen(true)}>
        <Icon name="keys" />
      </button>
      <Dialog open={open} title="Freigaben in diesem Thread" onClose={() => setOpen(false)} width={640}>
        <div className="dlg-body">
          <p className="dlg-sub">Regeln hier gelten nur für diesen Thread und gehen deinen eigenen Einstellungen und den Vorgaben des Admins vor.</p>
          <PolicyEditor rules={rules} value={policy} inherited={inherited} inheritLabel="Sonst" onChange={(n) => void save(n)} />
          <h4 className="dlg-h">Immer erlaubt in diesem Thread</h4>
          {approved.length === 0 ? (
            <p className="dlg-sub">Noch nichts dauerhaft erlaubt.</p>
          ) : (
            approved.map((k) => (
              <div className="pg-row" key={k}>
                <div className="pg-main"><div className="pg-t">{policyLabelOf(rules, k)}</div></div>
                <div className="pg-right"><button className="btn ghost sm" onClick={() => void revoke(k)}>Zurücknehmen</button></div>
              </div>
            ))
          )}
        </div>
      </Dialog>
    </>
  );
}
