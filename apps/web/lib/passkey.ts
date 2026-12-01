import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { ApiError, get, post } from "./api";

// Passkeys through the better-auth passkey plugin. The ceremony runs in the browser with
// @simplewebauthn, the endpoints live under /api/auth/passkey. Passkeys are bound to the host of
// APP_URL, so they only work on that address (and never on plain http other than localhost).

export type Passkey = {
  id: string;
  name: string | null;
  createdAt: string | null;
  deviceType: string;
  backedUp: boolean;
  aaguid: string | null;
};

export class PasskeyCancelled extends Error {}

const MESSAGES: Record<string, string> = {
  "Passkey not found": "Dieser Passkey ist hier nicht registriert. Melde dich mit Passwort an und lege ihn in den Einstellungen neu an.",
  "Authentication failed": "Die Anmeldung mit dem Passkey hat nicht geklappt.",
  "Challenge not found": "Die Anfrage ist abgelaufen. Bitte versuch es noch einmal.",
  "Previously registered": "Dieser Passkey ist schon gespeichert.",
  "Failed to verify registration": "Der Passkey konnte nicht gespeichert werden.",
  "Unable to create session": "Die Anmeldung ist fehlgeschlagen.",
  "Session is not fresh": "Aus Sicherheitsgründen: melde dich einmal ab und wieder an, dann kannst du einen Passkey hinzufügen.",
};

function german(err: unknown): Error {
  if (err instanceof PasskeyCancelled) return err;
  if (err instanceof WebAuthnError) {
    if (err.code === "ERROR_CEREMONY_ABORTED" || err.name === "NotAllowedError" || err.name === "AbortError") return new PasskeyCancelled("Abgebrochen");
    if (err.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return new Error(MESSAGES["Previously registered"]);
    if (err.code === "ERROR_INVALID_RP_ID" || err.code === "ERROR_INVALID_DOMAIN")
      return new Error(`Passkeys funktionieren nur unter der festen Adresse von BibuWork, nicht unter ${location.host}.`);
    return new Error(err.message);
  }
  if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "AbortError")) return new PasskeyCancelled("Abgebrochen");
  if (err instanceof ApiError || err instanceof Error) {
    const hit = Object.entries(MESSAGES).find(([k]) => err.message.toLowerCase().includes(k.toLowerCase()));
    return new Error(hit ? hit[1] : err.message);
  }
  return new Error("Passkey fehlgeschlagen");
}

export const passkeysSupported = () => typeof window !== "undefined" && window.isSecureContext && browserSupportsWebAuthn();
export const passkeyAutofillSupported = () => (passkeysSupported() ? browserSupportsWebAuthnAutofill() : Promise.resolve(false));

/** Sign in with a passkey. With `autofill` the browser offers passkeys in the e-mail field's suggestions. */
export async function signInWithPasskey(autofill = false): Promise<void> {
  try {
    const optionsJSON = await get<PublicKeyCredentialRequestOptionsJSON>("/auth/passkey/generate-authenticate-options");
    const res = await startAuthentication({ optionsJSON, useBrowserAutofill: autofill });
    const { clientExtensionResults: _ext, ...response } = res;
    await post("/auth/passkey/verify-authentication", { response });
  } catch (err) {
    throw german(err);
  }
}

export async function registerPasskey(name: string): Promise<void> {
  try {
    const optionsJSON = await get<PublicKeyCredentialCreationOptionsJSON>(`/auth/passkey/generate-register-options?name=${encodeURIComponent(name)}`);
    const res = await startRegistration({ optionsJSON });
    const { clientExtensionResults: _ext, ...response } = res;
    await post("/auth/passkey/verify-registration", { response, name });
  } catch (err) {
    throw german(err);
  }
}

export const listPasskeys = () => get<Passkey[]>("/auth/passkey/list-user-passkeys");
export const deletePasskey = (id: string) => post("/auth/passkey/delete-passkey", { id });
export const renamePasskey = (id: string, name: string) => post("/auth/passkey/update-passkey", { id, name });

/** A sensible default name for a new passkey, from the browser and OS. */
export function defaultPasskeyName(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Mac OS X/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Gerät";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${os} · ${browser}` : os;
}
