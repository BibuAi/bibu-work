import { describe, expect, it } from "vitest";
import { fetchImage, githubOwner, mcpLogoCandidates } from "../src/services/market-logos";

describe("Marktplatz Logos", () => {
  it("liest den GitHub Besitzer aus Repository Links", () => {
    expect(githubOwner("https://github.com/makenotion/notion-mcp-server")).toBe("makenotion");
    expect(githubOwner("https://gitlab.com/x/y")).toBeNull();
    expect(githubOwner(null)).toBeNull();
  });

  it("sucht Icon, GitHub Organisation und Website in dieser Reihenfolge", () => {
    expect(mcpLogoCandidates({ name: "com.notion/mcp", icon: "https://example.com/i.png", repository: "https://github.com/makenotion/x", website: null })).toHaveLength(3);
    expect(mcpLogoCandidates({ name: "io.github.upstash/context7", icon: null, repository: null, website: null })).toHaveLength(1);
    expect(mcpLogoCandidates({ name: "foo/bar", icon: null, repository: null, website: null })).toHaveLength(0);
  });

  it("lädt keine Bilder von privaten oder unverschlüsselten Adressen", async () => {
    expect(await fetchImage("http://example.com/logo.png")).toBeNull();
    expect(await fetchImage("https://127.0.0.1/logo.png")).toBeNull();
    expect(await fetchImage("https://192.168.1.10/logo.png")).toBeNull();
    expect(await fetchImage("https://bibu.local/logo.png")).toBeNull();
    expect(await fetchImage("https://user:pw@example.com/logo.png")).toBeNull();
  });
});
