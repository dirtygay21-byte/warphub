const KEY = "authToken";
let unavailable = false;
function readToken() {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(KEY); }
  catch { unavailable = true; return null; }
}

let token = readToken();
export const getApiAuthToken = () => token;
export const storageUnavailable = () => unavailable;

export function setApiAuthToken(next: string | null) {
  token = next;
  if (typeof window === "undefined") return;
  try {
    if (next) window.localStorage.setItem(KEY, next);
    else window.localStorage.removeItem(KEY);
    unavailable = false;
  } catch {
    unavailable = true;
    try { window.localStorage.removeItem(KEY); } catch { /* Memory-only session */ }
  }
}
