// Triangle LLM desktop app (Electron). Everything runs on this computer: the app downloads a GGUF model
// once into its own data folder and answers with llama.cpp (node-llama-cpp, MIT). No account, no server,
// no AI keys. The renderer is sandboxed and only reaches the main process through preload.cjs.
import { app, BrowserWindow, ipcMain, shell } from "electron";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { deviceModels, OPEN_MODEL_CREDITS, safeFileName, systemPrompt } from "./models.js";

const here = dirname(fileURLToPath(import.meta.url));
const config = (() => {
  try { return JSON.parse(readFileSync(join(here, "config.json"), "utf8")); } catch { return {}; }
})();
const MODELS = deviceModels(config);
const modelsDir = () => {
  const d = join(app.getPath("userData"), "models");
  mkdirSync(d, { recursive: true });
  return d;
};
const modelPath = (m) => join(modelsDir(), safeFileName(m.fileName));
const findModel = (id) => {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error("Unknown model");
  return m;
};
const isDownloaded = (m) => {
  const p = modelPath(m);
  if (!existsSync(p)) return false;
  return m.bytes ? statSync(p).size === m.bytes : statSync(p).size > 1_000_000;
};

let win;
let downloadAbort = null;
let chatAbort = null;
let llamaState = { llama: null, model: null, modelId: null, context: null, session: null };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

async function download(id) {
  const m = findModel(id);
  if (downloadAbort) throw new Error("A download is already running");
  const final = modelPath(m);
  const part = final + ".part";
  downloadAbort = new AbortController();
  try {
    const res = await fetch(m.url, { signal: downloadAbort.signal, redirect: "follow" });
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
    const total = Number(res.headers.get("content-length")) || m.bytes || 0;
    let done = 0;
    let last = 0;
    const body = Readable.fromWeb(res.body);
    body.on("data", (chunk) => {
      done += chunk.length;
      const now = Date.now();
      if (now - last > 250) { last = now; send("download-progress", { id, done, total }); }
    });
    await pipeline(body, createWriteStream(part));
    if (m.bytes && statSync(part).size !== m.bytes) throw new Error("Download was incomplete; please try again");
    renameSync(part, final);
    send("download-progress", { id, done: total || done, total: total || done });
    return true;
  } catch (e) {
    try { unlinkSync(part); } catch { /* nothing to remove */ }
    throw e;
  } finally {
    downloadAbort = null;
  }
}

async function unload() {
  const s = llamaState;
  llamaState = { llama: s.llama, model: null, modelId: null, context: null, session: null };
  await s.context?.dispose?.();
  await s.model?.dispose?.();
}

async function load(id) {
  const m = findModel(id);
  if (!isDownloaded(m)) throw new Error("Download the model first");
  if (llamaState.modelId === id && llamaState.session) return { gpu: llamaState.llama?.gpu || false };
  await unload();
  const { getLlama, LlamaChatSession } = await import("node-llama-cpp");
  const llama = llamaState.llama || (await getLlama());
  const model = await llama.loadModel({ modelPath: modelPath(m) });
  const context = await model.createContext({ contextSize: { max: 8192 } });
  const session = new LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: systemPrompt(m) });
  llamaState = { llama, model, modelId: id, context, session };
  return { gpu: llama.gpu || false };
}

async function chat(text) {
  const s = llamaState.session;
  if (!s) throw new Error("Load a model first");
  if (typeof text !== "string" || !text.trim()) throw new Error("Type a message first");
  chatAbort = new AbortController();
  try {
    const answer = await s.prompt(text.slice(0, 20000), {
      signal: chatAbort.signal,
      stopOnAbortSignal: true,
      // Qwen3 "thinking" is switched off so answers start straight away on modest computers.
      budgets: { thoughtTokens: 0 },
      onTextChunk: (chunk) => send("chat-chunk", chunk),
    });
    return answer;
  } finally {
    chatAbort = null;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1000,
    height: 760,
    minWidth: 380,
    minHeight: 500,
    title: "Triangle LLM",
    icon: join(here, "build", "icon.png"),
    backgroundColor: "#080a0c",
    webPreferences: {
      preload: join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.removeMenu();
  // Links open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(join(here, "renderer", "index.html"));
}

ipcMain.handle("models", () =>
  MODELS.map((m) => ({ ...m, downloaded: isDownloaded(m), loaded: llamaState.modelId === m.id })));
ipcMain.handle("download", (_e, id) => download(id));
ipcMain.handle("cancel-download", () => { downloadAbort?.abort(); return true; });
ipcMain.handle("remove", async (_e, id) => {
  const m = findModel(id);
  if (llamaState.modelId === id) await unload();
  try { unlinkSync(modelPath(m)); } catch { /* already gone */ }
  return true;
});
ipcMain.handle("load", (_e, id) => load(id));
ipcMain.handle("chat", (_e, text) => chat(text));
ipcMain.handle("stop", () => { chatAbort?.abort(); return true; });
ipcMain.handle("new-chat", async () => {
  const s = llamaState.session;
  if (s) s.resetChatHistory?.();
  return true;
});
ipcMain.handle("info", () => ({ version: app.getVersion(), webUrl: config.webUrl || "https://triangleos.com/models", credits: OPEN_MODEL_CREDITS }));

app.whenReady().then(createWindow);
app.on("window-all-closed", async () => {
  downloadAbort?.abort();
  await unload().catch(() => {});
  app.quit();
});
