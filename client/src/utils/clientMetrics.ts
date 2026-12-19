// Coarse release counters only. No path parameters, identity, error messages or form values.
type Signal = "ready" | "screen_error" | "auth_failed" | "auth_ready" | "partial" | "booking_received";
const revision = import.meta.env.VITE_BUILD_ID;
const views = new Set(["profile","admin","games","news","reservations","league","tournament","learn","roster"]);
export function measure(signal: Signal) {
  if (!revision || !/^[0-9a-f]{7,40}$/.test(revision)) return;
  const segment = window.location.pathname.split("/")[1];
  const screen = views.has(segment) ? segment : "home";
  const elapsed = Math.min(60000, Math.round(performance.now() / 100) * 100);
  void fetch(import.meta.env.VITE_BACKEND_API_URL + "/client-metrics", {
    method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, screen, signal, elapsed }),
  }).catch(() => undefined);
}
