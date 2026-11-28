import { cachedLogo, firstLogo, githubOwnerLogo, mcpLogoCandidates, type Logo } from "../../services/market-logos";
import { registryServer } from "../../services/mcp-registry";
import { router } from "../context";

export const marketRoutes = router();

function send(logo: Logo | null): Response {
  if (!logo) return new Response(null, { status: 404, headers: { "cache-control": "private, max-age=3600" } });
  return new Response(new Uint8Array(logo.body), {
    headers: {
      "content-type": logo.type,
      "cache-control": "private, max-age=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}

marketRoutes.get("/logo/gh/:owner", async (c) => send(await githubOwnerLogo(c.req.param("owner"))));

marketRoutes.get("/logo/mcp", async (c) => {
  const name = c.req.query("name") ?? "";
  if (!/^[A-Za-z0-9._-]{1,120}\/[A-Za-z0-9._-]{1,120}$/.test(name)) return send(null);
  const logo = await cachedLogo(`mcp:${name.toLowerCase()}`, async () => {
    const entry = await registryServer(name);
    return firstLogo(mcpLogoCandidates(entry));
  });
  return send(logo);
});
