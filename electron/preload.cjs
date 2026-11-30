const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("toradeliaDesktop", {
  selectFolder: () => ipcRenderer.invoke("toradelia:select-folder"),
  printOriginalFile: (payload) => ipcRenderer.invoke("toradelia:print-original", payload),
  listScanners: () => ipcRenderer.invoke("toradelia:scanner-list"),
  scanWithScanner: (payload) => ipcRenderer.invoke("toradelia:scanner-scan", payload),
});
