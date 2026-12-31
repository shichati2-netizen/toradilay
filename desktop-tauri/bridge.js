(() => {
  const origin = __KITVEI_ORIGIN__;
  const secret = __KITVEI_SECRET__;
  if (window !== window.top || location.origin !== origin) return;

  async function native(operation, payload) {
    const response = await fetch("/_kitvei_desktop/" + operation, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Kitvei-Desktop": secret },
      body: JSON.stringify(payload ?? null),
      cache: "no-store",
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "פעולת Windows נכשלה.");
    return result;
  }
  const listeners = new Set();
  const sendReadiness = () => { void native("ready").catch(() => {}); };
  if (document.readyState === "complete") sendReadiness();
  else window.addEventListener("load", sendReadiness, { once: true });

  const desktop = {
    selectFolder: () => window.__TAURI_INTERNALS__.invoke("select_student_folder"),
    listScanners: () => native("scanners"),
    scanWithScanner: payload => native("scan", payload),
    printOriginalFile: async ({ fileName, mimeType, bytes }) => {
      const query = new URLSearchParams({ name: fileName, mime: mimeType || "" });
      const response = await fetch("/_kitvei_desktop/print?" + query, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Kitvei-Desktop": secret },
        body: bytes,
      });
      return response.json();
    },
    getPortableVersion: () => native("version"),
    checkPortableUpdate: () => native("check-update"),
    checkStartupUpdate: () => native("check-startup"),
    installPortableUpdate: pin => native("install-update", { pin }),
    installStartupUpdate: () => native("install-startup"),
    syncStation: (idle, startup) => native("station", { idle, startup }),
    installStationUpdate: () => native("install-station"),
    onPortableUpdateStatus: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  Object.defineProperty(window, "toradeliaDesktop", { value: Object.freeze(desktop) });
  let lastProgress = "";
  setInterval(async () => {
    if (!listeners.size) return;
    try {
      const progress = await native("update-progress");
      const key = JSON.stringify(progress);
      if (progress && key !== lastProgress) listeners.forEach(listener => listener(progress));
      lastProgress = key;
    } catch {}
  }, 450);
})();
