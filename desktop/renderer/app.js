// Page logic. Talks to the app only through window.triangle (preload.cjs).
const $ = (id) => document.getElementById(id);
const api = window.triangle;
let busy = false;
let current = null; // the bot bubble being written
let progressFor = {}; // model id -> <progress>

function bubble(kind, text) {
  const div = document.createElement("div");
  div.className = `msg ${kind}`;
  div.textContent = text;
  $("chat").appendChild(div);
  $("chat").scrollTop = $("chat").scrollHeight;
  return div;
}

function status(text) { $("status").textContent = text; }

function setChatEnabled(on) {
  $("input").disabled = !on;
  $("send").disabled = !on;
  $("input").placeholder = on ? "Message Triangle LLM (Enter to send, Shift+Enter for a new line)" : "Load a model to start";
}

function mb(n) { return n ? `${Math.round(n / 1_000_000)} MB` : ""; }

async function renderModels() {
  const list = await api.models();
  const ul = $("model-list");
  ul.replaceChildren();
  progressFor = {};
  for (const m of list) {
    const li = document.createElement("li");
    const left = document.createElement("div");
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = `${m.name}${m.approxMb ? ` · ${m.approxMb >= 1000 ? (m.approxMb / 1000).toFixed(1) + " GB" : m.approxMb + " MB"}` : ""}`;
    const note = document.createElement("div");
    note.className = "note";
    note.textContent = m.note;
    left.append(name, note);
    const btns = document.createElement("div");
    btns.className = "btns";
    if (m.downloaded) {
      const use = document.createElement("button");
      use.textContent = m.loaded ? "In use" : "Use";
      use.disabled = m.loaded || busy;
      use.onclick = () => loadModel(m);
      const del = document.createElement("button");
      del.className = "ghost";
      del.textContent = "Remove";
      del.disabled = busy;
      del.onclick = async () => { await api.remove(m.id); if (m.loaded) setChatEnabled(false); status("Model removed."); renderModels(); };
      btns.append(use, del);
    } else {
      const dl = document.createElement("button");
      dl.textContent = "Download";
      dl.disabled = busy;
      dl.onclick = () => downloadModel(m);
      btns.append(dl);
    }
    li.append(left, btns);
    ul.appendChild(li);
    progressFor[m.id] = btns;
  }
}

async function downloadModel(m) {
  busy = true;
  await renderModels();
  const box = progressFor[m.id];
  const bar = document.createElement("progress");
  const cancel = document.createElement("button");
  cancel.className = "ghost";
  cancel.textContent = "Cancel";
  cancel.onclick = () => api.cancelDownload();
  box.replaceChildren(bar, cancel);
  status(`Downloading ${m.name}...`);
  try {
    await api.download(m.id);
    status(`${m.name} downloaded.`);
    busy = false;
    await renderModels();
    await loadModel(m);
  } catch (e) {
    busy = false;
    status(String(e?.message || e).includes("abort") ? "Download cancelled." : `Download failed: ${e?.message || e}`);
    renderModels();
  }
}

api.onProgress(({ id, done, total }) => {
  const bar = progressFor[id]?.querySelector("progress");
  if (bar && total) { bar.max = total; bar.value = done; }
  status(`Downloading... ${mb(done)}${total ? ` of ${mb(total)}` : ""}`);
});

async function loadModel(m) {
  busy = true;
  setChatEnabled(false);
  status("Starting...");
  try {
    const { gpu } = await api.load(m.id);
    status(`Ready${gpu ? ` (using your ${gpu} graphics)` : " (using the processor)"}.`);
    setChatEnabled(true);
    $("models").classList.add("collapsed");
    $("input").focus();
  } catch (e) {
    status(`Couldn't load it: ${e?.message || e}`);
  }
  busy = false;
  renderModels();
}

api.onChunk((c) => {
  if (!current) return;
  current.textContent += c;
  $("chat").scrollTop = $("chat").scrollHeight;
});

$("composer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("input").value.trim();
  if (!text || busy) return;
  $("input").value = "";
  bubble("user", text);
  current = bubble("bot", "");
  busy = true;
  $("send").disabled = true;
  $("stop").hidden = false;
  try {
    const answer = await api.chat(text);
    if (!current.textContent.trim()) current.textContent = answer || "(no answer)";
  } catch (err) {
    bubble("err", `Something went wrong: ${err?.message || err}`);
  }
  current = null;
  busy = false;
  $("send").disabled = false;
  $("stop").hidden = true;
  $("input").focus();
});

$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("composer").requestSubmit(); }
});
$("stop").onclick = () => api.stop();
$("new-chat").onclick = async () => { await api.newChat(); $("chat").replaceChildren(); };
$("toggle-models").onclick = () => $("models").classList.toggle("collapsed");

(async () => {
  const info = await api.info();
  $("credits").textContent = info.credits;
  $("web-link").href = info.webUrl;
  $("web-link").textContent = info.webUrl.replace(/^https:\/\//, "");
  await renderModels();
  const list = await api.models();
  const ready = list.find((m) => m.downloaded);
  if (ready) loadModel(ready);
  else status("No model yet. Pick one above to download.");
})();
