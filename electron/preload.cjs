const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("toradeliaDesktop", {
  selectFolder: () => ipcRenderer.invoke("toradelia:select-folder"),
  printOriginalFile: (payload) => ipcRenderer.invoke("toradelia:print-original", payload),
  getPortableVersion: () => ipcRenderer.invoke("toradelia:update-version"),
  checkPortableUpdate: () => ipcRenderer.invoke("toradelia:update-check"),
  installPortableUpdate: (pin) => ipcRenderer.invoke("toradelia:update-install", pin),
  installStartupUpdate: () => ipcRenderer.invoke("toradelia:startup-update-install"),
  openHiSichosi: () => ipcRenderer.invoke("toradelia:hi-sichosi-open"),
  syncStation: (idle, startup) => ipcRenderer.invoke("toradelia:stations-sync", idle, startup),
  installStationUpdate: () => ipcRenderer.invoke("toradelia:stations-install"),
  onPortableUpdateStatus: (listener) => {
    const handler = (_event, status) => listener(status);
    ipcRenderer.on("toradelia:update-status", handler);
    return () => ipcRenderer.removeListener("toradelia:update-status", handler);
  },
  listScanners: () => ipcRenderer.invoke("toradelia:scanner-list"),
  scanWithScanner: (payload) => ipcRenderer.invoke("toradelia:scanner-scan", payload),
});
