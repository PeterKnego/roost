//! An image opens as a picture, whatever it weighs.
//!
//! The headers, the refusals and the extension lists are covered in
//! `src/routes.rs`. What only a browser can say is whether the picture
//! **decoded**: an `<img>` pointed at a 404, or served under a type `nosniff`
//! refuses, is still an `<img>` in the DOM. So every check here reads
//! `naturalWidth`, which is 0 for a picture that did not draw.
//!
//! The fixtures are made by ffmpeg (the test skips without it). The PNG is
//! noise, which does not compress, so it lands past the 2 MB cap that used to
//! turn it into a broken-image mark.
//!
//! Revert-checked: with the images' old 2 MB cap back, section A fails on
//! "it decoded (0px wide)".
//!
//! Run: deno run -A tests/browser/image.mjs
import { fixture, freePort, openPage, profileDir, startBrowser, startRoost, until, sleep }
  from "./harness.mjs";

const repoRoot = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "  ok  " : "  FAIL"}  ${m}`); if (!c) fail++; };

async function ffmpeg(args) {
  try {
    const r = await new Deno.Command("ffmpeg", { args: ["-hide_banner", "-loglevel", "error", "-y", ...args],
      stdout: "null", stderr: "null" }).output();
    return r.success;
  } catch {
    return false;
  }
}

const fx = await fixture();
const noise = ["-f", "lavfi", "-i", "nullsrc=size=1600x1200,geq=random(1)*255:128:128", "-frames:v", "1"];
const small = ["-f", "lavfi", "-i", "testsrc=size=64x48", "-frames:v", "1"];
if (!await ffmpeg([...noise, "-pix_fmt", "rgb24", `${fx.dir}/big.png`])) {
  console.log("SKIP: no ffmpeg to make the fixtures");
  await fx.cleanup();
  Deno.exit(0);
}
const made = [];
for (const [name, args] of [
  ["s.bmp", []],
  ["s.apng", ["-f", "apng"]],
  ["s.jfif", ["-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-f", "image2", "-update", "1"]],
  ["s.avif", ["-c:v", "libaom-av1", "-still-picture", "1", "-pix_fmt", "yuv420p"]],
]) {
  if (await ffmpeg([...small, ...args, `${fx.dir}/${name}`])) made.push(name);
  else console.log(`  skip  this ffmpeg cannot make ${name}`);
}

const roost = await startRoost({ repoRoot, stateDir: fx.stateDir, roots: fx.roots, port: await freePort() });
const browser = await startBrowser(profileDir(repoRoot));
let page;

/// Opens `rel` from the tree and returns the width it decoded to, 0 if the
/// browser gave up on it.
async function openImage(evalIn, rel) {
  await evalIn(`document.querySelector('a[data-rel="${rel}"]').click(); true`);
  await until(() => evalIn(`!!document.querySelector('.content > img.imgview[src*="${rel}"]')?.complete`), 20, `${rel} loaded`);
  return evalIn(`document.querySelector('.content > img.imgview[src*="${rel}"]').naturalWidth`);
}
const box = async (evalIn) => JSON.parse(await evalIn(`JSON.stringify((() => {
  const i = document.querySelector('.content > img.imgview[src*="big.png"]'), c = i.closest(".content");
  const r = i.getBoundingClientRect();
  return { w: r.width, h: r.height, cw: c.clientWidth, sw: c.scrollWidth,
    link: document.querySelector(".content > a.imgopen").getBoundingClientRect().height };
})())`));

try {
  page = await openPage(browser.port, `http://127.0.0.1:${roost.port}/${fx.project}`);
  const { cmd, evalIn } = page;
  await until(() => evalIn("typeof state !== 'undefined' && !!state && ctrl && ctrl.readyState === 1"), 30, "app.js");
  await until(() => evalIn(`!!document.querySelector('a[data-rel="big.png"]')`), 20, "tree");

  console.log("A. a PNG past 2 MB opens, fitted to the pane");
  const size = (await Deno.stat(`${fx.dir}/big.png`)).size;
  ok(size > 2_000_000, `the fixture is past the old cap (${size} bytes)`);
  const w = await openImage(evalIn, "big.png");
  ok(w === 1600, `it decoded (${w}px wide)`);
  const b = await box(evalIn);
  ok(b.w > 0 && b.sw <= b.cw, `nothing scrolls sideways (${b.sw} in ${b.cw}px)`);
  ok(Math.abs(b.w / b.h - 4 / 3) < 0.02, `and it kept its shape (${Math.round(b.w)}x${Math.round(b.h)})`);
  ok(await evalIn(`!document.querySelector('.path .modebtn')`), "no ✎: a PNG has no text to edit");

  console.log("\nB. on a phone");
  await cmd("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await evalIn(`revealPane(Number(document.querySelector(".content > img.imgview").closest(".pane").dataset.pane)); true`);
  await sleep(300);
  const p = await box(evalIn);
  ok(p.w > 0 && p.w <= 390 && p.sw <= p.cw, `the picture is within the 390px screen (${p.w}px)`);
  ok(p.link >= 44, `the link is a 44px tap target (${p.link})`);
  await cmd("Emulation.clearDeviceMetricsOverride");
  await sleep(300);

  console.log("\nC. the other formats");
  for (const rel of made) {
    const n = await openImage(evalIn, rel);
    ok(n === 64, `${rel} decoded (${n}px wide)`);
  }
} finally {
  try { await page?.close(); } catch { /* already gone */ }
  browser.close();
  await roost.close();
  await fx.cleanup();
}

console.log(fail === 0 ? "\nPASS" : `\nFAIL (${fail})`);
Deno.exit(fail === 0 ? 0 : 1);
