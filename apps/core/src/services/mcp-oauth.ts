import { timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { mcpServers } from "@bibu/db";
import { db } from "../db";
import { env } from "../env";
import { decryptOptional, encrypt, randomToken } from "../crypto";

export type OAuthData = { client?: OAuthClientInformationMixed; tokens?: OAuthTokens; verifier?: string; state?: string };

export function oauthRedirectUrl(): string {
  return `${env.APP_URL.replace(/\/+$/, "")}/api/mcp/oauth/callback`;
}

export function readOAuth(enc: string | null): OAuthData {
  const raw = decryptOptional(enc);
  return raw ? (JSON.parse(raw) as OAuthData) : {};
}

export function stateMatches(expected: string | undefined, given: string): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function serverIdFromState(state: string): string | null {
  const i = state.indexOf(".");
  return i > 0 ? state.slice(0, i) : null;
}

export class McpOAuthProvider implements OAuthClientProvider {
  private data: OAuthData;
  authUrl: URL | null = null;

  constructor(
    private readonly serverId: string,
    private readonly userId: string,
    enc: string | null,
  ) {
    this.data = readOAuth(enc);
  }

  get redirectUrl(): string {
    return oauthRedirectUrl();
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "BibuWork",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  get hasTokens(): boolean {
    return Boolean(this.data.tokens);
  }

  async state(): Promise<string> {
    if (!this.data.state) {
      this.data.state = `${this.serverId}.${randomToken(24)}`;
      await this.persist();
    }
    return this.data.state;
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.data.client;
  }

  async saveClientInformation(info: OAuthClientInformationMixed): Promise<void> {
    this.data.client = info;
    await this.persist();
  }

  tokens(): OAuthTokens | undefined {
    return this.data.tokens;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    this.data.tokens = tokens;
    delete this.data.verifier;
    delete this.data.state;
    await this.persist();
  }

  async redirectToAuthorization(url: URL): Promise<void> {
    this.authUrl = url;
  }

  async saveCodeVerifier(verifier: string): Promise<void> {
    this.data.verifier = verifier;
    await this.persist();
  }

  codeVerifier(): string {
    if (!this.data.verifier) throw new Error("Die Anmeldung wurde nicht hier gestartet. Bitte erneut anmelden.");
    return this.data.verifier;
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): Promise<void> {
    if (scope === "all" || scope === "client") delete this.data.client;
    if (scope === "all" || scope === "tokens") delete this.data.tokens;
    if (scope === "all" || scope === "verifier") delete this.data.verifier;
    await this.persist();
  }

  private async persist(): Promise<void> {
    await db
      .update(mcpServers)
      .set({ oauthEnc: encrypt(JSON.stringify(this.data)) })
      .where(and(eq(mcpServers.id, this.serverId), eq(mcpServers.userId, this.userId)));
  }
}
