import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 4010);
const seen = { llm: [], firecrawl: [] };

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : (p?.text ?? ""))).join("\n");
  return "";
}

function offered(body, name) {
  return Array.isArray(body.tools) && body.tools.some((t) => t?.function?.name === name);
}

function plan(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const last = messages[messages.length - 1];
  if (!last) return { text: "Mock Antwort." };
  if (last.role === "tool") return { text: `Zusammenfassung: ${textOf(last.content).replace(/\s+/g, " ").slice(0, 300)}` };
  const user = [...messages].reverse().find((m) => m.role === "user");
  const text = textOf(user?.content);
  const shell = /(?:^|\n)SHELL:\s*([\s\S]+)$/.exec(text);
  if (shell && offered(body, "shell")) return { tool: { name: "shell", args: { command: shell[1].trim(), timeoutSec: 120 } } };
  const screen = /(?:^|\n)SCREEN:\s*(\{[^\n]*\})/.exec(text);
  if (screen && offered(body, "screen")) return { tool: { name: "screen", args: JSON.parse(screen[1]) } };
  const web = /(?:^|\n)WEB:\s*([^\n]+)/.exec(text);
  if (web && offered(body, "web_search")) return { tool: { name: "web_search", args: { query: web[1].trim(), limit: 3 } } };
  const mail = /MAIL:\s*([^|\n]+)\|\s*([^\n]+)/.exec(text);
  if (mail && offered(body, "send_email")) {
    const results = messages
      .filter((m) => m.role === "user")
      .map((m) => textOf(m.content))
      .filter((t) => t.startsWith("Ergebnis von Schritt"))
      .join("\n\n");
    return { tool: { name: "send_email", args: { to: mail[1].trim(), subject: mail[2].trim(), text: `Bericht\n\n${results}` } } };
  }
  return { text: "Mock Antwort." };
}

function chunk(id, model, choice) {
  return `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [choice] })}\n\n`;
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

const server = createServer(async (req, res) => {
  const url = req.url ?? "";
  if (req.method === "GET" && url === "/health") return json(res, 200, { ok: true });
  if (req.method === "GET" && url === "/debug/requests") return json(res, 200, seen);
  if (req.method === "GET" && url.endsWith("/models")) return json(res, 200, { object: "list", data: [{ id: "mock", object: "model", owned_by: "e2e" }] });
  if (req.method === "POST" && url === "/v1/search") {
    const body = await readBody(req);
    seen.firecrawl.push({ path: url, body });
    return json(res, 200, {
      success: true,
      data: [
        { url: "https://example.com/nebenkosten-2025", title: "Nebenkosten 2025: Durchschnitt 2,51 Euro pro Quadratmeter", description: "Betriebskostenspiegel" },
        { url: "https://example.com/heizkosten", title: "Heizkosten steigen um 8 Prozent", description: "Vergleich" },
      ],
    });
  }
  if (req.method === "POST" && url === "/v1/scrape") {
    const body = await readBody(req);
    seen.firecrawl.push({ path: url, body });
    return json(res, 200, { success: true, data: { markdown: "# Beispiel\nInhalt", metadata: { title: "Beispiel", sourceURL: body.url, statusCode: 200 } } });
  }
  if (req.method !== "POST" || !url.endsWith("/chat/completions")) {
    res.writeHead(404);
    return res.end();
  }
  const body = await readBody(req);
  seen.llm.push(body);
  const model = body.model ?? "mock";
  const id = `chatcmpl-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const p = plan(body);
  const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
  if (!body.stream) {
    const message = p.tool
      ? { role: "assistant", content: null, tool_calls: [{ id: `call_${id}`, type: "function", function: { name: p.tool.name, arguments: JSON.stringify(p.tool.args) } }] }
      : { role: "assistant", content: p.text };
    return json(res, 200, { id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message, finish_reason: p.tool ? "tool_calls" : "stop" }], usage });
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  res.write(chunk(id, model, { index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }));
  if (p.tool) {
    res.write(chunk(id, model, { index: 0, delta: { tool_calls: [{ index: 0, id: `call_${id}`, type: "function", function: { name: p.tool.name, arguments: JSON.stringify(p.tool.args) } }] }, finish_reason: null }));
    res.write(chunk(id, model, { index: 0, delta: {}, finish_reason: "tool_calls" }));
  } else {
    res.write(chunk(id, model, { index: 0, delta: { content: p.text }, finish_reason: null }));
    res.write(chunk(id, model, { index: 0, delta: {}, finish_reason: "stop" }));
  }
  res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [], usage })}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
});

server.listen(port, "0.0.0.0");
