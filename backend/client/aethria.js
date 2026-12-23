/**
 * Aethria code API client. Runs in Node 20+ and in the browser, with no dependencies.
 *
 *   const aethria = new Aethria({ baseUrl: "http://localhost:5000" });
 *   await aethria.login({ email, password });
 *   const project = await aethria.projects.create({ name: "Shop" });
 *   const { message, sources } = await aethria.ai.ask(project._id, "Where does the API start?");
 *
 * Edits never go straight to disk. They become changes, and the VS Code
 * extension writes them once they are approved.
 */

export class AethriaError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = "AethriaError";
    this.status = status;
    this.code = body?.code;
  }
}

export class Aethria {
  constructor({ baseUrl = "http://localhost:5000", token = null } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;

    const get = (path) => this.request("GET", path);
    const post = (path, body = {}) => this.request("POST", path, body);
    const patch = (path, body = {}) => this.request("PATCH", path, body);
    const put = (path, body = {}) => this.request("PUT", path, body);
    const del = (path) => this.request("DELETE", path);
    const pick = (key) => (data) => data[key];
    const at = (projectId, rest = "") => `/api/projects/${projectId}${rest}`;

    this.projects = {
      list: () => get("/api/projects").then(pick("projects")),
      create: (details) => post("/api/projects", details).then(pick("project")),
      /** { project, tasks, issues } */
      get: (id) => get(at(id)),
      update: (id, details) => patch(at(id), details).then(pick("project")),
      delete: (id) => del(at(id)),
      /** What the VS Code extension sends: { name, workspacePath, projectId, files }. Returns { project, syncResult } */
      sync: (snapshot) => post("/api/projects/sync", snapshot)
    };

    this.files = {
      list: (id) => get(at(id, "/files")).then(pick("files")),
      get: (id, fileId) => get(at(id, `/files/${fileId}`)).then(pick("file")),
      create: (id, filePath, content = "") => post(at(id, "/files"), { filePath, content }).then(pick("file")),
      update: (id, fileId, content) => put(at(id, `/files/${fileId}`), { content }).then(pick("file")),
      rename: (id, fileId, newPath) => patch(at(id, `/files/${fileId}/rename`), { newPath }).then(pick("file")),
      delete: (id, fileId) => del(at(id, `/files/${fileId}`))
    };

    const setStatus = (status) => (id, changeId) => patch(at(id, `/changes/${changeId}`), { status }).then(pick("change"));
    this.changes = {
      list: (id, status) => get(at(id, `/changes${status ? `?status=${status}` : ""}`)).then(pick("changes")),
      /** { path, proposedContent, type?, description? } */
      propose: (id, change) => post(at(id, "/changes"), change).then(pick("change")),
      approve: setStatus("approved"),
      reject: setStatus("rejected"),
      /** Only the VS Code side should call this, after writing the file */
      markApplied: setStatus("applied")
    };

    this.tasks = {
      list: (id) => get(at(id, "/tasks")).then(pick("tasks")),
      create: (id, task) => post(at(id, "/tasks"), task).then(pick("task")),
      update: (id, taskId, updates) => patch(at(id, `/tasks/${taskId}`), updates).then(pick("task")),
      delete: (id, taskId) => del(at(id, `/tasks/${taskId}`))
    };

    this.issues = {
      list: (id) => get(at(id, "/issues")).then(pick("issues")),
      resolve: (id, issueId) => patch(at(id, `/issues/${issueId}/resolve`)).then(pick("issue")),
      reopen: (id, issueId) => patch(at(id, `/issues/${issueId}/resolve`), { status: "open" }).then(pick("issue"))
    };

    this.ai = {
      /** Answers from the project's own files: { message, sources } */
      ask: (id, prompt, { activeFilePath } = {}) => post(at(id, "/ai/chat"), { prompt, activeFilePath }),
      /** Plans edits across files and queues them: { planTitle, summary, changes, skipped } */
      plan: (id, prompt, { targetFilePath } = {}) => post(at(id, "/ai/plan-and-propose"), { prompt, targetFilePath }),
      editFile: (id, fileId, prompt) => post(at(id, "/ai/edit-file"), { fileId, prompt }),
      generateFile: (id, prompt, targetPath) => post(at(id, "/ai/generate-file"), { prompt, targetPath }),
      /** Quality check: { healthScore, issues, recommendations } */
      review: (id) => post(at(id, "/ai/review")),
      analyze: (id) => post(at(id, "/ai/analyze")).then(pick("analysis")),
      nextAction: (id) => get(at(id, "/ai/next-action")).then(pick("plan")),
      generateTasks: (id, prompt) => post(at(id, "/ai/generate-tasks"), { prompt }).then(pick("tasks")),
      architecture: (id) => get(at(id, "/ai/architecture-graph")).then(pick("architecture")),
      diagram: (prompt, current) => post("/api/diagram/generate", { prompt, current }).then(pick("diagram"))
    };

    this.studio = {
      /** Builds or edits a page from a conversation: { speech, html } */
      build: (messages, currentHtml = "") => post("/api/chat/builder", { messages, currentHtml }),
      planSync: (id, canvasHtml, customInstruction = "") => post(at(id, "/ai/plan-voice-canvas-sync"), { canvasHtml, customInstruction }),
      applySync: (id, proposals, summary) => post(at(id, "/ai/apply-voice-canvas-sync"), { proposals, summary }).then(pick("changes")),
      builds: () => get("/api/voice-studio/sessions").then(pick("sessions")),
      save: (build) => post("/api/voice-studio/sessions", build).then(pick("session")),
      open: (buildId) => get(`/api/voice-studio/sessions/${buildId}`).then(pick("session")),
      delete: (buildId) => del(`/api/voice-studio/sessions/${buildId}`),
      transcribe: (audioBase64, format = "m4a") => post("/api/chat/transcribe", { audioBase64, format }).then(pick("text"))
    };

    // Stored messages need an id
    const withIds = ({ messages, ...rest }) => ({ ...rest, ...(messages && { messages: messages.map((m) => ({ id: crypto.randomUUID(), ...m })) }) });
    this.chat = {
      send: (messages, options = {}) => post("/api/chat", { messages, ...options }).then(pick("message")),
      summarize: (messages) => post("/api/chat/summarize", { messages }).then(pick("summary")),
      list: () => get("/api/conversations").then(pick("conversations")),
      get: (id) => get(`/api/conversations/${id}`).then(pick("conversation")),
      create: (conversation) => post("/api/conversations", withIds(conversation)).then(pick("conversation")),
      update: (id, updates) => put(`/api/conversations/${id}`, withIds(updates)).then(pick("conversation")),
      delete: (id) => del(`/api/conversations/${id}`)
    };
  }

  async request(method, path, body) {
    const response = await fetch(this.baseUrl + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new AethriaError(data?.error || `Request failed (${response.status})`, response.status, data);
    return data;
  }

  async #signIn(path, details) {
    const { user, token } = await this.request("POST", path, details);
    this.token = token;
    return user;
  }

  register(details) {
    return this.#signIn("/api/auth/register", details);
  }

  login(details) {
    return this.#signIn("/api/auth/login", details);
  }

  me() {
    return this.request("GET", "/api/auth/me").then((data) => data.user);
  }

  updateProfile(updates) {
    return this.request("PUT", "/api/auth/profile", updates).then((data) => data.user);
  }
}
