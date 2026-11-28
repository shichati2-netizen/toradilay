const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("toradeliaDesktop", {
  selectFolder: () => ipcRenderer.invoke("toradelia:select-folder"),
  printOriginalFile: (payload) => ipcRenderer.invoke("toradelia:print-original", payload),
});
