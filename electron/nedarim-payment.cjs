const { BrowserWindow, dialog, session } = require("electron");

const PAYMENT_HOSTS = new Set(["https://www.matara.pro", "https://matara.pro"]);
let paymentWindow;
let openingPayment = false;
let clearingPaymentData = Promise.resolve();

function isNedarimPaymentUrl(target) {
  if (!URL.canParse(target)) return false;
  const url = new URL(target);
  return url.origin === "https://www.matara.pro" &&
    !url.username && !url.password &&
    url.pathname === "/nedarimplus/online/" &&
    url.searchParams.get("mosad") === "7001004";
}

function paymentNavigationAllowed(target) {
  if (!URL.canParse(target)) return false;
  const url = new URL(target);
  return !url.username && !url.password && PAYMENT_HOSTS.has(url.origin);
}

async function openNedarimPayment(parent, target) {
  if (!isNedarimPaymentUrl(target)) throw new Error("Invalid Nedarim Plus checkout address.");
  if (paymentWindow && !paymentWindow.isDestroyed()) {
    paymentWindow.focus();
    return;
  }
  if (openingPayment) return;
  openingPayment = true;
  let view;
  try {
    await clearingPaymentData;
    if (parent.isDestroyed()) return;

    // This in-memory session shares neither cookies nor app privileges with the kiosk.
    const paymentSession = session.fromPartition("kitvei-nedarim-payment", { cache: false });
    paymentSession.setPermissionCheckHandler(() => false);
    paymentSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    view = new BrowserWindow({
      parent, modal: true, show: false, width: 960, height: 760,
      backgroundColor: "#ffffff", title: "נדרים פלוס — הטענת יחידות",
      autoHideMenuBar: true, fullscreenable: false,
      webPreferences: {
        session: paymentSession,
        nodeIntegration: false, contextIsolation: true, sandbox: true, devTools: false,
      },
    });
    paymentWindow = view;
    view.removeMenu();
    view.on("page-title-updated", (event) => event.preventDefault());
    view.once("ready-to-show", () => view.show());
    view.once("closed", () => {
      paymentWindow = undefined;
      clearingPaymentData = paymentSession.clearStorageData();
      // Keep the promise available so a failed clear prevents reuse of the session.
      void clearingPaymentData.catch(() => {});
    });

    let showingBlockedMessage = false;
    const notifyBlockedNavigation = () => {
      if (showingBlockedMessage || view.isDestroyed()) return;
      showingBlockedMessage = true;
      void dialog.showMessageBox(view, {
        type: "warning",
        message: "חלון התשלום לא יכול לפתוח את הדף הבא.",
        detail: "אם כבר אישרת חיוב, בדוק את מצב העסקה בנדרים פלוס לפני ניסיון נוסף.",
        buttons: ["אישור"],
      }).finally(() => { showingBlockedMessage = false; }).catch(() => {});
    };

    const guardNavigation = (event) => {
      if (event.isMainFrame === false || paymentNavigationAllowed(event.url)) return;
      event.preventDefault();
      notifyBlockedNavigation();
    };
    view.webContents.on("will-navigate", guardNavigation);
    view.webContents.on("will-redirect", guardNavigation);
    view.webContents.setWindowOpenHandler(() => {
      notifyBlockedNavigation();
      return { action: "deny" };
    });

    await view.loadURL(target);
    if (!view.isDestroyed() && !view.isVisible()) view.show();
  } catch (error) {
    if (view?.isDestroyed()) return;
    view?.destroy();
    throw error;
  } finally {
    openingPayment = false;
  }
}

module.exports = { isNedarimPaymentUrl, openNedarimPayment };
