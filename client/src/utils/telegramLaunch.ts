// Read once before BrowserRouter can drop the launch fragment. Only the server
// can validate this string. Never rebuild it from individual user fields.
export function readLaunchData(hash: string, sdkData?: string): string {
  return new URLSearchParams(hash.slice(1)).get("tgWebAppData") || sdkData || "";
}

type TelegramHost = {
  Telegram?: { WebApp?: { initData?: string; ready?: () => void } };
  TelegramWebviewProxy?: { postEvent: (event: string, data: string) => void };
};

const host = window as Window & TelegramHost;
const launchData = readLaunchData(location.hash);
export function getInitData() {
  return launchData || host.Telegram?.WebApp?.initData || "";
}

export function notifyReady() {
  if (!getInitData()) return;
  try {
    const app = host.Telegram?.WebApp;
    if (app?.ready) app.ready();
    else if (host.TelegramWebviewProxy) {
      host.TelegramWebviewProxy.postEvent("web_app_ready", "{}");
    } else if (window.parent !== window) {
      window.parent.postMessage(JSON.stringify({ eventType: "web_app_ready", eventData: {} }), "https://web.telegram.org");
    }
  } catch {
    // A disconnected native bridge must not prevent login or booking.
  }
}
