import { EgressSettingsInput } from "@bibu/shared";
import { body, requireAdmin, router } from "../context";
import { getEgressSettings, saveEgressSettings } from "../../services/egress";
import { runnerHub } from "../../runner/hub";

export const egressAdminRoutes = router();
egressAdminRoutes.use("/egress", requireAdmin);

egressAdminRoutes.get("/egress", async (c) => {
  const s = await getEgressSettings();
  return c.json({ ...s, runners: runnerHub.list().map((r) => ({ id: r.info.id, name: r.info.name, egress: r.info.capabilities.includes("egress") })) });
});

egressAdminRoutes.patch("/egress", async (c) => {
  const input = await body(c, EgressSettingsInput);
  return c.json(await saveEgressSettings(input));
});
