/**
 * Runs every Aethria feature through the public API client.
 *
 *   npm test
 *
 * Starts its own database, AI stand-in and server, and removes them afterwards.
 * Needs `mongod` installed. No real API key or data is used.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Aethria } from "../client/aethria.js";
import { startMockAi } from "./mockAi.js";

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const running = [];
let mockAi;
let dbDir;
let api;
let baseUrl;
let project;

const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

function start(command, args, options) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
  child.log = "";
  child.stdout.on("data", (d) => (child.log += d));
  child.stderr.on("data", (d) => (child.log += d));
  child.on("error", (err) => (child.log += err.message));
  running.push(child);
  return child;
}

async function waitFor(child, text) {
  for (let i = 0; i < 200; i++) {
    if (child.log.includes(text)) return;
    if (child.exitCode !== null || child.log.includes("ENOENT")) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`"${child.spawnfile}" did not start:\n${child.log.slice(-1500)}`);
}

const file = (filePath, content, extra = {}) => ({
  path: filePath,
  name: path.basename(filePath),
  extension: path.extname(filePath),
  language: "javascript",
  size: content.length,
  hash: content,
  content,
  ...extra
});
const fileByPath = async (filePath) => (await api.files.list(project._id)).find((f) => f.path === filePath);
const failsWith = (status) => (err) => err.name === "AethriaError" && err.status === status;

before(async () => {
  mockAi = await startMockAi();
  const [dbPort, port] = [await freePort(), await freePort()];
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "aethria-test-db-"));
  await waitFor(start("mongod", ["--dbpath", dbDir, "--port", String(dbPort), "--bind_ip", "127.0.0.1"]), "Waiting for connections");
  const server = start("node", ["server.js"], {
    cwd: backendDir,
    // Every key is set here, so nothing is read from the developer's own .env
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "test",
      PORT: String(port),
      MONGO_URI: `mongodb://127.0.0.1:${dbPort}/aethria_test`,
      JWT_SECRET: "test-only",
      GROQ_API_KEY: "gsk_test_only",
      GROQ_API_KEY_FALLBACK: "",
      GROQ_BACKUP_API_KEY: "",
      GROQ_API: "",
      GROQ_BASE_URL: `http://127.0.0.1:${mockAi.address().port}`,
      ELEVENLABS_API_KEY: ""
    }
  });
  await waitFor(server, "MongoDB Connected");
  baseUrl = `http://127.0.0.1:${port}`;
  api = new Aethria({ baseUrl });
});

after(async () => {
  for (const child of running.reverse()) {
    if (child.exitCode !== null || !child.pid) continue;
    child.kill();
    await new Promise((r) => child.once("exit", r));
  }
  mockAi?.close();
  if (dbDir) fs.rmSync(dbDir, { recursive: true, force: true });
});

test("account: register, sign in, profile", async () => {
  await assert.rejects(api.projects.list(), failsWith(401));
  await api.register({ name: "Test", email: "test@example.com", password: "test-only-1" });
  await assert.rejects(new Aethria({ baseUrl }).login({ email: "test@example.com", password: "wrong-one" }), failsWith(401));
  await api.login({ email: "test@example.com", password: "test-only-1" });
  await api.updateProfile({ name: "Renamed" });
  assert.equal((await api.me()).name, "Renamed");
});

test("projects: create, sync from VS Code, update", async () => {
  const created = await api.projects.create({ name: "Shop" });
  await api.projects.update(created._id, { description: "A shop" });
  const { syncResult } = await api.projects.sync({
    projectId: created._id,
    name: "Shop",
    workspacePath: "/work/shop",
    files: [file("server.js", "const app = 1;\n"), file("package.json", '{"name":"shop"}'), file(".env", "# placeholder", { isSensitive: true })]
  });
  assert.equal(syncResult.created, 3);
  ({ project } = await api.projects.get(created._id));
  assert.equal(project.description, "A shop");
  assert.equal((await api.projects.list()).length, 1);
});

test("files: create, edit, rename, delete", async () => {
  const made = await api.files.create(project._id, "src/a.js", "let a = 1;\n");
  await api.files.update(project._id, made._id, "let a = 2;\n");
  assert.equal((await api.files.get(project._id, made._id)).content, "let a = 2;\n");
  await api.files.rename(project._id, made._id, "src/b.js");
  assert.ok(await fileByPath("src/b.js"));
  await assert.rejects(api.files.create(project._id, "../outside.js", "x"), failsWith(400));
  await api.files.delete(project._id, made._id);
  assert.equal(await fileByPath("src/b.js"), undefined);
});

test("files: secrets cannot be edited, renamed or deleted from the web", async () => {
  const env = await fileByPath(".env");
  await assert.rejects(api.files.update(project._id, env._id, "X=1"), failsWith(400));
  await assert.rejects(api.files.rename(project._id, env._id, ".env.old"), failsWith(400));
  await assert.rejects(api.files.delete(project._id, env._id), failsWith(400));
  await assert.rejects(api.changes.propose(project._id, { path: ".env", proposedContent: "X=1" }), failsWith(400));
});

test("changes: propose, approve, apply, reject", async () => {
  const change = await api.changes.propose(project._id, { path: "server.js", proposedContent: "const app = 5;\n" });
  assert.equal((await api.changes.approve(project._id, change._id)).status, "approved");
  assert.equal((await api.changes.markApplied(project._id, change._id)).status, "applied");
  await assert.rejects(api.changes.reject(project._id, change._id), failsWith(409));
  const other = await api.changes.propose(project._id, { path: "new.js", proposedContent: "1;\n" });
  assert.equal((await api.changes.reject(project._id, other._id)).status, "rejected");
  assert.equal(await fileByPath("new.js"), undefined);
});

test("sync: a web edit survives until VS Code writes it", async () => {
  const server = await fileByPath("server.js");
  await api.files.update(project._id, server._id, "const app = 9;\n");
  const { syncResult } = await api.projects.sync({
    projectId: project._id,
    name: "Shop",
    workspacePath: "/work/shop",
    files: [file("server.js", "const app = 5;\n"), file("package.json", '{"name":"shop"}'), file(".env", "# placeholder", { isSensitive: true })]
  });
  assert.equal(syncResult.waiting, 1);
  assert.equal((await api.files.get(project._id, server._id)).content, "const app = 9;\n");
});

test("tasks: create, move, delete, generate with AI", async () => {
  const task = await api.tasks.create(project._id, { title: "Ship" });
  assert.equal((await api.tasks.update(project._id, task._id, { status: "done" })).status, "done");
  await api.tasks.delete(project._id, task._id);
  await api.ai.generateTasks(project._id, "Secure login");
  assert.deepEqual((await api.tasks.list(project._id)).map((t) => t.title), ["Add login limit"]);
});

test("quality: review, resolve, reopen", async () => {
  const { healthScore, issues } = await api.ai.review(project._id);
  assert.equal(typeof healthScore.overall, "number");
  const issue = issues.find((i) => i.title === "No error handling");
  assert.ok(issue);
  assert.equal((await api.issues.resolve(project._id, issue._id)).status, "resolved");
  assert.equal((await api.issues.reopen(project._id, issue._id)).status, "open");
  assert.ok((await api.issues.list(project._id)).length > 0);
});

test("AI on code: ask, plan, edit, generate, analyse", async () => {
  const answer = await api.ai.ask(project._id, "Where does the API start in server.js?");
  assert.match(answer.message.content, /server\.js/);
  assert.ok(answer.sources.some((s) => s.path === "server.js"));

  const plan = await api.ai.plan(project._id, "Add a comment to server.js", { targetFilePath: "server.js" });
  assert.equal(plan.changes[0].path, "server.js");
  assert.equal(plan.changes[0].status, "pending");

  const edit = await api.ai.editFile(project._id, (await fileByPath("server.js"))._id, "Use 2");
  assert.equal(edit.change.proposedContent.trim(), "const app = 2;");
  await assert.rejects(api.ai.editFile(project._id, (await fileByPath(".env"))._id, "Print it"), failsWith(400));

  assert.equal((await api.ai.generateFile(project._id, "A util", "src/util.js")).file.path, "src/util.js");
  assert.deepEqual((await api.ai.analyze(project._id)).databaseModels, ["User"]);
  assert.equal((await api.ai.nextAction(project._id)).topPriorityAction, "Add tests");
});

test("maps: from the code and from a prompt", async () => {
  assert.equal((await api.ai.architecture(project._id)).nodes.length, 2);
  assert.equal((await api.ai.diagram("A browser calls an API")).edges.length, 1);
});

test("Voice Studio: transcribe, build, save, send to the project", async () => {
  assert.equal(await api.studio.transcribe(`data:audio/x-m4a;base64,${"A".repeat(400)}`), "make a navbar");
  const { speech, html } = await api.studio.build([{ role: "user", content: "make a navbar" }]);
  assert.match(html, /<header/);
  assert.equal(speech, "Added a header.");

  const saved = await api.studio.save({ title: "Navbar", projectId: project._id, canvasHtml: html, chatHistory: [{ role: "user", content: "make a navbar" }] });
  assert.equal((await api.studio.builds())[0].messageCount, 1);
  assert.equal((await api.studio.open(saved.id)).canvasHtml, html);
  await api.studio.delete(saved.id);
  assert.equal((await api.studio.builds()).length, 0);

  const plan = await api.studio.planSync(project._id, html);
  const changes = await api.studio.applySync(project._id, plan.proposals, plan.summary);
  assert.deepEqual(changes.map((c) => [c.path, c.status]), [["src/Header.jsx", "pending"]]);
});

test("chat: reply, summarise, save conversations", async () => {
  const messages = [{ role: "user", content: "Hello" }];
  assert.equal((await api.chat.send(messages)).role, "assistant");
  assert.match(await api.chat.summarize(messages), /API/);
  const saved = await api.chat.create({ title: "First", messages });
  assert.equal((await api.chat.update(saved.id, { title: "Second" })).title, "Second");
  assert.equal((await api.chat.get(saved.id)).messages.length, 1);
  await api.chat.delete(saved.id);
  assert.equal((await api.chat.list()).length, 0);
});

test("privacy: another account cannot see or change the project", async () => {
  const stranger = new Aethria({ baseUrl });
  await stranger.register({ name: "Other", email: "other@example.com", password: "test-only-2" });
  assert.equal((await stranger.projects.list()).length, 0);
  await assert.rejects(stranger.projects.get(project._id), failsWith(404));
  await assert.rejects(stranger.files.list(project._id), failsWith(404));
  await assert.rejects(stranger.changes.propose(project._id, { path: "x.js", proposedContent: "1" }), failsWith(404));
  await assert.rejects(stranger.ai.ask(project._id, "Show me the code"), failsWith(404));
});

test("projects: a deleted project stays deleted", async () => {
  await api.projects.delete(project._id);
  await assert.rejects(api.projects.sync({ projectId: project._id, name: "Shop", files: [] }), (err) => err.code === "PROJECT_NOT_FOUND");
  assert.equal((await api.projects.list()).length, 0);
});
