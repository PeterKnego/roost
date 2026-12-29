// Modal dialogs. Replaces the native confirm/prompt/alert the workspace asked
// every question through: those cannot be themed, cannot disable a button, and
// cannot offer a menu — which is why the file menu spent so long as a numbered
// prompt().
//
// Built on <dialog>.showModal(), so focus trapping, Escape, the top layer and
// an inert background all come from the browser and none of them are
// implemented here. Being in the top layer is also why there is no z-index to
// coordinate with #searchoverlay (40) or body.searching header (41).
//
// Nothing here builds an HTML string. Every value that reaches the DOM goes
// through textContent or createElement, because a path is attacker-influenced:
// roost opens cloned repositories, and a repository may contain a file named
// `<img src=x onerror=...>`. Rendering that as markup would be script
// injection into the document that holds the websocket that spawns shells.
// Same rule as the notification centre and the markdown sanitizer — make the
// dangerous operation unreachable rather than remember to escape at each site.

// One dialog at a time. A second call resolves with the dismissal value rather
// than stacking: two modals over a live terminal is worse than a dropped stray
// event.
let openDlg = null;

// `fill` populates the shell and returns either nothing or a function to run
// once the dialog is actually laid out. Anything needing measurement or
// selection must go in that returned function — offsetWidth is 0 and
// setSelectionRange is unreliable while the dialog is still display:none.
function runDialog(el, fill, dismissed) {
  if (openDlg) return Promise.resolve(dismissed);
  const restore = document.activeElement;
  openDlg = el;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;          // Escape during a click handler, etc.
      done = true;
      openDlg = null;
      el.removeEventListener("cancel", onCancel);
      el.removeEventListener("click", onClick);
      el.close();
      // NOT insurance for roost's pooled xterm nodes — that reasoning does
      // not hold up. This line runs *after* el.close(), by which point the
      // platform's own focus restoration has already happened; a pooled
      // xterm moved between panes via appendChild is still connected to the
      // document throughout, so the platform restores focus to it exactly as
      // it would to any other still-attached element, and a node that really
      // had been removed could not be focused here either way. There is no
      // gap in either direction for this line to fill.
      //
      // Kept anyway, and cheap to keep: three lines in a try/catch. The real
      // reason is cross-browser, not xterm-specific — <dialog> focus
      // restoration has historically been less reliable outside Chromium
      // (Firefox, and Safari around 15.4), and roost runs in whatever browser
      // the user has, not only the one this test suite drives.
      //
      // Revert-check (2026-09-05): commenting out the next line did NOT make
      // assertion E — or any assertion — fail; `deno run -A
      // tests/browser/dialogs.mjs` still printed 14/14 ok and PASS. A
      // standalone probe (bare `<dialog>`, no app code: focus a button,
      // showModal(), close(), read document.activeElement) confirmed why:
      // Chromium's own <dialog> already restores focus to the element that
      // was focused before showModal() was called, with no JS involved at
      // all, for a plain still-attached element like #closeproj. That is the
      // only case dialogs.mjs exercises in Chromium, so it cannot
      // discriminate for this line as written — the line's justification is
      // the other engines this suite does not run against, not this one.
      try { if (restore && restore.focus) restore.focus(); } catch { /* gone */ }
      resolve(v);
    };
    // Escape arrives as `cancel`. preventDefault so the close path is the one
    // above and every exit resolves the promise exactly once.
    const onCancel = (e) => { e.preventDefault(); finish(dismissed); };
    // A click on the backdrop has the dialog element itself as its target.
    const onClick = (e) => { if (e.target === el) finish(dismissed); };
    el.addEventListener("cancel", onCancel);
    el.addEventListener("click", onClick);
    // A throw here (from `fill` or from `showModal`) would otherwise leave
    // `openDlg` set forever, since nothing past this point clears it: every
    // later `runDialog` call would then take the early-return path above and
    // silently resolve as dismissed — every confirmation answering "no" and
    // every menu doing nothing, for the rest of the page's life, with no
    // banner and no visible cause. A control that visibly does nothing is
    // indistinguishable from a broken one, which is worse than surfacing the
    // throw.
    try {
      const ready = fill(finish);
      // `showModal` on an already-open dialog throws InvalidStateError. That
      // can happen even with the `openDlg` guard above, because `openDlg` is
      // cleared by `finish` while the platform's `close` event is still only
      // queued — so for one turn the element is open and `openDlg` says
      // nothing is. Asking the element itself is the question that cannot be
      // stale.
      if (!el.open) el.showModal();
      if (ready) ready();
    } catch (err) {
      openDlg = null;
      resolve(dismissed);
      throw err;
    }
  });
}

function askConfirm({ title, lines = [], confirm = "OK", danger = false, blocked = "" }) {
  const el = document.getElementById("dlg-confirm");
  return runDialog(el, (finish) => {
    el.querySelector(".dlg-title").textContent = title;
    const body = el.querySelector(".dlg-body");
    body.replaceChildren();
    for (const line of lines) {
      const p = document.createElement("p");
      p.textContent = line;
      body.appendChild(p);
    }
    const why = el.querySelector(".dlg-blocked");
    why.textContent = blocked;
    why.hidden = !blocked;
    const okBtn = el.querySelector(".dlg-ok");
    const cancelBtn = el.querySelector(".dlg-cancel");
    okBtn.textContent = confirm;
    okBtn.disabled = !!blocked;
    okBtn.classList.toggle("danger", danger);
    okBtn.onclick = () => finish(true);
    cancelBtn.onclick = () => finish(false);
    // Destructive dialogs focus Cancel, so Enter cancels. Native confirm()
    // accepts on Enter; this deliberately does not, because the burden of
    // proof is on destroying, not on keeping.
    return () => (danger || blocked ? cancelBtn : okBtn).focus();
  }, false);
}

function askText({ title, label = "", value = "", confirm = "OK" }) {
  const el = document.getElementById("dlg-text");
  return runDialog(el, (finish) => {
    el.querySelector(".dlg-title").textContent = title;
    const lab = el.querySelector(".dlg-label");
    lab.textContent = label;
    lab.hidden = !label;
    const input = el.querySelector(".dlg-input");
    input.value = value;
    // Empty resolves null, never "": every caller guards with `if (name)`,
    // and an empty string would pass a truthiness check as a create or
    // rename of a path with no name.
    const take = () => finish(input.value.trim() || null);
    const okBtn = el.querySelector(".dlg-ok");
    okBtn.textContent = confirm;
    okBtn.disabled = false;
    okBtn.classList.remove("danger");
    okBtn.onclick = take;
    el.querySelector(".dlg-cancel").onclick = () => finish(null);
    // Enter confirms. A <form method="dialog"> would do this natively but
    // would also make the shell submit-shaped, and a stray Enter elsewhere in
    // the page then has a form to submit.
    input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); take(); } };
    return () => {
      input.focus();
      // Select the basename only, so typing replaces the name and leaves the
      // directory. lastIndexOf returns -1 for a bare name, and -1 + 1 === 0
      // selects the whole thing, which is what a new file wants.
      input.setSelectionRange(value.lastIndexOf("/") + 1, value.length);
    };
  }, null);
}

// The paste fallback (#97), reached when the Clipboard API is missing or says
// no — and it is the half that always works, not the polite one.
//
// A <textarea> rather than `askText`'s <input>, for the case that matters: the
// text people paste into a Claude prompt is multi-line, and a single-line
// input silently drops everything after the first newline in some engines and
// flattens it in others.
//
// Enter deliberately does NOT confirm, unlike `askText`. Enter is a newline
// here, because this box exists to hold newlines; Send is the only way out,
// which is why it is a button and says what it does.
function askPasteText() {
  const el = document.getElementById("dlg-paste");
  return runDialog(el, (finish) => {
    el.querySelector(".dlg-title").textContent = "Paste";
    const lab = el.querySelector(".dlg-label");
    // A person arrives here because something was refused, which is the worst
    // moment to be terse: the instruction is the whole content of the dialog.
    lab.textContent = "Long-press the box, choose Paste, then Send.";
    lab.hidden = false;
    const input = el.querySelector(".dlg-input");
    input.value = "";
    const okBtn = el.querySelector(".dlg-ok");
    okBtn.textContent = "Send";
    okBtn.disabled = false;
    okBtn.classList.remove("danger");
    // Not `.trim()`, and not `|| null`: leading and trailing whitespace is
    // content in a paste — indentation is the obvious case — and this is the
    // one dialog whose value is bytes rather than a name.
    okBtn.onclick = () => finish(input.value === "" ? null : input.value);
    el.querySelector(".dlg-cancel").onclick = () => finish(null);
    // Focused on open, because focus is what makes the long-press offer a
    // callout at all — the thing the terminal itself cannot do.
    return () => input.focus();
  }, null);
}

// Several positive answers and a Cancel: "start in a new worktree / start
// here anyway / dismiss". Not a menu, because a menu is positioned at a
// pointer and has no title or body to say what is being asked; not a
// confirm, because a confirm has exactly one OK and the structural CSS locks
// that shape. Resolves the chosen id, or null for Cancel, Escape and the
// backdrop. The first choice takes focus, as a non-destructive confirm's OK
// does — unless `focus: "cancel"`, for a question where every answer destroys
// something (the save conflict: overwrite discards the disk's changes,
// discard-mine discards yours), so Enter destroys nothing.
//
// `bindDismiss`, optional, is handed a function that closes this dialog as if
// Cancel were pressed — for a question the server can withdraw (a worktree ask
// another browser answered first). Called only once the dialog is really
// showing, so a caller that never receives it never had a dialog to close.
//
// `detailHtml` is the one exception to "nothing here builds an HTML string":
// it is set as innerHTML, and the only caller passes the diff render.rs
// produced, which escapes every line before wrapping it. Never pass anything
// that came from the DOM or from a path here.
//
// `input`, optional, adds a single text field above the buttons — the `+`
// worktree dialog's name field (#156), the one choice-dialog caller that
// needs free text rather than a fixed set of answers. Backward compatible on
// purpose: without it this resolves a plain choice id or null exactly as
// before, so every existing caller is untouched; only when a caller passes
// `input` does a choice resolve as `{ id, value }` instead, carrying
// whatever is in the field at the moment a button was clicked. `.dlg-choice`
// is the shell every page using this dialog ships (render.rs); a page that
// doesn't (none do yet) would simply never show a field, never asking for
// one.
//
// `input.preview`, optional, is a `(value) => string` shown live in a span
// beside the field — the worktree dialog's "→ worktree-<name>", so the
// person sees the actual directory/branch name rather than working it out
// from a prefix and whatever they typed. Recomputed on every keystroke, not
// just at open, and plain text (`textContent`, same rule as everything
// else here) since the value it reads came from the field a user is
// actively typing into.
function askChoice({ title, lines = [], choices, detailHtml = "", focus = "first", bindDismiss = null, input = null }) {
  const el = document.getElementById("dlg-choice");
  return runDialog(el, (finish) => {
    el.querySelector(".dlg-title").textContent = title;
    const body = el.querySelector(".dlg-body");
    body.replaceChildren();
    for (const line of lines) {
      const p = document.createElement("p");
      p.textContent = line;
      body.appendChild(p);
    }
    const detail = el.querySelector(".dlg-detail");
    detail.innerHTML = detailHtml;
    detail.hidden = !detailHtml;
    const inputEl = el.querySelector(".dlg-choice-input");
    const previewEl = el.querySelector(".dlg-choice-input-preview");
    if (inputEl) {
      inputEl.hidden = !input;
      inputEl.placeholder = input?.placeholder || "";
      inputEl.value = input?.value || "";
      if (previewEl) {
        const preview = input?.preview || null;
        previewEl.hidden = !preview;
        previewEl.textContent = preview ? preview(inputEl.value) : "";
        inputEl.oninput = preview ? () => { previewEl.textContent = preview(inputEl.value); } : null;
      }
    }
    const buttons = el.querySelector(".dlg-buttons");
    // Cancel is in the shell; the choices are rebuilt around it each time.
    buttons.querySelectorAll(".dlg-choice").forEach((b) => b.remove());
    const cancelBtn = el.querySelector(".dlg-cancel");
    cancelBtn.onclick = () => finish(null);
    let first = null;
    for (const c of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dlg-choice";
      b.dataset.choice = c.id;
      b.textContent = c.label;
      b.onclick = () => finish(input ? { id: c.id, value: inputEl ? inputEl.value : "" } : c.id);
      buttons.appendChild(b);
      first = first || b;
    }
    if (bindDismiss) bindDismiss(() => finish(null));
    // Focus stays on the first choice button even with `input` present —
    // not the field — so "default to fork when exactly one fork option
    // exists" (the caller puts it first) means Enter actually reaches it,
    // the ordinary way a focused <button> answers Enter. The field is still
    // one Tab or click away.
    return () => (focus === "cancel" ? cancelBtn : first || cancelBtn).focus();
  }, null);
}

function askMenu({ items, x, y }) {
  const el = document.getElementById("dlg-menu");
  return runDialog(el, (finish) => {
    const list = el.querySelector(".dlg-items");
    list.replaceChildren();
    for (const it of items) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dlg-item";
      b.textContent = it.label;
      // A disabled item still says why: a menu that silently lacks the
      // command does not answer "why can't I do this here".
      if (it.disabled) b.disabled = true;
      if (it.hint) {
        const s = document.createElement("small");
        s.className = "dlg-hint";
        s.textContent = it.hint;
        b.append(s);
      }
      b.onclick = () => finish(it.id);
      list.appendChild(b);
    }
    // Focus IS the selection here — no separate highlight class. A class that
    // moves without focus leaves Enter activating whatever the browser still
    // considers focused, which is the wrong row.
    el.onkeydown = (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const btns = [...list.querySelectorAll(".dlg-item:not(:disabled)")];
      if (!btns.length) return;
      const i = btns.indexOf(document.activeElement);
      const n = (e.key === "ArrowDown" ? i + 1 : i - 1 + btns.length) % btns.length;
      btns[n].focus();
    };
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    return () => {
      // Clamped after showModal: getBoundingClientRect reads 0 while the
      // dialog is still display:none, so measuring in fill() would clamp
      // against a zero-sized box and never move anything.
      //
      // Revert-check (2026-09-05): deleting the next two lines and re-running
      // `deno run -A tests/browser/dialogs.mjs` produced exactly one failure —
      // "FAIL  a menu at the viewport edge is clamped back on screen" — with
      // every other assertion (including the other menu ones) still ok,
      // confirming this clamp is what assertion L exercises and nothing else
      // depends on it.
      const r = el.getBoundingClientRect();
      if (r.right > innerWidth - 8) el.style.left = `${Math.max(8, innerWidth - r.width - 8)}px`;
      if (r.bottom > innerHeight - 8) el.style.top = `${Math.max(8, innerHeight - r.height - 8)}px`;
      const first = list.querySelector(".dlg-item:not(:disabled)") || el;
      if (first) first.focus();
    };
  }, null);
}

// The settings dialog. Unlike the ask* shapes it stays open across several
// intents and snapshots, so it keeps its own state: which pane, which
// scope, what has been edited, and the theme the page opened with (for
// Cancel). `runDialog` still owns the modal mechanics. Everything rendered
// here comes from the snapshot through textContent/createElement — a hide
// entry or a root path is text from a config file in a cloned repository.
// Which `openSettings` call owns the dialog right now. A listener registered
// by an earlier open compares against this and does nothing.
//
// It exists because the dialog's own `close` event cannot be relied on to tear
// listeners down: measured 2026-09-05 against headless Chromium 151, a
// programmatic `el.close()` fires no `close` event at all — not for this
// shell and not for a bare `<dialog>` built in the page — so the teardown hook
// below never ran. Without this token every Settings open left its Enter
// handler on the element, and the next Enter re-sent a previous dialog's
// edits: an earlier preview of a theme, discarded by Cancel, landed in the
// config file on the next dialog's Enter.
let settingsSession = null;

/// How this copy was installed, in one phrase.
///
/// Two fields make it, and neither is enough alone: the baked channel cannot
/// tell Homebrew from a .deb from the tarball (identical bytes), and the path
/// cannot tell `cargo install` from the shell installer, because
/// `install-path = "CARGO_HOME"` puts both in ~/.cargo/bin. See
/// src/install.rs.
function installLabel(b) {
  switch (b.owner) {
    case "homebrew": return "Homebrew";
    case "system-package": return "a system package";
    case "cargo-bin":
      // Three things write here, and only the channel separates them. The
      // checkout arm covers `cargo install --git`, which the README offers
      // for building off `develop`: it clones first, so it bakes `checkout`,
      // and reading it as the shell installer contradicted the Upgrades row
      // beside it.
      if (b.channel === "cargo") return "cargo install";
      if (b.channel === "checkout") return "cargo install from git";
      if (b.channel === "release") return "the shell installer";
      return "unknown";
    case "other": return b.channel === "checkout" ? "built from a checkout" : "the release tarball";
    default: return "unknown";
  }
}

/// Who may replace this binary.
///
/// `replaceable` is a probe, not a guess — but a writable directory is not
/// permission to write into it: Homebrew's Cellar is writable and
/// overwriting it would leave `brew` describing a file that is not there.
/// So a package manager's copy reads as managed however the probe came out,
/// and only an install roost owns reads as replaceable.
function upgradesLabel(b) {
  // A checkout is nobody's to update but yours. #65 is blunt about it — "an
  // upgrade button that ran `git pull` in someone's working tree would be the
  // worst thing in this repository" — and the probe alone would say yes, since
  // a target/ directory is writable by definition.
  if (b.channel === "checkout") return "yours to rebuild";
  if (b.owner === "homebrew" || b.owner === "system-package") {
    return "whatever installed it";
  }
  if (b.replaceable === "yes") return "roost can replace this copy";
  if (b.replaceable === "no") return "not writable by roost";
  return "unknown";
}

/// The command a user must run, or `null` when there is nothing for them to
/// type.
///
/// The tarball and shell-installer lines are what roost will one day do by
/// itself for a copy it may replace (#65 step 4). Until that button exists, a
/// copy roost will replace *one day* is the user's to replace *today*, so the
/// line is shown whatever the probe said — an earlier cut withheld it to avoid
/// contradicting a button that had not shipped, and left those users with
/// nothing to type. When the button lands, the `replaceable === "yes"` case
/// is the one it takes over.
///
/// The tarball is fetched with `curl` on purpose, and named exactly: a browser
/// download is quarantined on macOS and the binary then hangs rather than
/// failing (README), and only a browser sets that attribute.
///
/// `apt upgrade` is deliberately absent. No package repository is published —
/// the `.deb` and `.rpm` are files on a releases page — so it would find
/// nothing. Both commands are shown because `.deb` and `.rpm` install to the
/// same place and nothing here knows which host this is; telling a Fedora user
/// to run `apt` is the one wrong-command case worth spending two lines to
/// avoid.
function upgradeCommand(b) {
  const known = (v) => (v && v !== "unknown" ? v : null);
  const repo = known(b.repository);
  switch (b.owner) {
    case "homebrew":
      return ["brew upgrade roost"];
    case "system-package":
      return ["sudo apt install ./roost_*.deb", "sudo dnf install ./roost-*.rpm"];
    case "cargo-bin":
      // All three live in ~/.cargo/bin; only the channel separates them.
      if (b.channel === "cargo") return ["cargo install roost --force"];
      if (b.channel === "checkout") return repo ? [`cargo install --git ${repo}`] : null;
      if (b.channel === "release") {
        return repo
          ? [`curl --proto '=https' --tlsv1.2 -LsSf ${repo}/releases/latest/download/roost-installer.sh | sh`]
          : null;
      }
      return null;
    case "other": {
      // Only a *release* tarball has a newer one to fetch; a checkout is
      // "yours to rebuild" and a source tarball of unknown provenance has no
      // download that is known to match it.
      const target = known(b.target);
      return b.channel === "release" && repo && target
        ? [`curl -LO ${repo}/releases/latest/download/roost-${target}.tar.xz`]
        : null;
    }
    default:
      return null;
  }
}

/// What About says about newer versions, from `state.settings.update`.
///
/// Step 2's five renderings, and three more from step 4 in order of
/// precedence: a swapped file whose exec failed ("restart roost to run"),
/// a skipped version, and a failed attempt appended to whatever the row
/// would otherwise say. An unknown status still renders as "could not
/// check": a status this build does not recognise is one more way of not
/// knowing.
function latestLabel(u) {
  const v = u || {};
  // The failure suffix is appended once, after the base text is chosen —
  // including after "restart roost to run": an exec failure is exactly when
  // the user needs the reason, so `installed` does not short-circuit it.
  let text;
  if (v.installed) {
    text = `restart roost to run ${v.installed}`;
  } else {
    switch (v.status) {
      case "newer": text = v.skipped === v.latest ? `${v.latest} skipped` : `${v.latest} available`; break;
      case "up-to-date": text = "up to date"; break;
      case "never": text = "not checked yet"; break;
      case "off": text = "version checks are off"; break;
      default: text = "could not check";
    }
  }
  if (v.failure) text += ` (update failed: ${v.failure})`;
  return text;
}

function openSettings(settings) {
  const el = document.getElementById("dlg-settings");
  const session = {};
  settingsSession = session;
  const themeBefore = appliedTheme;
  let view = settings;
  let pane = "settings";
  let scope = "project";
  // key → { value, clear } for this scope only; reset when the scope changes.
  let edits = new Map();
  let previewTheme = null;
  // Set between Save's intents going out and the snapshot that confirms
  // them. Spec, *Errors*: a refused write leaves the dialog open with the
  // person's values intact, so the close cannot happen on the click.
  let awaitingSave = false;

  const tabs = el.querySelector(".dlg-tabs");
  const scopeBar = el.querySelector(".dlg-scope");
  const rows = el.querySelector(".dlg-rows");
  const themes = el.querySelector(".dlg-themes");
  const about = el.querySelector(".dlg-about");
  const backup = el.querySelector(".dlg-backup");
  const okBtn = el.querySelector(".dlg-ok");
  const cancelBtn = el.querySelector(".dlg-cancel");

  const row = (k) => view.keys.find((r) => r.key === k);
  const inScope = (r) => (scope === "project" ? r.project : r.global);
  const fileName = () => (scope === "project" ? view.project_file : view.global_file);

  function renderTabs() {
    tabs.replaceChildren();
    for (const [id, label] of [["settings", "General"], ["theme", "Theme"], ["backup", "Backup"], ["about", "About"]]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "dlg-tab"; b.dataset.tab = id; b.textContent = label;
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(pane === id));
      b.onclick = () => { pane = id; render(); };
      tabs.appendChild(b);
    }
  }
  function renderScope() {
    scopeBar.replaceChildren();
    const lab = document.createElement("span"); lab.textContent = "Writing to"; scopeBar.appendChild(lab);
    // One segmented control, not two buttons with a gap between them: they are
    // two states of one choice, and the styling says so.
    const seg = document.createElement("div"); seg.className = "seg"; scopeBar.appendChild(seg);
    for (const [id, label] of [["project", "Project"], ["global", "Global"]]) {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.scope = id; b.textContent = label;
      b.setAttribute("aria-pressed", String(scope === id));
      b.onclick = () => {
        if (scope === id) return;
        scope = id;
        edits = new Map();
        // A theme pick lives in `edits` like every other row, so the switch
        // discards it — but unlike the others it has already repainted the
        // page. Undo the paint here or Save writes nothing and the dialog
        // closes over a preview it never kept.
        if (previewTheme) { applyTheme(themeBefore); previewTheme = null; }
        render();
      };
      seg.appendChild(b);
    }
    const f = document.createElement("span"); f.className = "file"; f.textContent = fileName(); scopeBar.appendChild(f);
  }
  function hintFor(r) {
    if (r.writable.length === 0) return "read-only — edit it by hand in the global config file";
    if (scope === "project" && !r.writable.includes("project")) return "global only";
    // Derive the source only from scopes this key is writable in: a key not
    // writable in project scope must never claim "from project" merely
    // because a project file happens to set it (a hand-edited or stale
    // value there is not what's actually in effect).
    const fromProject = r.writable.includes("project") && r.project !== null;
    const src = fromProject ? "from project" : r.global !== null ? "from global" : "default";
    const tail = r.reload ? " · applies elsewhere on reload" : "";
    return `${src}${tail}`;
  }
  function control(r) {
    const cur = edits.has(r.key) ? edits.get(r.key).value : (inScope(r) ?? r.effective);
    if (r.kind === "bool") {
      const c = document.createElement("input"); c.type = "checkbox"; c.checked = cur === true;
      c.onchange = () => { edits.set(r.key, { value: c.checked, clear: false }); };
      return c;
    }
    if (r.kind === "int") {
      // A number, not its text: the server refuses a quoted "15" for an
      // integer key rather than write a string into the file. A field that
      // does not hold a whole number yet records no edit, so Save sends the
      // last good value or nothing — never NaN.
      const i = document.createElement("input"); i.type = "number"; i.step = "1"; i.value = String(cur ?? "");
      if (r.key === "code_font_size") { i.min = "10"; i.max = "24"; }
      i.oninput = () => {
        const n = Number(i.value);
        if (i.value.trim() !== "" && Number.isInteger(n)) edits.set(r.key, { value: n, clear: false });
        else edits.delete(r.key);
      };
      return i;
    }
    if (r.kind === "list") {
      const t = document.createElement("textarea"); t.value = (Array.isArray(cur) ? cur : []).join("\n");
      t.oninput = () => { edits.set(r.key, { value: t.value.split("\n").map((s) => s.trim()).filter(Boolean), clear: false }); };
      return t;
    }
    const i = document.createElement("input"); i.type = "text"; i.value = String(cur ?? "");
    i.oninput = () => { edits.set(r.key, { value: i.value.trim(), clear: false }); };
    return i;
  }
  // Human labels for the keys. The key itself stays visible beside the label
  // in the mono face: it is what you would type into the file.
  const LABELS = {
    code_font_size: "Code font size",
    hide: "Hidden names", show_hidden: "Show dot-files", autosave: "Autosave", follow_tree: "Tree follows the open file", read_when_watching: "Read notices you are watching",
    share_selection: "Share selection with Claude", worktree_prompt: "Offer a worktree for a second Claude",
    relaunch: "Restart agents when a project opens",
    version_check: "Check for a newer roost",
    allowed_origins: "Allowed origins", max_upload_bytes: "Upload limit", ide: "IDE connection", roots: "Project roots",
  };
  function rowFor(r) {
    const div = document.createElement("div");
    div.className = "dlg-row"; div.dataset.key = r.key; div.dataset.kind = r.kind;
    const writable = r.writable.includes(scope);
    // Dimmed only when a control exists and cannot be used in this scope;
    // a read-only row is information, and reads at full strength.
    if (!writable && r.writable.length > 0) div.classList.add("disabled");
    // Text column: label + key, the source tag and Clear on the same line,
    // then the one-sentence doc. Control column: the switch or field.
    const text = document.createElement("div"); text.className = "text";
    const line = document.createElement("div"); line.className = "line";
    const lab = document.createElement("label"); lab.textContent = LABELS[r.key] || r.key; line.appendChild(lab);
    const key = document.createElement("code"); key.className = "key"; key.textContent = r.key; line.appendChild(key);
    const cleared = (edits.get(r.key) || {}).clear;
    const hintText = cleared ? "will be cleared on Save" : hintFor(r);
    // "default" is the quiet state and says nothing; a tag marks anything else.
    if (r.writable.length > 0 && hintText !== "default") {
      const hint = document.createElement("span"); hint.className = "hint"; hint.textContent = hintText; line.appendChild(hint);
    }
    if (writable && inScope(r) !== null && !cleared) {
      const clr = document.createElement("button"); clr.type = "button"; clr.className = "clear"; clr.textContent = "Clear";
      clr.title = `remove ${r.key} from ${fileName()} so the inherited value applies`;
      clr.onclick = () => { edits.set(r.key, { value: null, clear: true }); render(); };
      line.appendChild(clr);
    }
    text.appendChild(line);
    const doc = document.createElement("div"); doc.className = "doc"; doc.textContent = r.doc; text.appendChild(doc);
    div.appendChild(text);
    if (r.writable.length === 0) {
      // A read-only value reads better under its doc than squeezed into the
      // control column: origins and paths are long.
      div.classList.add("ro-row");
      const ro = document.createElement("div"); ro.className = "ro";
      const v = Array.isArray(r.effective) ? r.effective.join("\n") : String(r.effective);
      ro.textContent = v || "none set";
      if (!v) ro.classList.add("empty");
      text.appendChild(ro);
    } else {
      const c = control(r); c.disabled = !writable; div.appendChild(c);
    }
    return div;
  }
  function renderRows() {
    rows.replaceChildren();
    // The parse error of a config file roost could not read, at the top of
    // the pane. Without it the dialog silently shows the *other* file's
    // values over a file nothing here can fix, and every Save is refused
    // with no visible reason.
    const warn = document.createElement("div");
    warn.className = "dlg-warning";
    warn.textContent = view.warning || "";
    warn.hidden = !view.warning;
    rows.appendChild(warn);
    // The theme is chosen on the Theme pane, which carries its source line
    // and Clear; a text field for it here only invited typos.
    const editable = view.keys.filter((r) => r.key !== "theme" && r.writable.length > 0);
    const readOnly = view.keys.filter((r) => r.writable.length === 0);
    for (const r of editable) rows.appendChild(rowFor(r));
    // One note for the read-only group instead of the same sentence on
    // every row: these protect the host, so no page may write them.
    const group = document.createElement("div"); group.className = "dlg-group";
    const gh = document.createElement("div"); gh.className = "title"; gh.textContent = "Set by hand"; group.appendChild(gh);
    const gn = document.createElement("div"); gn.className = "hint";
    gn.textContent = `These protect the host, so no page can change them: edit ${view.global_file} — the global config file.`;
    group.appendChild(gn);
    rows.appendChild(group);
    for (const r of readOnly) rows.appendChild(rowFor(r));
  }
  function renderThemes() {
    themes.replaceChildren();
    const t = row("theme");
    const current = previewTheme || (t || {}).effective;
    // Where the current theme comes from, and Clear when this scope's file
    // sets it — the Settings pane has no theme row, so this is its home.
    if (t) {
      const src = document.createElement("div"); src.className = "theme-source";
      const cleared = (edits.get("theme") || {}).clear;
      const txt = document.createElement("span");
      const fmt = (v) => (v === null || v === undefined ? "—" : String(v));
      // What is in effect and where it comes from; the other scopes only
      // when they set something, so the line is not a table of dashes.
      const others = [];
      if (t.project !== null && t.project !== current) others.push(`project sets ${fmt(t.project)}`);
      if (t.global !== null && t.global !== current) others.push(`global sets ${fmt(t.global)}`);
      txt.textContent = cleared
        ? "theme will be cleared on Save"
        : `${current} — ${hintFor(t)}${others.length ? " (" + others.join(", ") + ")" : ""}`;
      src.appendChild(txt);
      if (t.writable.includes(scope) && inScope(t) !== null && !cleared) {
        const clr = document.createElement("button"); clr.type = "button"; clr.className = "clear"; clr.textContent = "Clear";
        clr.title = `remove theme from ${fileName()} so the inherited theme applies`;
        clr.onclick = () => {
          if (previewTheme) { applyTheme(themeBefore); previewTheme = null; }
          edits.set("theme", { value: null, clear: true }); renderThemes();
        };
        src.appendChild(clr);
      }
      themes.appendChild(src);
    }
    for (const [kind, title] of [["roost", "roost themes"], ["daisy", "daisyUI themes"]]) {
      const h = document.createElement("h3"); h.textContent = title; themes.appendChild(h);
      const grid = document.createElement("div"); grid.className = "dlg-tiles";
      for (const t of view.themes.filter((x) => x.kind === kind)) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "dlg-tile"; b.dataset.name = t.name;
        b.setAttribute("aria-pressed", String(t.name === current));
        if (kind === "daisy") b.dataset.theme = t.name;
        else { b.style.background = t.bg; b.style.color = t.fg; b.style.setProperty("--tile-accent", t.accent); }
        const name = document.createElement("span"); name.textContent = t.name; b.appendChild(name);
        const sw = document.createElement("span"); sw.className = "swatch"; b.appendChild(sw);
        b.onclick = () => { previewTheme = t.name; applyTheme(t.name); edits.set("theme", { value: t.name, clear: false }); renderThemes(); };
        grid.appendChild(b);
      }
      themes.appendChild(grid);
    }
    // daisyUI tiles resolve their colours from the vendored variables, which
    // are only linked when a daisyUI theme is active; make sure they exist.
    if (!document.getElementById("theme-daisy")) {
      const l = document.createElement("link"); l.id = "theme-daisy"; l.rel = "stylesheet"; l.href = "/static/vendor/daisyui-themes.css";
      document.head.insertBefore(l, document.head.firstChild);
    }
  }
  /// What this binary is. `#56`: roost is deployed by building it and copying
  /// a binary about, and nothing in the UI could answer "is this the thing I
  /// built?" — a question this project has already got wrong twice (CLAUDE.md,
  /// "Verify, don't trust") and once more on 2026-09-10, when a phone was
  /// reported as still broken after a fix it had never fetched.
  /// The four rows are `.dlg-row`s like every other pane's, so the label
  /// column, the doc line under it and the fixed right-hand column all line up
  /// with General — a settings dialog with a pane that lays itself out
  /// differently reads as a different dialog. The values are values, not
  /// settings, so the right column carries text rather than a control.
  const ABOUT_ROWS = [
    ["Version", "version", "The release this binary was built from."],
    ["Latest", "latest",
      "The newest version published to crates.io, checked once a day (once an hour after a failed check) when you open roost. Nothing is downloaded."],
    ["Commit", "commit", "Marked -dirty when the tree had uncommitted changes, and ? when git could not say."],
    ["Built", "built", "When this binary was compiled, in your timezone."],
    ["Repository", "repository", "Where the source is."],
    ["Installed", "install",
      "How this copy got here. Read from where the binary sits, because Homebrew, a system package and the release tarball are the same bytes."],
    ["Upgrades", "upgrades",
      "Whether roost could replace this copy itself, or whatever installed it owns that."],
    ["Upgrade", "command",
      "Run this to get a newer one. Where a package is named, download it first: no package repository is published. A tarball is fetched with curl on purpose \u2014 a browser download is quarantined on macOS and the binary then hangs."],
  ];

  function renderAbout() {
    about.replaceChildren();
    const b = (view && view.build) || {};
    const u = (view && view.update) || {};
    const value = (kind) =>
      kind === "command" ? (upgradeCommand(b) || []).join(" / ")
      : kind === "built" ? fmtBuilt(b.built_epoch)
      : kind === "install" ? installLabel(b)
      : kind === "upgrades" ? upgradesLabel(b)
      : kind === "latest" ? latestLabel(u)
      : (b[kind] || "unknown");
    for (const [label, kind, doc] of ABOUT_ROWS) {
      // The only row that is not always there: absent where there is nothing
      // to type — a checkout, an unknown owner, or a tarball whose target or
      // repository the build did not record.
      if (kind === "command" && !upgradeCommand(b)) continue;
      const r = document.createElement("div");
      r.className = "dlg-row";
      const text = document.createElement("div"); text.className = "text";
      const line = document.createElement("div"); line.className = "line";
      const l = document.createElement("label"); l.textContent = label; line.appendChild(l);
      text.appendChild(line);
      const d = document.createElement("div"); d.className = "doc"; d.textContent = doc;
      text.appendChild(d);

      const v = value(kind);
      const cell = document.createElement("div");
      // `unknown` is a real answer here — a release tarball has no `.git` —
      // so it is set back like a placeholder rather than shown as a value.
      cell.className = "aboutval" + (v === "unknown" ? " empty" : "");
      if (kind === "command") {
        // <code> per line, built as elements: a command is data on this page
        // like every other value here.
        // `|| []` is not defensive habit: without it, removing the skip above
        // throws mid-render, and because this is the last row the six before it
        // are already in the DOM — so a crash looks exactly like the row being
        // correctly absent. A revert check found that; the empty row this
        // renders instead is visible, and asserted against.
        for (const line of upgradeCommand(b) || []) {
          const c = document.createElement("code");
          c.textContent = line;
          cell.appendChild(c);
        }
      } else if (kind === "repository" && v !== "unknown") {
        const a = document.createElement("a");
        a.href = v; a.textContent = "GitHub";
        a.target = "_blank"; a.rel = "noopener noreferrer";
        a.title = v;
        cell.appendChild(a);
      } else if (kind === "latest") {
        cell.textContent = v;
        // The action lives where the wondering happens. One dialog at a time,
        // so the settings dialog closes first, through the hook the open
        // dialog exposes; `finish` is not in scope here.
        if (u.offer && u.status === "newer" && u.skipped !== u.latest && !u.installed) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "dlg-upd";
          btn.textContent = u.failure ? "Retry" : "Update";
          btn.onclick = () => {
            const so = settingsOpen;
            if (so && so.close) so.close();
            openUpdate(view);
          };
          cell.appendChild(btn);
        }
      } else {
        cell.textContent = v;
      }
      r.append(text, cell);
      about.appendChild(r);
    }
  }

  /// A build time as the reader's own local time. `0` means the build script
  /// could not tell, which is a real answer and must not render as 1970.
  function fmtBuilt(epoch) {
    if (!epoch) return "unknown";
    try { return new Date(epoch * 1000).toLocaleString(); } catch { return "unknown"; }
  }


  // ------------------------------------------------------------- backup pane
  //
  // #18 step 3. Two halves with very different risk, so they look different:
  // a download, and a restore that always shows what it would do first.
  //
  // `withConversations` is deliberately **not** remembered — not in
  // localStorage, not in `session`, not across a tab switch within one opening
  // of this dialog. #18: a backup that includes transcripts must be "explicit,
  // opt-in per project, and never a default", and warns that the dangerous
  // shape is one "configured once and forgotten". A checkbox that comes back
  // ticked is that shape. It resets every time this pane is drawn, so the
  // warning beside it is read by whoever ticks it.
  let restoreFile = null;      // the uploaded archive's name, once it is there
  let restoreLines = [];       // the last report from the server
  let restoreRefused = null;
  let restoreBusy = false;

  function renderBackup() {
    backup.replaceChildren();
    const withConversations = { on: false };

    const section = (title, doc) => {
      const g = document.createElement("div"); g.className = "dlg-group";
      const t = document.createElement("div"); t.className = "title"; t.textContent = title;
      const h = document.createElement("div"); h.className = "hint"; h.textContent = doc;
      g.append(t, h); backup.appendChild(g); return g;
    };

    section(
      "Download a backup",
      "The layout of this project — its panes, tabs and terminals — as one file you keep.",
    );

    const optRow = document.createElement("div"); optRow.className = "dlg-row";
    const optText = document.createElement("div"); optText.className = "text";
    const optLine = document.createElement("div"); optLine.className = "line";
    const optLab = document.createElement("label");
    optLab.textContent = "Include conversations";
    optLine.appendChild(optLab);
    optText.appendChild(optLine);
    const optDoc = document.createElement("div"); optDoc.className = "doc";
    // The sentence #18 asks for, next to the control rather than in a doc
    // nobody opens: this is the switch that moves the highest-value file on
    // the machine off it.
    optDoc.textContent =
      "Every prompt, every file Claude read, and every command it ran and its output. "
      + "Off unless you tick it, every time.";
    optText.appendChild(optDoc);
    const optBox = document.createElement("input");
    optBox.type = "checkbox"; optBox.className = "bk-conversations";
    optBox.checked = false;
    optBox.onchange = () => { withConversations.on = optBox.checked; };
    optRow.append(optText, optBox);
    backup.appendChild(optRow);

    const dl = document.createElement("button");
    dl.type = "button"; dl.className = "bk-download"; dl.textContent = "Download";
    dl.onclick = () => {
      // A plain navigation, so the browser's own download machinery handles a
      // large file — no blob in memory, and the progress bar is the one the
      // user already knows.
      const q = withConversations.on ? "?conversations=1" : "";
      window.location.href = `/frag/${PROJECT_URL}/backup${q}`;
    };
    backup.appendChild(dl);

    section(
      "Restore from a backup",
      "Choose an archive. roost shows exactly what it would do before it does any of it.",
    );

    const pick = document.createElement("input");
    pick.type = "file"; pick.className = "bk-file"; pick.accept = ".roostbak";
    pick.onchange = () => {
      const f = pick.files && pick.files[0];
      if (!f) return;
      restoreBusy = true; restoreLines = []; restoreRefused = null; render();
      // Uploaded under a name of this moment, not the file's own.
      //
      // `POST /upload` refuses a name that is already in the project — it never
      // overwrites, which is right and must stay. But the archive of a restore
      // is exactly the file a person picks twice: once for the dry run they
      // read and then thought better of, once for the real thing an hour later.
      // Under its own name the second attempt fails with "already exists",
      // which is a true sentence about a file they did not know roost had kept
      // and no help at all.
      //
      // So the copy is stamped. It never collides, it never overwrites, and the
      // report names it so it can be deleted — roost does not delete it,
      // because removing a file because we finished reading it is the move
      // CLAUDE.md's table is eleven rows of.
      const stem = f.name.replace(/\.roostbak$/, "").replace(/[^A-Za-z0-9._-]/g, "-");
      const name = `${stem}-${Date.now()}.roostbak`;
      postFiles(`/upload/${PROJECT_URL}`, [new File([f], name)], `upload ${name}`, (ok) => {
        restoreBusy = false;
        if (!ok) { restoreRefused = `${name} did not upload`; return render(); }
        restoreFile = name;
        restoreBusy = true;
        // The dry run always comes first. The user never sends a restore they
        // have not seen a listing for.
        send({ t: "RestoreWorkspace", file: name, dry_run: true });
        render();
      });
    };
    backup.appendChild(pick);

    if (restoreBusy) {
      const b = document.createElement("div"); b.className = "hint bk-busy";
      b.textContent = "Working…";
      backup.appendChild(b);
    }

    if (restoreRefused) {
      const r = document.createElement("div");
      r.className = "dlg-warning bk-refused";
      r.textContent = restoreRefused;
      backup.appendChild(r);
    }

    if (restoreLines.length) {
      const list = document.createElement("div"); list.className = "bk-report";
      for (const line of restoreLines) {
        const p = document.createElement("div"); p.className = "bk-line";
        // textContent: every one of these carries a path from the server.
        p.textContent = line;
        list.appendChild(p);
      }
      backup.appendChild(list);
    }

    // The second click, and only after a listing has come back. A restore
    // button that is available before the dry run would let someone restore an
    // archive they have not looked at, which is the whole thing the dry run is
    // for.
    if (restoreFile && restoreLines.length && !restoreRefused && !restoreBusy) {
      const go = document.createElement("button");
      go.type = "button"; go.className = "bk-restore danger";
      go.textContent = "Restore now";
      go.onclick = () => {
        restoreBusy = true; render();
        send({ t: "RestoreWorkspace", file: restoreFile, dry_run: false });
      };
      backup.appendChild(go);
    }
  }

  function render() {
    renderTabs(); renderScope();
    rows.hidden = pane !== "settings";
    themes.hidden = pane !== "theme";
    about.hidden = pane !== "about";
    backup.hidden = pane !== "backup";
    // Nothing on this pane is editable, so the two controls that exist for
    // editing have nothing to say: the scope switch chooses which file a
    // change is written to, and Save writes it. Offering "Save" over four
    // read-only values invites the question of what it would save.
    // Backup joins About here for the same reason: nothing on it is written
    // by Save. Its two actions carry their own buttons, because a download and
    // a restore are not the same gesture as "apply these fields".
    const readOnlyPane = pane === "about" || pane === "backup";
    scopeBar.hidden = readOnlyPane;
    cancelBtn.textContent = readOnlyPane ? "Close" : "Cancel";
    okBtn.hidden = readOnlyPane;
    if (pane === "settings") renderRows();
    else if (pane === "theme") renderThemes();
    else if (pane === "backup") renderBackup();
    else renderAbout();
  }

  return runDialog(el, (finish) => {
    settingsOpen = {
      onRestoreReport(ev) {
        restoreBusy = false;
        restoreRefused = ev.refused || null;
        restoreLines = ev.lines || [];
        // A real restore is finished: the archive it used should not be
        // offerable a second time without a fresh listing, because the plan
        // that listing described has already been carried out and the next one
        // would be computed against a different machine state.
        if (!ev.dry_run) restoreFile = null;
        pane = "backup";
        render();
      },
      onSnapshot(s) {
        view = s;
        if (awaitingSave) {
          // This snapshot is what the write produced, which is the only
          // confirmation there is that it landed.
          endSession();
          settingsOpen = null;
          finish(true);
          return;
        }
        // Re-render only what is not being typed into: rows keep the
        // person's edits (they live in `edits`, re-applied by control()),
        // and hints/source labels are what a fresh snapshot changes.
        render();
      },
      // app.js calls this from its `case "Error"`, beside the banner. A
      // refused write must leave everything exactly as it was — the edits,
      // the preview, the pane — so the fix is one correction away.
      onError() {
        if (!awaitingSave) return;
        awaitingSave = false;
        okBtn.disabled = false;
      },
      close() { finish(false); },
    };
    okBtn.textContent = "Save"; okBtn.disabled = false; okBtn.classList.remove("danger");
    const save = () => {
      if (awaitingSave) return;
      let sent = 0;
      for (const [key, e] of edits) {
        const r = row(key);
        if (!r || !r.writable.includes(scope)) continue;
        send({ t: "SetSetting", scope, key, ...(e.clear ? {} : { value: e.value }) });
        sent++;
      }
      // Nothing to wait for: no intent went out, so no snapshot is coming.
      if (sent === 0) {
        endSession();
        settingsOpen = null;
        finish(true);
        return;
      }
      // Stay open until the snapshot confirms the write (onSnapshot above)
      // or an Error refuses it (onError above). The theme stays as previewed
      // either way — on success it is what was written, on refusal it is
      // still what the person picked and can Save again.
      awaitingSave = true;
      okBtn.disabled = true;
    };
    okBtn.onclick = save;
    // "Enter saves" (spec, *The dialog*): nothing in here destroys, so the
    // key that means "yes" everywhere else means it here too. Not from a
    // textarea, where Enter is the list separator the control is built
    // around, and not from a button, which the browser already activates on
    // Enter — routing those through Save would make Cancel save.
    const onKeydown = (e) => {
      if (settingsSession !== session) return; // a listener that outlived its dialog
      if (e.key !== "Enter" || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "BUTTON")) return;
      e.preventDefault();
      save();
    };
    el.addEventListener("keydown", onKeydown);
    // Every exit this file controls goes through here. The `close` listener
    // below calls it too, for a browser that does fire the event; the token
    // is what makes the exits it cannot see (Escape, the backdrop) harmless.
    const endSession = () => {
      if (settingsSession === session) settingsSession = null;
      el.removeEventListener("keydown", onKeydown);
    };
    cancelBtn.onclick = () => { endSession(); settingsOpen = null; if (previewTheme) applyTheme(themeBefore); finish(false); };
    // Escape and the backdrop go through runDialog's own finish; hook the
    // revert onto the dialog's close so every exit restores the preview.
    el.addEventListener("close", function onClose() {
      // The event may not be ours. A `close` queued by a *previous* session is
      // delivered after this one has opened, and it dispatches to every
      // listener attached by then — including this one, which is why guarding
      // on the session token alone is not enough: this session's own handler
      // answers "yes, mine" to the previous session's event.
      //
      // `el.open` is what separates them. If the dialog is open right now,
      // this close is not about the session that is showing.
      if (el.open) return;
      el.removeEventListener("close", onClose);
      // `close` is delivered asynchronously — `el.close()` queues it rather
      // than dispatching inline — so a close followed by a reopen inside the
      // same turn runs THIS handler after the next session has already
      // installed itself. Nulling `settingsOpen` there kills the live
      // session: app.js gates both `onSnapshot` and `onError` on it, so the
      // confirming snapshot never reaches the dialog and it sits open with
      // Save disabled, for good.
      //
      // That is the mechanism behind #49. The symptom was a different
      // assertion failing almost every run of settings.mjs, always in a later
      // section, because the wedged dialog is only noticed by whatever the
      // next section happens to do with it.
      //
      // `settingsSession` is the token that already exists for exactly this —
      // `endSession` checks it — and it has to be read BEFORE `endSession`
      // clears it.
      const mine = settingsSession === session;
      endSession();
      if (mine && settingsOpen) { settingsOpen = null; if (previewTheme) applyTheme(themeBefore); }
    }, { once: false });
    render();
    return () => tabs.querySelector(".dlg-tab").focus();
  }, false);
}

/// The update dialog: `roost 0.5.3 is available — you are running 0.5.2`.
/// Update / Later / Skip for a copy roost may replace; the command About
/// already shows, as copyable text, plus Later / Skip for every other
/// shape. A checkout never gets here (`updateWanted` in app.js).
///
/// Escape closes it and nothing else: a running pipeline continues, the
/// mark stays, and the row shows the outcome. After "restarting" the page
/// reloads on the next control reconnect (app.js), so this dialog is the
/// last thing the old process paints.
///
/// Unlike `settingsOpen`, there is no `onSnapshot` hook: a `State` while
/// this is open cannot change `u.offer`/`u.latest` mid-flight (this client
/// is the only one running an update, and the fields it read are already
/// pinned into `u`/`b` above), so the title and body can go stale only in
/// ways `onProgress` already covers — nothing here depends on a fresher
/// settings snapshot to stay correct.
function openUpdate(settings, opts) {
  const el = document.getElementById("dlg-update");
  // Opened by itself (`renderUpdateMark`), the dialog lands while the user
  // may be typing in a terminal; with focus on Update, the next Enter or
  // Space would start download→swap→exec. So a self-opened dialog focuses
  // Later, and only one the user asked for — the mark, About's button —
  // focuses Update.
  const selfOpened = !!(opts && opts.selfOpened);
  const u = (settings && settings.update) || {};
  const b = (settings && settings.build) || {};
  return runDialog(el, (finish) => {
    el.querySelector(".dlg-title").textContent = `roost ${u.latest} is available — you are running ${b.version}`;
    const body = el.querySelector(".dlg-body");
    body.replaceChildren();
    const cmd = el.querySelector(".dlg-cmd");
    const progress = el.querySelector(".dlg-progress");
    progress.hidden = true;
    progress.textContent = "";
    const ok = el.querySelector(".dlg-ok");
    const later = el.querySelector(".dlg-later");
    const skip = el.querySelector(".dlg-skip");
    skip.textContent = `Skip ${u.latest}`;
    ok.disabled = false; later.disabled = false; skip.disabled = false;
    const p = document.createElement("p");
    if (u.installed) {
      // The new file is already in place and only the exec failed: a second
      // Update would download the same release again. About's row says the
      // same thing; the failure, if any, stays visible below it.
      cmd.hidden = true;
      ok.hidden = true;
      p.textContent = `restart roost to run ${u.installed}`;
      if (u.failure) { progress.hidden = false; progress.textContent = `update failed: ${u.failure}`; }
    } else if (u.offer) {
      cmd.hidden = true;
      ok.hidden = false;
      ok.textContent = u.failure ? "Retry" : "Update";
      p.textContent = "roost downloads the release, verifies its signature, checks that it runs, swaps the file and restarts itself. Terminals survive; this page reloads.";
      if (u.failure) { progress.hidden = false; progress.textContent = `update failed: ${u.failure}`; }
    } else {
      ok.hidden = true;
      const lines = upgradeCommand(b) || [];
      cmd.hidden = lines.length === 0;
      cmd.textContent = lines.join("\n");
      p.textContent = lines.length
        ? "This copy is upgraded by whatever installed it. Run:"
        : "This copy is upgraded by whatever installed it.";
    }
    body.appendChild(p);
    ok.onclick = () => {
      ok.disabled = true; later.disabled = true; skip.disabled = true;
      progress.hidden = false;
      progress.textContent = "starting…";
      // The server execs over this process once the swap succeeds, so any
      // edit still sitting in the debounce would never reach disk. Frames on
      // one socket are read in order by the server, so flushing every
      // pending edit before the Update intent is enough to guarantee they
      // land first — no need to wait for a reply.
      for (const rel of Array.from(pendingEdits.keys())) pushEdit(rel);
      send({ t: "Update" });
    };
    later.onclick = () => { send({ t: "DeferUpdate" }); finish("later"); };
    skip.onclick = () => { send({ t: "SkipUpdate", version: u.latest }); finish("skip"); };
    updateOpen = {
      onProgress(ev) {
        // Typing does not stop once Update is clicked. Re-flush on every
        // phase so an edit made during download/verify/unpack/probe/swap
        // is not still sitting in the debounce when `restarting` reloads
        // the page — the only window left after this is between the last
        // progress frame and the exec itself, and the reload that follows
        // restores buffer text from what the server actually persisted,
        // not from what was left in an unsent debounce.
        for (const rel of Array.from(pendingEdits.keys())) pushEdit(rel);
        progress.hidden = false;
        if (ev.phase === "failed") {
          progress.textContent = `update failed: ${ev.detail}`;
          ok.disabled = false; ok.textContent = "Retry";
          later.disabled = false; skip.disabled = false;
        } else if (ev.phase === "refused") {
          progress.textContent = ev.detail === "already updating" ? "already updating" : `not updated: ${ev.detail}`;
          later.disabled = false; skip.disabled = false;
        } else if (ev.phase === "restarting") {
          progress.textContent = "restarting roost…";
        } else {
          progress.textContent = `${ev.phase}…`;
        }
      },
    };
    return () => (ok.hidden || selfOpened ? later : ok).focus();
  }, "dismissed").then((v) => { updateOpen = null; return v; });
}
