const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("lomaDesktop", {
  platform: process.platform,
  isReadOnly: (p) => ipcRenderer.invoke("loma:isReadOnly", p),
  getPathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ""; } },
  pickApp: (name) => ipcRenderer.invoke("loma:pickApp", name),
  getApps: () => ipcRenderer.invoke("loma:getApps"),
  setApp: (name, p) => ipcRenderer.invoke("loma:setApp", name, p),
  openDialog: (opts) => ipcRenderer.invoke("loma:openDialog", opts),
  launchApp: (exe, files) => ipcRenderer.invoke("loma:launchApp", exe, files),
  launchWithData: async (exe, fileName, blob) =>
    ipcRenderer.invoke("loma:launchWithData", exe, fileName, new Uint8Array(await blob.arrayBuffer())),
  clearCache: () => ipcRenderer.invoke("loma:clearCache"),
  getInitialFile: () => ipcRenderer.invoke("loma:getInitialFile"),
  onFileOpened: (cb) => {
    const h = (_e, f) => cb(f);
    ipcRenderer.on("loma:onFileOpened", h);
    return () => ipcRenderer.removeListener("loma:onFileOpened", h);
  },
  openPath: (p) => ipcRenderer.invoke("loma:openPath", p),
  openExternal: (u) => ipcRenderer.invoke("loma:openExternal", u),
  cloudDir: (kind) => ipcRenderer.invoke("loma:cloudDir", kind),
  pickFolder: (title, start) => ipcRenderer.invoke("loma:pickFolder", title, start),
  saveToFolder: async (dir, name, src) =>
    ipcRenderer.invoke("loma:saveToFolder", dir, name, typeof src === "string" ? src : new Uint8Array(await src.arrayBuffer())),
  copyImage: async (blob) => ipcRenderer.invoke("loma:copyImage", new Uint8Array(await blob.arrayBuffer())),
  shareFile: async (src, name) =>
    ipcRenderer.invoke("loma:shareFile", typeof src === "string" ? src : new Uint8Array(await src.arrayBuffer()), name),
  getGoogleToken: () => ipcRenderer.invoke("loma:getGoogleToken"),
  hasGoogleToken: () => ipcRenderer.invoke("loma:hasGoogleToken"),
  signOutGoogle: () => ipcRenderer.invoke("loma:signOutGoogle"),
  getMsToken: (cid) => ipcRenderer.invoke("loma:getMsToken", cid),
  hasMsToken: () => ipcRenderer.invoke("loma:hasMsToken"),
  signOutMs: () => ipcRenderer.invoke("loma:signOutMs"),
  getDbxToken: (k) => ipcRenderer.invoke("loma:getDbxToken", k),
  hasDbxToken: () => ipcRenderer.invoke("loma:hasDbxToken"),
  signOutDbx: () => ipcRenderer.invoke("loma:signOutDbx"),
  ensureFolder: (root, name) => ipcRenderer.invoke("loma:ensureFolder", root, name),
  listFolder: (dir) => ipcRenderer.invoke("loma:listFolder", dir),
  readFolderFile: (dir, name) => ipcRenderer.invoke("loma:readFolderFile", dir, name),
  readSidecar: (p) => ipcRenderer.invoke("loma:readSidecar", p),
  writeSidecar: (p, text) => ipcRenderer.invoke("loma:writeSidecar", p, text),
  showInFolder: (p) => ipcRenderer.invoke("loma:showInFolder", p),
  setMenuRecent: (list) => ipcRenderer.invoke("loma:menuRecent", list),
  restore: (req) => ipcRenderer.invoke("loma:restore", req),
  ftp: {
    ips: () => ipcRenderer.invoke("loma:ftpIPs"),
    defaultDir: () => ipcRenderer.invoke("loma:ftpDefaultDir"),
    status: () => ipcRenderer.invoke("loma:ftpStatus"),
    start: (cfg) => ipcRenderer.invoke("loma:ftpStart", cfg),
    stop: () => ipcRenderer.invoke("loma:ftpStop"),
    test: (p) => ipcRenderer.invoke("loma:ftpTest", p),
    list: (p) => ipcRenderer.invoke("loma:ftpList", p),
    download: (p, name) => ipcRenderer.invoke("loma:ftpDownload", p, name),
    upload: async (p, name, blob) => ipcRenderer.invoke("loma:ftpUpload", p, name, new Uint8Array(await blob.arrayBuffer())),
    onFile: (cb) => { const h = (_e, f) => cb(f); ipcRenderer.on("loma:ftpFile", h); return () => ipcRenderer.removeListener("loma:ftpFile", h); },
    onLog: (cb) => { const h = (_e, m) => cb(m); ipcRenderer.on("loma:ftpLog", h); return () => ipcRenderer.removeListener("loma:ftpLog", h); },
  },
});
