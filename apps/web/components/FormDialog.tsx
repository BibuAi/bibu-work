"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog } from "./ui";

export type FormField = {
  key: string;
  label: string;
  type?: "text" | "textarea" | "select" | "password" | "number" | "datetime-local";
  placeholder?: string;
  value?: string;
  options?: Array<[string, string]>;
  required?: boolean;
  hint?: string;
};

export function FormDialog({
  open,
  title,
  fields,
  okLabel,
  onClose,
  onSubmit,
  width,
}: {
  open: boolean;
  title: string;
  fields: FormField[];
  okLabel: string;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => Promise<void> | void;
  width?: number;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setValues(Object.fromEntries(fields.map((f) => [f.key, f.value ?? (f.type === "select" ? (f.options?.[0]?.[0] ?? "") : "")])));
      setError(null);
    }
    wasOpen.current = open;
  }, [open, fields]);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    for (const f of fields) if (f.required && !values[f.key]?.trim()) return setError(`${f.label} fehlt`);
    setBusy(true);
    setError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      width={width}
      footer={
        <>
          <button className="btn ghost" onClick={onClose} type="button">Abbrechen</button>
          <button className="btn solid" onClick={() => void submit()} disabled={busy}>{okLabel}</button>
        </>
      }
    >
      <form className="dlg-body" onSubmit={submit}>
        {fields.map((f, i) => (
          <label className="fld-l" key={f.key}>
            <span>{f.label}</span>
            {f.type === "textarea" ? (
              <textarea className="fld area" value={values[f.key] ?? ""} placeholder={f.placeholder} autoFocus={i === 0} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
            ) : f.type === "select" ? (
              <select className="fld" value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
                {f.options?.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            ) : (
              <input
                className="fld"
                type={f.type ?? "text"}
                value={values[f.key] ?? ""}
                placeholder={f.placeholder}
                autoFocus={i === 0}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
            )}
            {f.hint && <span className="muted small">{f.hint}</span>}
          </label>
        ))}
        {error && <div className="errline">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
