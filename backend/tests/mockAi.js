import http from "http";

/** Stands in for Groq. Each reply matches the JSON shape that the real prompt asks for. */
const PLAN = (path, content) => ({ planTitle: "Small edit", planSteps: ["Edit"], summary: "Adds a comment.", proposals: [{ path, type: "update", description: "Adds a comment", proposedContent: content }] });

function reply(messages) {
  const text = messages.map((m) => m.content).join("\n");
  const json = (value) => JSON.stringify(value);

  if (text.includes("===SPEECH===")) return '===SPEECH===\nAdded a header.\n===HTML===\n<header class="p-4"><b>Northwind</b></header>';
  if (text.includes("INTEGRATION PLANNING")) return json({ workspaceType: "react", summary: "Adds a header.", proposals: [{ path: "src/Header.jsx", type: "create", proposedContent: "export default () => <header>Northwind</header>;\n" }] });
  if (text.includes('"planTitle"')) return json(PLAN("server.js", "// reviewed\nconst app = 1;\n"));
  if (text.includes('"nodes"')) return json({ title: "Map", nodes: [{ id: "a", type: "circleNode", label: "Browser" }, { id: "b", type: "archNode", label: "API" }], edges: [{ source: "a", target: "b", label: "GET" }] });
  if (text.includes('"topPriorityAction"')) return json({ topPriorityAction: "Add tests", suggestedSteps: ["Start"] });
  if (text.includes('"tasks"')) return json({ tasks: [{ title: "Add login limit", priority: "high" }] });
  if (text.includes("code reviewer")) return json({ issues: [{ path: "server.js", line: 1, title: "No error handling", description: "Crashes", severity: "high", type: "architecture" }], recommendations: [] });
  if (text.includes('"filePath"')) return json({ filePath: "src/util.js", code: "export const x = 1;\n", explanation: "Util" });
  if (text.includes('"diffSummary"')) return json({ code: "const app = 2;\n", explanation: "Changes the value", diffSummary: "1 to 2" });
  if (text.includes('"potentialBugs"') || text.includes('"databaseModels"')) return json({ summary: "A small API", databaseModels: ["User"], potentialBugs: ["None"] });
  if (text.includes("executive summarizer")) return "- Discussed the API";
  return "The API starts in `server.js:1`.";
}

export function startMockAi() {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url.includes("transcriptions")) return res.end('{"text":"make a navbar"}');
      const { messages, model } = JSON.parse(body);
      res.end(JSON.stringify({ id: "mock", object: "chat.completion", model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: reply(messages) } }], usage: {} }));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}
