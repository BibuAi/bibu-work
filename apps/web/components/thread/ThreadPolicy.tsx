"use client";

import { useCallback, useEffect, useState } from "react";
import { del, get, patch, put } from "@/lib/api";
import type { Decision } from "@/lib/types";
import { useApp } from "../AppContext";
import { Icon } from "../Icon";
import { PolicyEditor, policyLabelOf, usePolicyRules, type PolicyMap } from "../PolicyEditor";
import { Dialog, Seg } from "../ui";

type UserPolicy = { user: PolicyMap; admin: PolicyMap; approvalTimeoutMinutes: number };
type Net = "none" | "list" | "open";
const netLabel: Record<Net, string> = { none: "Kein Netz", list: "Nur Liste", open: "Offen" };

export function ThreadPolicyButton({ threadId }: { threadId: string }) {
  const { toast } = useApp();
  const rules = usePolicyRules();
  const [open, setOpen] = useState(false);
  const [policy, setPolicy] = useState<PolicyMap>({});
  const [approved, setApproved] = useState<string[]>([]);
  const [base, setBase] = useState<UserPolicy | null>(null);
  const [network, setNetwork] = useState<Net | null>(null);
  const [defaultNetwork, setDefaultNetwork] = useState<Net>("list");

  const load = useCallback(async () => {
    const [t, u] = await Promise.all([get<{ policy: PolicyMap; approved: string[]; network: Net | null; defaultNetwork: Net }>(`/threads/${threadId}/policy`), get<UserPolicy>("/policy")]);
    setPolicy(t.policy);
    setApproved(t.approved);
    setNetwork(t.network);
    setDefaultNetwork(t.defaultNetwork);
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

  async function changeNetwork(v: Net | "default") {
    const next = v === "default" ? null : v;
    setNetwork(next);
    try {
      await patch(`/threads/${threadId}`, { networkMode: next });
      toast("Gilt ab dem nächsten Befehl, die Box startet dafür neu");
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
          <h4 className="dlg-h">Netz der Box</h4>
          <p className="dlg-sub">Kein Netz trennt die Box ganz ab. Nur Liste erlaubt die Domains, die der Admin freigibt. Offen erlaubt das öffentliche Internet. Private Netze, der Host und andere Container sind immer gesperrt.</p>
          <Seg<Net | "default">
            value={network ?? "default"}
            options={[["default", `Standard (${netLabel[defaultNetwork]})`], ["none", netLabel.none], ["list", netLabel.list], ["open", netLabel.open]]}
            onChange={(v) => void changeNetwork(v)}
          />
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
