import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 4010);

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : p?.text ?? "")).join("\n");
  return "";
}

function plan(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const last = messages[messages.length - 1];
  if (!last || last.role === "tool") return { text: "Erledigt." };
  const user = [...messages].reverse().find((m) => m.role === "user");
  const text = textOf(user?.content);
  const match = /(?:^|\n)SHELL:\s*([\s\S]+)$/.exec(text);
  if (match && Array.isArray(body.tools) && body.tools.some((t) => t?.function?.name === "shell")) {
    return { tool: { name: "shell", args: { command: match[1].trim(), timeoutSec: 120 } } };
  }
  return { text: "Mock Antwort." };
}

function chunk(id, model, choice) {
  return `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [choice] })}\n\n`;
}

const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    return res.end("ok");
  }
  if (req.method === "GET" && req.url?.endsWith("/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ object: "list", data: [{ id: "mock", object: "model", owned_by: "e2e" }] }));
  }
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
    res.writeHead(404);
    return res.end();
  }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    const model = body.model ?? "mock";
    const id = `chatcmpl-${Date.now().toString(36)}`;
    const p = plan(body);
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (!body.stream) {
      res.writeHead(200, { "content-type": "application/json" });
      const message = p.tool
        ? { role: "assistant", content: null, tool_calls: [{ id: `call_${id}`, type: "function", function: { name: p.tool.name, arguments: JSON.stringify(p.tool.args) } }] }
        : { role: "assistant", content: p.text };
      return res.end(JSON.stringify({ id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message, finish_reason: p.tool ? "tool_calls" : "stop" }], usage }));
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
});

server.listen(port, "0.0.0.0");
