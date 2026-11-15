import { and, eq, gt, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { invitations, user } from "@bibu/db";
import { RegisterInput } from "@bibu/shared";
import { sysDb as db } from "../../db";
import { auth, registration } from "../../auth";
import { body, router } from "../context";
import { ensureUserSettings } from "../../services/settings";

export const authRoutes = router();

authRoutes.get("/setup", async (c) => {
  const count = await db.$count(user);
  return c.json({ needsSetup: count === 0 });
});

authRoutes.get("/invite/:token", async (c) => {
  const [inv] = await db
    .select()
    .from(invitations)
    .where(and(eq(invitations.token, c.req.param("token")), isNull(invitations.usedAt), gt(invitations.expiresAt, new Date())));
  return c.json(inv ? { valid: true, email: inv.email, role: inv.role } : { valid: false, email: null, role: null });
});

authRoutes.post("/register", async (c) => {
  const input = await body(c, RegisterInput);
  const count = await db.$count(user);
  let role: "admin" | "user" = "admin";
  let inviteId: string | null = null;
  if (count > 0) {
    if (!input.inviteToken) throw new HTTPException(403, { message: "Registrierung ist nur mit Einladungslink möglich." });
    const [inv] = await db
      .select()
      .from(invitations)
      .where(and(eq(invitations.token, input.inviteToken), isNull(invitations.usedAt), gt(invitations.expiresAt, new Date())));
    if (!inv) throw new HTTPException(403, { message: "Der Einladungslink ist ungültig oder abgelaufen." });
    if (inv.email && inv.email.toLowerCase() !== input.email.toLowerCase()) {
      throw new HTTPException(403, { message: `Diese Einladung gilt für ${inv.email}.` });
    }
    role = inv.role === "admin" ? "admin" : "user";
    inviteId = inv.id;
  }
  const res = await registration.run({ role }, () =>
    auth.api.signUpEmail({ body: { name: input.name, email: input.email, password: input.password }, headers: c.req.raw.headers, asResponse: true }),
  );
  if (res.ok) {
    const [created] = await db.select({ id: user.id }).from(user).where(eq(user.email, input.email.toLowerCase()));
    if (created) {
      await ensureUserSettings(created.id);
      if (inviteId) await db.update(invitations).set({ usedAt: new Date(), usedByUserId: created.id }).where(eq(invitations.id, inviteId));
    }
  }
  return res;
});
