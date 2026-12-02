// The only bridge between the sandboxed page and the app. Exposes a fixed set of calls, nothing else.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("triangle", {
  models: () => ipcRenderer.invoke("models"),
  download: (id) => ipcRenderer.invoke("download", id),
  cancelDownload: () => ipcRenderer.invoke("cancel-download"),
  remove: (id) => ipcRenderer.invoke("remove", id),
  load: (id) => ipcRenderer.invoke("load", id),
  chat: (text) => ipcRenderer.invoke("chat", text),
  stop: () => ipcRenderer.invoke("stop"),
  newChat: () => ipcRenderer.invoke("new-chat"),
  info: () => ipcRenderer.invoke("info"),
  onProgress: (fn) => ipcRenderer.on("download-progress", (_e, p) => fn(p)),
  onChunk: (fn) => ipcRenderer.on("chat-chunk", (_e, c) => fn(c)),
});
