// node --test tests/telegramLaunch.test.mjs (Node 24)
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const raw = new URLSearchParams({ user: '{"first_name":"Егор + & %"}', hash: "test" }).toString();
globalThis.location = { hash: "#" + new URLSearchParams({ tgWebAppData: raw, tgWebAppPlatform: "android" }) };
const events = [];
globalThis.window = { TelegramWebviewProxy: { postEvent: (...args) => events.push(args) } };
const { readLaunchData, getInitData, notifyReady } = await import("../src/utils/telegramLaunch.ts");

test("no blocking third-party resources in the entry page", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.match(html, /<script[^>]*\basync\b[^>]*telegram\.org/);
});

test("launch survives navigation, missing SDK and late SDK", () => {
  location.hash = "";
  assert.equal(getInitData(), raw);
  notifyReady();
  assert.deepEqual(events, [["web_app_ready", "{}"]]);
  window.Telegram = { WebApp: { initData: "stale", ready: () => events.push("ready") } };
  assert.equal(getInitData(), raw);
  notifyReady();
  assert.equal(events.at(-1), "ready");
});

test("SDK-only launch and plain browser", () => {
  assert.equal(readLaunchData("", raw), raw);
  assert.equal(readLaunchData("#user=untrusted"), "");
});
