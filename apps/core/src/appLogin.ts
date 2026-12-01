import { createHash, randomBytes } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

// Login for the iPhone app through the web page. Passkeys only work on the site's own domain and
// a sideloaded app cannot claim it (no Associated Domains), so the app opens /login in an Apple
// web authentication session, the user signs in there (passkey or password), and the page hands
// the app a one-time code via bibuwork://auth?code=…. The app exchanges it here for its own
// session. Codes live two minutes, are stored hashed and can be used exactly once.

const TTL_MS = 2 * 60_000;
const hash = (code: string) => `app-login:${createHash("sha256").update(code).digest("hex")}`;

export const appLogin = (): BetterAuthPlugin => ({
  id: "app-login",
  endpoints: {
    appLoginCode: createAuthEndpoint("/app-login/code", { method: "POST", use: [sessionMiddleware] }, async (ctx) => {
      const code = randomBytes(32).toString("base64url");
      await ctx.context.internalAdapter.createVerificationValue({
        identifier: hash(code),
        value: ctx.context.session.user.id,
        expiresAt: new Date(Date.now() + TTL_MS),
      });
      return ctx.json({ code });
    }),
    appLoginExchange: createAuthEndpoint("/app-login/exchange", { method: "POST", body: z.object({ code: z.string().min(20).max(200) }) }, async (ctx) => {
      const row = await ctx.context.internalAdapter.consumeVerificationValue(hash(ctx.body.code));
      if (!row || row.expiresAt.getTime() < Date.now()) throw new APIError("UNAUTHORIZED", { message: "Der Anmeldecode ist abgelaufen. Bitte noch einmal anmelden." });
      const user = await ctx.context.internalAdapter.findUserById(row.value);
      if (!user) throw new APIError("UNAUTHORIZED", { message: "Konto nicht gefunden." });
      // The session hook in auth.ts still refuses blocked accounts here.
      const session = await ctx.context.internalAdapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ ok: true });
    }),
  },
});
