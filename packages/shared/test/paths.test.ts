import { describe, expect, it } from "vitest";
import { normalizeRelPath, stripWorkspacePrefix, workspaceFor } from "@bibu/shared";

describe("normalizeRelPath", () => {
  it("entfernt Punkte und doppelte Trenner", () => {
    expect(normalizeRelPath("./a//b/./c.txt")).toBe("a/b/c.txt");
    expect(normalizeRelPath(String.raw`a\b\c`)).toBe("a/b/c");
  });
  it("erlaubt Rücksprünge innerhalb des Arbeitsbereichs", () => {
    expect(normalizeRelPath("a/b/../c")).toBe("a/c");
  });
  it("verweigert Pfade, die den Arbeitsbereich verlassen", () => {
    expect(() => normalizeRelPath("../etc/passwd")).toThrow();
    expect(() => normalizeRelPath("a/../../b")).toThrow();
    expect(() => normalizeRelPath(String.raw`..\..\windows`)).toThrow();
  });
  it("macht absolute Pfade relativ", () => {
    expect(normalizeRelPath("/etc/passwd")).toBe("etc/passwd");
    expect(normalizeRelPath(stripWorkspacePrefix("/workspace/notizen/a.md"))).toBe("notizen/a.md");
  });
});

describe("workspaceFor", () => {
  it("trennt Projekt- und Threadordner pro Nutzer", () => {
    expect(workspaceFor("u1", { id: "t1", projectId: null })).toBe("users/u1/threads/t1");
    expect(workspaceFor("u1", { id: "t1", projectId: "p1" })).toBe("users/u1/projects/p1");
  });
});
