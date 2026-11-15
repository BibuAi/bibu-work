import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

export type MailConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  mailbox: string;
  fromFilter: string;
  subjectFilter: string;
  allowSelfSigned: boolean;
};

export type MailPayload = { von: string; an: string; betreff: string; datum: string; text: string; anhaenge: string };

export async function testMailbox(cfg: MailConfig, password: string): Promise<{ ok: boolean; error: string | null; count: number }> {
  const client = new ImapFlow({ host: cfg.host, port: cfg.port, secure: cfg.secure, auth: { user: cfg.user, pass: password }, logger: false, tls: { rejectUnauthorized: !cfg.allowSelfSigned } });
  try {
    await client.connect();
    const status = await client.status(cfg.mailbox, { messages: true });
    return { ok: true, error: null, count: status ? (status.messages ?? 0) : 0 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), count: 0 };
  } finally {
    await client.logout().catch(() => undefined);
  }
}

export async function checkMailbox(cfg: MailConfig, password: string, state: Record<string, unknown>): Promise<{ mails: MailPayload[]; state: Record<string, unknown> }> {
  const client = new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: password },
    logger: false,
    tls: { rejectUnauthorized: !cfg.allowSelfSigned },
  });
  await client.connect();
  const mails: MailPayload[] = [];
  let lastUid = typeof state.lastUid === "number" ? state.lastUid : null;
  let uidValidity = typeof state.uidValidity === "string" ? state.uidValidity : null;
  try {
    const lock = await client.getMailboxLock(cfg.mailbox);
    try {
      const mb = client.mailbox;
      const currentValidity = mb && typeof mb === "object" ? String(mb.uidValidity) : null;
      const uidNext = mb && typeof mb === "object" ? Number(mb.uidNext) : 1;
      if (lastUid === null || uidValidity !== currentValidity) {
        return { mails: [], state: { ...state, lastUid: uidNext - 1, uidValidity: currentValidity } };
      }
      uidValidity = currentValidity;
      if (uidNext - 1 > lastUid) {
        for await (const msg of client.fetch(`${lastUid + 1}:*`, { uid: true, source: true, envelope: true }, { uid: true })) {
          if (msg.uid <= lastUid) continue;
          lastUid = Math.max(lastUid ?? 0, msg.uid);
          if (!msg.source) continue;
          const parsed = await simpleParser(msg.source);
          const from = parsed.from?.text ?? "";
          const subject = parsed.subject ?? "";
          if (cfg.fromFilter && !from.toLowerCase().includes(cfg.fromFilter.toLowerCase())) continue;
          if (cfg.subjectFilter && !subject.toLowerCase().includes(cfg.subjectFilter.toLowerCase())) continue;
          const to = Array.isArray(parsed.to) ? parsed.to.map((t) => t.text).join(", ") : (parsed.to?.text ?? "");
          mails.push({
            von: from,
            an: to,
            betreff: subject,
            datum: parsed.date?.toISOString() ?? "",
            text: (parsed.text ?? "").slice(0, 15_000),
            anhaenge: parsed.attachments.map((x) => `${x.filename ?? "ohne Namen"} (${x.size} B)`).join(", "),
          });
          if (mails.length >= 10) break;
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  return { mails, state: { ...state, lastUid, uidValidity } };
}
