import { router, notFound } from "../context";
import { fileHeaders, getFile, toFileDTO } from "../../services/files";
import { storeForRoot } from "../../services/store";

export const fileRoutes = router();

fileRoutes.get("/:id/meta", async (c) => {
  const f = await getFile(c.get("user").id, c.req.param("id"));
  if (!f) notFound("Datei");
  return c.json(toFileDTO(f));
});

fileRoutes.get("/:id", async (c) => {
  const f = await getFile(c.get("user").id, c.req.param("id"));
  if (!f) notFound("Datei");
  const store = await storeForRoot(c.get("user").id, f.root);
  const data = await store.read(f.path).catch(() => null);
  if (!data) notFound("Datei");
  const download = c.req.query("download") === "1";
  return new Response(new Uint8Array(data), { headers: fileHeaders(f.name, f.mediaType, data.length, download) });
});
