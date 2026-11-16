import { and, eq, lt } from "drizzle-orm";
import { chatgptTokens } from "@bibu/db";
import { db, sysDb } from "../../db";
import { withUser } from "@bibu/db";
import { env } from "../../env";
import { decrypt, encrypt } from "../../crypto";
import { log } from "../../log";

type TokenSet = { idToken: string; accessToken: string; refreshToken: string };

type DeviceState =
  | { status: "pending"; userCode: string; verificationUrl: string; expiresAt: number; deviceAuthId: string; interval: number; abort: AbortController }
  | { status: "connected" }
  | { status: "error"; error: string };

const flows = new Map<string, DeviceState>();
const refreshLocks = new Map<string, Promise<ChatGptAccess>>();

export type ChatGptAccess = { accessToken: string; accountId: string | null };

const AUTH_CLAIMS = "https://api.openai.com/auth";
const PROFILE_CLAIMS = "https://api.openai.com/profile";

export function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) throw new Error("Ungültiges JWT");
  return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
}

function claimsOf(idToken: string): { accountId: string | null; plan: string | null; email: string | null } {
  const payload = decodeJwtPayload(idToken);
  const authClaims = (payload[AUTH_CLAIMS] ?? {}) as Record<string, unknown>;
  const profile = (payload[PROFILE_CLAIMS] ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    accountId: str(authClaims.chatgpt_account_id),
    plan: str(authClaims.chatgpt_plan_type),
    email: str(payload.email) ?? str(profile.email),
  };
}

function expiryOf(accessToken: string): Date | null {
  try {
    const exp = decodeJwtPayload(accessToken).exp;
    return typeof exp === "number" ? new Date(exp * 1000) : null;
  } catch {
    return null;
  }
}

async function postJson(url: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(45_000),
  });
}

export async function saveTokens(userId: string, t: TokenSet): Promise<void> {
  const c = claimsOf(t.idToken);
  const values = {
    accessTokenEnc: encrypt(t.accessToken),
    refreshTokenEnc: encrypt(t.refreshToken),
    idTokenEnc: encrypt(t.idToken),
    accountId: c.accountId,
    email: c.email,
    plan: c.plan,
    expiresAt: expiryOf(t.accessToken),
    lastRefreshAt: new Date(),
    source: "device" as const,
  };
  await db
    .insert(chatgptTokens)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: chatgptTokens.userId, set: values });
}

async function exchangeCode(code: string, codeVerifier: string): Promise<TokenSet> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: env.CHATGPT_CLIENT_ID,
    code,
    redirect_uri: `${env.CHATGPT_AUTH_ISSUER}/deviceauth/callback`,
    code_verifier: codeVerifier,
  });
  const res = await fetch(`${env.CHATGPT_AUTH_ISSUER}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form,
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`Token Austausch fehlgeschlagen (${res.status}): ${await res.text()}`);
  const j = (await res.json()) as { id_token?: string; access_token?: string; refresh_token?: string };
  if (!j.id_token || !j.access_token || !j.refresh_token) throw new Error("Token Antwort unvollständig");
  return { idToken: j.id_token, accessToken: j.access_token, refreshToken: j.refresh_token };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new Error("abgebrochen"));
    });
  });

async function pollDevice(userId: string, state: Extract<DeviceState, { status: "pending" }>): Promise<void> {
  const signal = state.abort.signal;
  try {
    while (Date.now() < state.expiresAt) {
      await sleep(Math.max(state.interval, 2) * 1000, signal);
      const res = await postJson(
        `${env.CHATGPT_AUTH_ISSUER}/api/accounts/deviceauth/token`,
        { device_auth_id: state.deviceAuthId, user_code: state.userCode },
        signal,
      );
      if (res.status === 403 || res.status === 404) continue;
      if (!res.ok) throw new Error(`Bestätigung fehlgeschlagen (${res.status}): ${await res.text()}`);
      const j = (await res.json()) as { authorization_code?: string; code_verifier?: string };
      if (!j.authorization_code || !j.code_verifier) throw new Error("Antwort ohne Autorisierungscode");
      const tokens = await exchangeCode(j.authorization_code, j.code_verifier);
      await saveTokens(userId, tokens);
      flows.set(userId, { status: "connected" });
      log.info({ userId }, "ChatGPT Konto verbunden");
      return;
    }
    flows.set(userId, { status: "error", error: "Der Code ist abgelaufen. Bitte erneut anfordern." });
  } catch (err) {
    if (signal.aborted) return;
    log.warn({ err, userId }, "ChatGPT Device Flow fehlgeschlagen");
    flows.set(userId, { status: "error", error: err instanceof Error ? err.message : String(err) });
  }
}

export async function startDeviceFlow(userId: string): Promise<{ userCode: string; verificationUrl: string; expiresAt: string }> {
  cancelDeviceFlow(userId);
  const res = await postJson(`${env.CHATGPT_AUTH_ISSUER}/api/accounts/deviceauth/usercode`, { client_id: env.CHATGPT_CLIENT_ID });
  if (res.status === 404) throw new Error("Der Login per Gerätecode ist für dieses Konto nicht freigeschaltet.");
  if (!res.ok) throw new Error(`Code Anforderung fehlgeschlagen (${res.status}): ${await res.text()}`);
  const j = (await res.json()) as { device_auth_id?: string; user_code?: string; usercode?: string; interval?: string | number };
  const userCode = j.user_code ?? j.usercode;
  if (!j.device_auth_id || !userCode) throw new Error("Antwort ohne Gerätecode");
  const state: Extract<DeviceState, { status: "pending" }> = {
    status: "pending",
    deviceAuthId: j.device_auth_id,
    userCode,
    interval: Number(j.interval ?? 5) || 5,
    verificationUrl: `${env.CHATGPT_AUTH_ISSUER}/codex/device`,
    expiresAt: Date.now() + 15 * 60 * 1000,
    abort: new AbortController(),
  };
  flows.set(userId, state);
  void pollDevice(userId, state);
  return { userCode, verificationUrl: state.verificationUrl, expiresAt: new Date(state.expiresAt).toISOString() };
}

export function cancelDeviceFlow(userId: string): void {
  const s = flows.get(userId);
  if (s?.status === "pending") s.abort.abort();
  flows.delete(userId);
}

export async function chatgptStatus(userId: string) {
  const [row] = await db.select().from(chatgptTokens).where(eq(chatgptTokens.userId, userId));
  const flow = flows.get(userId);
  const legacy = row?.source === "legacy";
  return {
    connected: Boolean(row) && !legacy,
    needsReconnect: legacy,
    email: legacy ? null : (row?.email ?? null),
    plan: row?.plan ?? null,
    accountId: row?.accountId ?? null,
    lastRefreshAt: row?.lastRefreshAt?.toISOString() ?? null,
    flow:
      flow?.status === "pending"
        ? { status: "pending" as const, userCode: flow.userCode, verificationUrl: flow.verificationUrl, expiresAt: new Date(flow.expiresAt).toISOString() }
        : flow?.status === "error"
          ? { status: "error" as const, error: flow.error }
          : null,
  };
}

export async function disconnectChatgpt(userId: string): Promise<void> {
  cancelDeviceFlow(userId);
  await db.delete(chatgptTokens).where(eq(chatgptTokens.userId, userId));
}

class PermanentRefreshError extends Error {}

export const LEGACY_MESSAGE = "Diese ChatGPT Anmeldung wurde aus einer fremden Anmeldedatei übernommen und wird nicht mehr genutzt. Bitte in den Einstellungen per Gerätecode neu verbinden.";

async function doRefresh(userId: string, reason: string): Promise<ChatGptAccess> {
  const [row] = await db.select().from(chatgptTokens).where(eq(chatgptTokens.userId, userId));
  if (!row) throw new Error("Kein ChatGPT Konto verbunden");
  if (row.source !== "device") throw new Error(LEGACY_MESSAGE);
  const res = await postJson(`${env.CHATGPT_AUTH_ISSUER}/oauth/token`, {
    client_id: env.CHATGPT_CLIENT_ID,
    grant_type: "refresh_token",
    refresh_token: decrypt(row.refreshTokenEnc),
    refresh_reason: reason,
  });
  if (!res.ok) {
    const text = await res.text();
    const permanent =
      res.status === 401 || /invalid_grant|refresh_token_expired|refresh_token_reused|refresh_token_invalidated/.test(text);
    if (permanent) {
      await db.delete(chatgptTokens).where(eq(chatgptTokens.userId, userId));
      throw new PermanentRefreshError("Die ChatGPT Anmeldung ist abgelaufen. Bitte in den Einstellungen neu verbinden.");
    }
    throw new Error(`Token Erneuerung fehlgeschlagen (${res.status}): ${text}`);
  }
  const j = (await res.json()) as { id_token?: string; access_token?: string; refresh_token?: string };
  const next: TokenSet = {
    idToken: j.id_token ?? decrypt(row.idTokenEnc),
    accessToken: j.access_token ?? decrypt(row.accessTokenEnc),
    refreshToken: j.refresh_token ?? decrypt(row.refreshTokenEnc),
  };
  await saveTokens(userId, next);
  return { accessToken: next.accessToken, accountId: claimsOf(next.idToken).accountId ?? row.accountId };
}

function refreshOnce(userId: string, reason: string): Promise<ChatGptAccess> {
  const existing = refreshLocks.get(userId);
  if (existing) return existing;
  const p = doRefresh(userId, reason).finally(() => refreshLocks.delete(userId));
  refreshLocks.set(userId, p);
  return p;
}

export async function getChatgptAccess(userId: string): Promise<ChatGptAccess> {
  const [row] = await db.select().from(chatgptTokens).where(eq(chatgptTokens.userId, userId));
  if (!row) throw new Error("Kein ChatGPT Konto verbunden. Bitte in den Einstellungen verbinden.");
  if (row.source !== "device") throw new Error(LEGACY_MESSAGE);
  const soon = Date.now() + 5 * 60 * 1000;
  const stale = Date.now() - row.lastRefreshAt.getTime() > 8 * 24 * 60 * 60 * 1000;
  if ((row.expiresAt && row.expiresAt.getTime() < soon) || (!row.expiresAt && stale)) {
    return refreshOnce(userId, "proactive_expiry");
  }
  return { accessToken: decrypt(row.accessTokenEnc), accountId: row.accountId };
}

export function forceChatgptRefresh(userId: string): Promise<ChatGptAccess> {
  return refreshOnce(userId, "unauthorized_recovery");
}

export async function refreshExpiringChatgptTokens(): Promise<void> {
  const horizon = new Date(Date.now() + 60 * 60 * 1000);
  const rows = await sysDb
    .select({ userId: chatgptTokens.userId })
    .from(chatgptTokens)
    .where(and(lt(chatgptTokens.expiresAt, horizon), eq(chatgptTokens.source, "device")));
  for (const r of rows) {
    try {
      await withUser(r.userId, () => refreshOnce(r.userId, "scheduled"));
    } catch (err) {
      log.warn({ err, userId: r.userId }, "Geplante ChatGPT Token Erneuerung fehlgeschlagen");
    }
  }
}
