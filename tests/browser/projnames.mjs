//! A project whose name is not URL-safe opens and works.
//!
//! The report: a project made with a space in its name could not be opened.
//! The page loaded, and its websocket (which the browser asks for as
//! `/ws/moj%20projekt/…`) was matched undecoded and dropped. `tests/ws.rs`
//! covers the server's half. This covers what the client puts in a URL, on
//! every kind of request: workspace socket, fragment, upload, terminal.
//!
//! Revert-checked: without the decoding in `lib.rs`'s `ws_segments`, every
//! name fails on "the workspace connected".
//!
//! Run: deno run -A tests/browser/projnames.mjs
import { fixture, freePort, openPage, profileDir, startBrowser, startRoost, until } from "./harness.mjs";

const repoRoot = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "  ok  " : "  FAIL"}  ${m}`); if (!c) fail++; };
const exists = async (p) => { try { await Deno.stat(p); return true; } catch { return false; } };

const fx = await fixture();
const others = ["gtk+", "a#b & c", "100%"];
for (const n of others) await Deno.mkdir(`${fx.roots}/${n}`);
const roost = await startRoost({ repoRoot, stateDir: fx.stateDir, roots: fx.roots, port: await freePort() });
const browser = await startBrowser(profileDir(repoRoot));
let page;

/// Opens `name` by its own link on the front page and uses it.
async function useProject(name) {
  console.log(`\n${name}`);
  page = await openPage(browser.port, `http://127.0.0.1:${roost.port}/`);
  const { evalIn } = page;
  const row = `[...document.querySelectorAll("#ovprojects .ovrow")].find((r) => r.dataset.key === ${JSON.stringify(name.replaceAll("%", "%25"))})`;
  await until(() => evalIn(`!!(${row})`), 15, "its row");
  await Deno.writeTextFile(`${fx.roots}/${name}/note.txt`, "vsebina\n");
  await evalIn(`(${row}).querySelector(".ovgo").click(); true`);
  ok(await until(() => evalIn(`typeof ctrl !== "undefined" && !!ctrl && ctrl.readyState === 1 && !!state`), 10, "socket"),
     "the workspace connected");
  ok(await until(() => evalIn(`!!document.querySelector('a[data-rel="note.txt"]')`), 10, "tree"), "the tree lists its files");
  await evalIn(`postFiles("/upload/" + PROJECT_URL, [new File(["x"], "up.txt")], "upload"); true`);
  ok(await until(() => exists(`${fx.roots}/${name}/up.txt`), 10, "upload"), "an upload lands in it");
  await evalIn(`document.querySelector('.pane[data-pane="3"] .paneicons .newterm').click(); true`);
  // The live one: a new layout also holds a terminal tab nobody has started.
  const sess = `state.live_sessions[0]`;
  await until(() => evalIn(`terms.get(${sess})?.sock?.readyState === 1`), 15, "terminal socket");
  await evalIn(`terms.get(${sess}).sock.send(new TextEncoder().encode("pwd > pwd.txt\\r")); true`);
  ok(await until(async () => {
    try { return (await Deno.readTextFile(`${fx.roots}/${name}/pwd.txt`)).trim().endsWith(`/${name}`); } catch { return false; }
  }, 15, "pwd"), "a terminal runs in its directory");
  await page.close();
  page = null;
}

try {
  console.log("a name with a space makes a project");
  page = await openPage(browser.port, `http://127.0.0.1:${roost.port}/`);
  const { evalIn } = page;
  await until(() => evalIn(`!!document.querySelector("#ovprojects .ovrow")`), 15, "front page");
  await evalIn(`document.getElementById("addroot").click(); true`);
  await until(() => evalIn(`document.getElementById("dlg-text").open`), 5, "dialog");
  await evalIn(`document.getElementById("dlg-input").value = "moj projekt"; document.querySelector("#dlg-text .dlg-ok").click(); true`);
  ok(await until(() => exists(`${fx.roots}/moj projekt/.git`), 10, "project"), "it was created");
  await page.close();

  for (const n of ["moj projekt", ...others]) await useProject(n);
} finally {
  try { await page?.close(); } catch { /* already gone */ }
  browser.close();
  await roost.close();
  await fx.cleanup();
}

console.log(fail === 0 ? "\nPASS" : `\nFAIL (${fail})`);
Deno.exit(fail === 0 ? 0 : 1);
