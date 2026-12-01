import { AsyncLocalStorage } from "node:async_hooks";
import { passkey as passkeyPlugin } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { account, passkey, session, user, verification } from "@bibu/db";
import { sysDb } from "./db";
import { appLogin } from "./appLogin";
import { env } from "./env";

export const registration = new AsyncLocalStorage<{ role: "admin" | "user" }>();

export const auth = betterAuth({
  appName: "BibuWork",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.APP_URL,
  basePath: "/api/auth",
  trustedOrigins: [env.APP_URL, ...env.TRUSTED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)],
  database: drizzleAdapter(sysDb, { provider: "pg", schema: { user, session, account, verification, passkey } }),
  // Passkeys are bound to the APP_URL host (rpID), so they work on the public https address.
  plugins: [passkeyPlugin({ rpName: "BibuWork" }), appLogin()],
  emailAndPassword: { enabled: true, autoSignIn: true, minPasswordLength: 8 },
  user: {
    additionalFields: {
      role: { type: "string", input: false, defaultValue: "user" },
      disabled: { type: "boolean", input: false, defaultValue: false },
    },
  },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  databaseHooks: {
    user: {
      create: {
        before: async (u) => {
          const count = await sysDb.$count(user);
          if (count === 0) return { data: { ...u, role: "admin" } };
          const reg = registration.getStore();
          if (!reg) throw new APIError("FORBIDDEN", { message: "Registrierung ist nur mit Einladungslink möglich." });
          return { data: { ...u, role: reg.role } };
        },
      },
    },
    session: {
      create: {
        before: async (s) => {
          const [u] = await sysDb.select({ disabled: user.disabled }).from(user).where(eq(user.id, s.userId));
          if (u?.disabled) throw new APIError("FORBIDDEN", { message: "Dieses Konto ist gesperrt." });
        },
      },
    },
  },
});

export type SessionUser = { id: string; name: string; email: string; role: "admin" | "user" };

export async function sessionUser(headers: Headers): Promise<SessionUser | null> {
  const res = await auth.api.getSession({ headers });
  if (!res) return null;
  const u = res.user as typeof res.user & { role?: string; disabled?: boolean };
  if (u.disabled) return null;
  return { id: u.id, name: u.name, email: u.email, role: u.role === "admin" ? "admin" : "user" };
}
