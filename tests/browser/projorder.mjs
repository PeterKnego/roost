//! The front page's order: last used first, and by name on request.
//!
//! The orders themselves are covered in Rust (`routes.rs`, `registry.rs`,
//! `recent.rs`). This covers what only a browser has: the button, that the
//! choice survives a reload, and that *typing* in a terminal, which reaches no
//! HTTP route, moves a project up.
//!
//! Revert-checked: without `touch_typed` in `term.rs`, B fails; without the
//! `hx-get` rewrite in overview.js, C's first list after a reload is by use.
//!
//! Run: deno run -A tests/browser/projorder.mjs
import { fixture, freePort, openPage, profileDir, startBrowser, startRoost, until, sleep } from "./harness.mjs";

const repoRoot = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "  ok  " : "  FAIL"}  ${m}`); if (!c) fail++; };

const fx = await fixture(); // makes `proj`
for (const n of ["Zeta", "alpha", "Beta"]) await Deno.mkdir(`${fx.roots}/${n}`);
const roost = await startRoost({ repoRoot, stateDir: fx.stateDir, roots: fx.roots, port: await freePort() });
const browser = await startBrowser(profileDir(repoRoot));
const base = `http://127.0.0.1:${roost.port}`;
const pages = [];
const open = async (path) => { const p = await openPage(browser.port, base + path); pages.push(p); return p; };
const order = (p) => p.evalIn(`[...document.querySelectorAll("#ovprojects .ovrow")].map((r) => r.dataset.key).join(" ")`);
const sees = async (p, want, m) => { await until(async () => await order(p) === want, 10, m); const got = await order(p); ok(got === want, `${m} (${got})`); };

try {
  console.log("A. the last opened project is first");
  const beta = await open("/Beta");
  await until(() => beta.evalIn(`typeof ctrl !== "undefined" && ctrl?.readyState === 1 && !!state`), 20, "Beta");
  await beta.evalIn(`document.querySelector('.pane[data-pane="3"] .paneicons .newterm').click(); true`);
  await until(() => beta.evalIn(`terms.get(state.live_sessions[0])?.sock?.readyState === 1`), 20, "terminal");
  await sleep(50);
  await open("/Zeta");
  const front = await open("/");
  await sees(front, "Zeta Beta alpha proj", "used ones first, the rest by name");

  console.log("\nB. typing in a terminal counts as use");
  // The marker is rewritten at most every 30 s, and opening the page wrote
  // it; removing it is no help, since the throttle is in memory. Waited out.
  await sleep(30500);
  await beta.evalIn(`terms.get(state.live_sessions[0]).sock.send(new TextEncoder().encode("l")); true`);
  await sees(front, "Beta Zeta alpha proj", "Beta moved up");

  console.log("\nC. the button sorts by name, and is remembered");
  ok(await front.evalIn(`document.getElementById("ovsort").textContent`) === "Recent", "it says Recent");
  await front.evalIn(`document.getElementById("ovsort").click(); true`);
  await sees(front, "alpha Beta proj Zeta", "by name, whatever the case");
  await front.evalIn(`window.__old = 1; location.reload(); true`);
  await until(() => front.evalIn(`!window.__old && document.querySelectorAll("#ovprojects .ovrow").length > 0`), 10, "reload");
  // Read at once: the 5 s refresh would hide a first load in the wrong order.
  ok(await order(front) === "alpha Beta proj Zeta", "the first list after a reload is by name too");
  ok(await front.evalIn(`document.getElementById("ovsort").textContent`) === "A–Z", "and the button says so");

  console.log("\nD. on a phone");
  await front.cmd("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(300);
  const b = JSON.parse(await front.evalIn(`JSON.stringify((() => { const r = document.getElementById("ovsort").getBoundingClientRect(); return { h: r.height, w: r.width, right: r.right, sw: document.documentElement.scrollWidth }; })())`));
  ok(b.h >= 44 && b.w >= 44 && b.right <= 390 && b.sw <= 390, `a 44px target, on screen (${JSON.stringify(b)})`);
  await front.evalIn(`document.getElementById("ovsort").click(); true`);
  await sees(front, "Beta Zeta alpha proj", "and a tap goes back to recent");
} finally {
  for (const p of pages) { try { await p.close(); } catch { /* already gone */ } }
  browser.close();
  await roost.close();
  await fx.cleanup();
}

console.log(fail === 0 ? "\nPASS" : `\nFAIL (${fail})`);
Deno.exit(fail === 0 ? 0 : 1);
