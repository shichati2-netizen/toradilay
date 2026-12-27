const { BrowserWindow, dialog, powerMonitor, session } = require("electron");

const loginUrl = "https://hi-sichosi.com/login?next=%2Fmy";
const allowedOrigin = new URL(loginUrl).origin;
let windowOpen = false;
let cleared = Promise.resolve();

async function openHiSichosi(parent, idleSeconds) {
  if (windowOpen || parent.isDestroyed()) return { opened: false };
  windowOpen = true;
  let view;
  try {
    await cleared;
    if (parent.isDestroyed()) return { opened: false };
    const isolated = session.fromPartition("kitvei-hi-sichosi", { cache: false });
    isolated.setPermissionCheckHandler(() => false);
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    view = new BrowserWindow({
      parent, modal: true, show: false, width: 1000, height: 760,
      title: "היא שיחתי", backgroundColor: "#ffffff", autoHideMenuBar: true,
      webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false },
    });
    view.removeMenu();
    view.on("page-title-updated", event => event.preventDefault());
    view.once("ready-to-show", () => view.show());
    let expired = false;
    let warning = false;
    const idleTimer = setInterval(() => {
      if (!view.isDestroyed() && powerMonitor.getSystemIdleTime() >= idleSeconds) {
        expired = true;
        view.destroy();
      }
    }, 1000);
    const closed = new Promise(resolve => view.once("closed", () => {
      clearInterval(idleTimer);
      cleared = Promise.all([isolated.clearStorageData(), isolated.clearCache()]);
      void cleared.catch(() => {});
      resolve({ opened: true, expired });
    }));
    const isAllowed = target => {
      if (!URL.canParse(target)) return false;
      const url = new URL(target);
      return url.origin === allowedOrigin && !url.username && !url.password;
    };
    const showExternalNotice = () => {
      if (warning || view.isDestroyed()) return;
      warning = true;
      void dialog.showMessageBox(view, {
        message: "הקישור פותח אתר אחר.",
        detail: "אפשר להיכנס באמצעות טופס הכניסה של היא שיחתי בתוך החלון הזה.",
        buttons: ["אישור"],
      }).catch(() => {}).finally(() => { warning = false; });
    };
    const guard = (event, target) => {
      if (!isAllowed(event.url ?? target)) {
        event.preventDefault();
        showExternalNotice();
      }
    };
    view.webContents.on("will-navigate", guard);
    view.webContents.on("will-redirect", guard);
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowed(url)) void view.loadURL(url).catch(() => {});
      else showExternalNotice();
      return { action: "deny" };
    });

    try {
      await view.loadURL(loginUrl);
    } catch (error) {
      if (view.isDestroyed()) return await closed;
      throw error;
    }
    if (!view.isDestroyed() && !view.isVisible()) view.show();
    return await closed;
  } finally {
    if (view && !view.isDestroyed()) view.destroy();
    windowOpen = false;
  }
}

module.exports = { openHiSichosi };
