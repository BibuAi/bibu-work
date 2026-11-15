import { stat, readFile } from "node:fs/promises";
import { router, notFound } from "../context";
import { absPath, fileHeaders, getFile, toFileDTO } from "../../services/files";

export const fileRoutes = router();

fileRoutes.get("/:id/meta", async (c) => {
  const f = await getFile(c.get("user").id, c.req.param("id"));
  if (!f) notFound("Datei");
  return c.json(toFileDTO(f));
});

fileRoutes.get("/:id", async (c) => {
  const f = await getFile(c.get("user").id, c.req.param("id"));
  if (!f) notFound("Datei");
  const file = absPath(f.root, f.path);
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) notFound("Datei");
  const download = c.req.query("download") === "1";
  return new Response(await readFile(file), {
    headers: fileHeaders(f.name, f.mediaType, st.size, download),
  });
});
