import { skillRoutes } from "./routes/skills";
import { marketRoutes } from "./routes/market";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { auth } from "../auth";
import { log } from "../log";
import { sysSql } from "../db";
import { runnerHub } from "../runner/hub";
import { requireAdmin, requireUser, type AppEnv } from "./context";
import { authRoutes } from "./routes/auth";
import { threadRoutes } from "./routes/threads";
import { projectRoutes } from "./routes/projects";
import { fileRoutes } from "./routes/files";
import { automationRoutes, hookRoutes, workflowRoutes } from "./routes/automations";
import { mcpRoutes, pluginRoutes } from "./routes/extensions";
import { userRoutes } from "./routes/user";
import { adminRoutes } from "./routes/admin";
import { adminSafetyRoutes, safetyRoutes } from "./routes/safety";
import { KillSwitchError } from "../services/killswitch";
import { ScreenForbiddenError } from "../services/screen";
import { egressAdminRoutes } from "./routes/egress";
import { runnerAdminRoutes } from "./routes/runners";

export function createApp() {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    if (err instanceof KillSwitchError) return c.json({ error: err.message, killSwitch: true }, 423);
    if (err instanceof ScreenForbiddenError) return c.json({ error: err.message }, 403);
    log.error({ err }, "Anfrage fehlgeschlagen");
    return c.json({ error: err instanceof Error ? err.message : "Interner Fehler" }, 500);
  });

  app.get("/health", async (c) => {
    await sysSql`select 1`;
    return c.json({ ok: true, runners: runnerHub.list().length });
  });
  app.get("/api/health", async (c) => {
    await sysSql`select 1`;
    return c.json({ ok: true, runners: runnerHub.list().length });
  });

  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", authRoutes);
  app.route("/api/hooks", hookRoutes);

  const authed = new Hono<AppEnv>();
  authed.use("*", requireUser);
  authed.route("/threads", threadRoutes);
  authed.route("/projects", projectRoutes);
  authed.route("/bots", projectRoutes);
  authed.route("/files", fileRoutes);
  authed.route("/workflows", workflowRoutes);
  authed.route("/automations", automationRoutes);
  authed.route("/mcp", mcpRoutes);
  authed.route("/plugins", pluginRoutes);
  authed.route("/skills", skillRoutes);
  authed.route("/market", marketRoutes);
  const admin = new Hono<AppEnv>();
  admin.use("*", requireAdmin);
  admin.route("/", adminRoutes);
  authed.route("/admin", admin);
  authed.route("/admin", adminSafetyRoutes);
  authed.route("/admin", egressAdminRoutes);
  authed.route("/admin", runnerAdminRoutes);
  authed.route("/", safetyRoutes);
  authed.route("/", userRoutes);
  app.route("/api", authed);

  app.notFound((c) => c.json({ error: "Nicht gefunden" }, 404));
  return app;
}
