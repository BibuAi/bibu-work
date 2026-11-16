import { describe, expect, it } from "vitest";
import { compareThreads } from "../src/api";

describe("Reihenfolge der Threads", () => {
  it("neue Threads oben, danach die gezogene Reihenfolge", () => {
    const t = (id: string, sortOrder: number | null, at: string) => ({ id, sortOrder, lastActivityAt: at });
    const list = [t("a", 1, "2026-01-01"), t("neu", null, "2026-03-01"), t("b", 0, "2026-01-02"), t("alt", null, "2026-02-01"), t("c", 2, "2026-05-01")];
    expect([...list].sort(compareThreads).map((x) => x.id)).toEqual(["neu", "alt", "b", "a", "c"]);
  });
});
