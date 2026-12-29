# Browser tests

`cargo test` cannot reach `static/app.js`. Everything the browser does — the
websockets, the xterm instance, the reconnect logic, the tab lifecycle — is
invisible to all 300 Rust tests, and this project has already shipped defects
that lived exactly there. CLAUDE.md's *dev/prod substitution trap* lists four,
one of which ("no browser: saving was completely broken") was found by hand
against a real browser after the suite was green.

These tests drive a real Chromium over the DevTools Protocol against a real
roost with real `dtach`.

## Running

```bash
deno run -A tests/browser/reconnect.mjs   # terminal survives a dead connection
deno run -A tests/browser/upload.mjs      # file upload and image paste
deno run -A tests/browser/video.mjs     # a screencast plays in a video tab and seeks; the raw route answers ranges (needs ffmpeg)
deno run -A tests/browser/image.mjs     # a PNG past 2 MB opens, fitted to the pane; bmp, avif, apng and jfif open too (needs ffmpeg)
deno run -A tests/browser/sqlite.mjs    # a database opens as a tab; rows page, sort, edit, add and delete; a stale edit is refused (needs python3)
deno run -A tests/browser/html.mjs      # an HTML report renders sandboxed with its relative CSS and JS, and cannot reach roost
deno run -A tests/browser/json.mjs      # a .json edits by default; 👁 shows it indented and foldable, and the file is unchanged
deno run -A tests/browser/paneicons.mjs   # the per-pane header controls
deno run -A tests/browser/mdlinks.mjs     # markdown preview links/images, and the image-tab edit refusal
deno run -A tests/browser/mdhtml.mjs    # a GitHub-style README's raw HTML: images fetch, details fold, nothing executes
deno run -A tests/browser/dotfiles.mjs    # the tree pane's dotfile toggle
deno run -A tests/browser/claudehooks.mjs # the bell's Claude-hooks switch: mark, row, confirmation, the file it writes, and the mirror
deno run -A tests/browser/altscreen.mjs  # a full-screen app's screen survives an attachment
deno run -A tests/browser/modes.mjs      # and so do the modes it declared once
deno run -A tests/browser/copyselect.mjs # selecting copies, and OSC 52 copies too
deno run -A tests/browser/save.mjs       # cmd/ctrl-s saves whether or not the editor has focus
deno run -A tests/browser/autosave.mjs   # the editor writes itself out, and stops when the file diverges
deno run -A tests/browser/tabwrap.mjs    # the tab strip wraps, and re-fits the terminal under it
deno run -A tests/browser/shiftenter.mjs # shift+enter sends LF, so Claude inserts a newline
deno run -A tests/browser/hledit.mjs     # a code file stays highlighted while you edit it
deno run -A tests/browser/diffwrap.mjs   # a diff scrolls sideways, and every row's colour spans it
deno run -A tests/browser/edit-by-default.mjs # clicking a text file opens an editor, not a preview
deno run -A tests/browser/preview-follows.mjs # a previewed file follows the file on disk
deno run -A tests/browser/buffer-lifecycle.mjs # navigating a file is not an edit; undoing one comes back clean
deno run -A tests/browser/termlinks.mjs # a printed path or URL is a link only while the modifier is held
deno run -A tests/browser/ide.mjs       # openDiff's proposal tab (Accept/Reject) and the Alt+K mention keybinding
deno run -A tests/browser/claudeterm.mjs # the ✻ button: a terminal with claude typed in, hidden when claude is not installed
deno run -A tests/browser/resume.mjs     # the offer to continue the Claude a reboot interrupted (#18 step 2): where the button renders, and what each way of activating the placeholder asks for
deno run -A tests/browser/claudemenu.mjs # the ✻ menu: New plus this project's past conversations, and no menu at all when there are none (needs its own HOME — the history is Claude Code's directory, not roost's)
deno run -A tests/browser/chatagents.mjs # the chat: an Agent card opens its subagent's conversation, live, nested, and back climbs out one level at a time (fake claude, its own HOME)
deno run -A tests/browser/worktrees.mjs # the header's worktree switcher chip + panel
deno run -A tests/browser/longpress.mjs  # phone: a long-press is the tree's right-click; a folder can be sent to Claude; upload stays on the Files pane
deno run -A tests/browser/worktree-launch.mjs # the ✻ prompt, worktree creation into a second tab, switcher state and removal; needs a real CDP click for window.open
deno run -A tests/browser/worktree-rehome.mjs # Claude's WorktreeCreate hook end to end: ask, approve, re-home, close and fork (#156)
deno run -A tests/browser/outside.mjs    # a worktree outside roost's roots: the persistent appeared banner, Allow… into a virtual URL, and Revoke — from the switcher and the overview (#188)
deno run -A tests/browser/projorder.mjs # the front page lists the last used project first; the A–Z button sorts by name, ignoring case, and is remembered
deno run -A tests/browser/overview.mjs   # the front page (/): live session list, clicking one focuses it, ?at= reaches the picker, and selecting a project narrows/widens the session list
deno run -A tests/browser/claudetab.mjs  # a terminal tab running a Claude wears the Claude mark: the /proc watcher, the data-claude attribute, and the CSS that turns it into a different picture
deno run -A tests/browser/changes.mjs    # the Changes pane and the header chip follow the working tree, not just `.git/index`
deno run -A tests/browser/vanished.mjs   # a file deleted or moved out of the project from under an open tab: no empty editor, and unsaved work survives
deno run -A tests/browser/renamed.mjs    # a file renamed *inside* the project: the tab follows it, with its unsaved work
deno run -A tests/browser/closeproject.mjs # Close Project ends the shells *and* clears their tabs, so reopening shows no ghosts
deno run -A tests/browser/search.mjs     # the search overlay (⇧⌃F), its results, and landing on a line
deno run -A tests/browser/themes.mjs     # a daisyUI theme name reaches paint through data-theme and the bridge; a roost theme is untouched
deno run -A tests/browser/settings.mjs   # the settings dialog: live theme preview, Save/Cancel, both scopes, read-only keys refused
deno run -A tests/browser/projnames.mjs # a project called `moj projekt` (or gtk+, a#b, 100%) can be made, opened and worked in
deno run -A tests/browser/roots.mjs      # no roots: the front page explains and Add path works; + adds another; a bad path is refused
deno run -A tests/browser/version.mjs    # the About Latest row: five renderings, and the harness's off switch
deno run -A tests/browser/update.mjs     # the update mark, dialog, Later/Skip, and the About row's button (#65 step 4); plants a fresh check.json so no request fires
deno run -A tests/browser/nonascii.mjs   # the editor's non-ASCII indicator and highlight toggle: count, accent, marks under the glyphs, cap, persistence
deno run -A tests/browser/notices.mjs    # the bell panel holds only this project's notices, and Clear empties only what it shows
deno run -A tests/browser/dialogs.mjs    # the dialog primitive: askConfirm/askText/askMenu's exits, focus restoration, and a guard that no code path reaches a native confirm/prompt/alert
deno run -A tests/browser/closetab.mjs   # closing a dirty file tab: the confirmation must not let the tab strip renumber underneath a stale index
deno run -A tests/browser/tabdrag.mjs    # dragging a tab between panes and within one, the drop indicator, and coexistence with the file-upload drag
deno run -A tests/browser/popups.mjs     # the header's popups: one open at a time, and the trigger toggles its own shut
deno run -A tests/browser/treefollow.mjs # the tree expands to the active file and marks it, without collapsing what the user opened
deno run -A tests/browser/treemention.mjs # ctrl/shift-click picks tree rows and Alt+K mentions them, in tree order and bounded
deno run -A tests/browser/watchdog.mjs   # the workspace connection's visible state, and send() refusing instead of silently dropping
deno run -A tests/browser/download.mjs   # right-click → Download: a real navigation, a real file on disk, and the label that says which version (#120)
deno run -A tests/browser/touchfiles.mjs # the file menu on a folder, Upload files… without a drag, and terminal select mode (#110)
deno run -A tests/browser/paste.mjs      # the terminal key bar's paste button (#97): bracketed vs bare at the pty, and the textarea fallback when the clipboard says no
deno run -A tests/browser/nodtach.mjs    # a host without dtach says so on the terminal, and does not reconnect into the refusal (#123)
deno run -A tests/browser/revert.mjs     # revert from the Changes pane and a Diff tab: the git menu, the disabled hints, cancel vs confirm, and the stash on disk (#125)
deno run -A tests/browser/backup.mjs     # backing a workspace up and restoring it into a *different* project (#18 step 3) — needs its own HOME, like claudemenu.mjs
deno run -A tests/browser/bridge.mjs     # the browser bridge (#161): the extension loaded in Chromium, roost mcp's chrome_* tools through consent, a forged call refused, and the handoff page both ways
deno run -A tests/browser/bridge-firefox.mjs # the same bridge in a real Firefox (#177): the release's Firefox package over Marionette, the page backend that stands in for the DevTools protocol, and Firefox's limits asserted — needs $FIREFOX or firefox on PATH
```

Each scenario is its own file and its own roost, so they can be run in any
order or on their own.

Needs `deno`, `dtach`, a Rust toolchain, and a Chromium. The browser is found,
never installed: `$CHROME`, else `chromium` / `chromium-browser` /
`google-chrome` on `PATH`. With none of those the run **skips** with a message
rather than failing — a machine without a browser is a normal state.

`cargo test` does not run these and must not: they need a browser, they take
tens of seconds, and the Rust suite has to stay runnable everywhere.

## What a run does

Each run is hermetic. `harness.mjs` builds roost, creates a throwaway project
and its own `ROOST_STATE_DIR`, starts a private server on a free port, and tears
all of it down afterwards — including any `dtach` session it started, which it
finds by that unique state-dir path. **It never touches the deployed or
development instance**, so a test run cannot kill a session someone is using.

`ROOST_CMD` is never set. Substituting a plain command for `dtach` is the trap
that once let a missing socket directory reach production green; a browser test
that skipped real `dtach` would be testing the same fiction from a new angle.

The browser profile persists in `tests/browser/tmp/` (gitignored) so repeat
runs start faster. Deleting it is always safe. It lives there, rather than in a
temp dir, because snap-packaged Chromium is confined to non-hidden paths under
`$HOME` and cannot read `/tmp`.

## Buffers that have to stay dirty: `autosave: false`

`AUTOSAVE_MS` is 1000ms and a blur flushes too, so a test that types into a
buffer and then does something within a second sees a dirty buffer *whether or
not* it asked for autosave to be off. It passes, on a race it happened to win,
and stops winning on a loaded box — or worse, passes for the opposite reason:
`do_save` resets any successfully-saved buffer to `Content::Clean`, so an
autosave can clean up a buffer that a broken hash rule wrongly dirtied.

`fixture({ autosave: false })` writes `.roost/config.toml` into the fixture's own
project before the server starts; `disableAutosave(dir)` does the same for a
second project (`autosave.mjs` and `buffer-lifecycle.mjs` keep one of each, so
both halves of the config cascade are exercised).

**A test that depends on it must prove it took**, because a fixture that
silently does nothing leaves the test green and meaningless. The cheap proof is
`ok(await page.evalIn('AUTOSAVE === false'), ...)`; where the point is a buffer
staying unsaved, wait past the window and require the file on disk to be
untouched as well. Measured by commenting the key out of `disableAutosave` so
every project silently had autosave on again: `renamed.mjs` fails 4,
`vanished.mjs` 6, `autosave.mjs` 4, `edit-by-default.mjs` 1 — and
`buffer-lifecycle.mjs` failed **nothing**, despite a header comment explaining
that its section C depends on autosave being off. Its protection was real and
invisible; it now asserts `AUTOSAVE === false` first, and fails 1 under the same
neutering.

## Writing another one

Ask the question CLAUDE.md asks of every test here: **would this fail if I
deleted the code it covers?** Then answer it for real — apply the broken
version, run it, read the failure, restore. Every scenario here was verified
that way, and it is not ceremony: it caught two assertions in `reconnect.mjs`
and one in `mdlinks.mjs` that passed while asserting nothing — and, in
`dotfiles.mjs`, an assertion that passed because the watcher was re-fetching
the tree ~3 times a second on its own. That last one was a real defect
(`watch::is_access`), found only because the deleted-code check was actually
performed.

- In `download.mjs`: making the Download item unconditional fails section C —
  it appears on a folder. Dropping the `dirty` branch in the label fails D.
  Both drive a **real navigation** and a real file on disk rather than a
  `fetch`: the menu item is a top-level navigation, which is exactly why the
  route needs no `Origin` check, and a `fetch` would exercise a path no user
  takes and pass against a menu item that navigates nowhere.

- In `touchfiles.mjs`: dropping the `isDir` branch in `fileMenu` reproduces the
  reported bug exactly — a nested folder offers `a/untitled.txt` and a
  top-level one `untitled.txt`, the project root — while the file and
  blank-space controls stay green.

  Binding the folder menu to `details` instead of `details > summary`
  **passed**, and the fix was to the test, not the code. Every assertion was
  about folders and blank space; a file row lives *inside* its folder's
  element and the `<a>` handler does not stop propagation, so that swap opens
  two menus on every file in an expanded folder. `file.menus === 1` now
  catches it.

- In `nodtach.mjs`: making `onclose` say "session ended" regardless of the
  close reason fails 3 in section A. Dropping the badge's `max-width` fails 1.
  A `white-space: normal` beside it failed nothing when removed alone — the
  badge already inherits it — so it was deleted rather than kept as
  unexplained insurance. roost's own `PATH` is a symlink farm minus `dtach`,
  not `ROOST_CMD`: the failure under test is the real default command, which
  only a real lookup reaches.

- In `paste.mjs`: `term.input` instead of `term.paste` fails B and D — and C,
  which the plan had predicted would stay green. That prediction was wrong in a
  useful direction: `paste` normalises the pasted newline to CR and `input`
  does not, so C reports `"alpha\nbeta"` and `input` turns out to be wrong in
  two ways. Hard-coding the wrapper instead fails **only** C, which is the pair
  working — B alone passes against a button that always brackets, putting
  literal escapes into every plain shell.

- In `backup.mjs`: deriving the restore destination from the archive's own
  `header.source` instead of from the project being restored into — the
  one-line "simplification" that field invites — fails 2 in sections D and E,
  and it is the whole reason the test restores into a *second* project at a
  different path. A round trip back into the source stays green against it,
  which is #18's third difficulty exactly. Making the conversations checkbox
  remember its state fails 2 in section B.

  Section G exists because of a revert-check that **passed**. "A Restore button
  appears only once a listing has come back" is true whether or not the guard
  is there, so deleting the guard failed nothing; asserting the button is
  absent *before* a listing arrives is a race. A refused archive is neither —
  the upload succeeded, so the pane has a file, and without the guard it offers
  Restore for an archive the server has just refused to read. With section G,
  deleting the guard fails 1.

- In `claudemenu.mjs`: making `render::claude_history` always report
  `data-empty="1"` fails 4 in section A — no menu, no rows. Removing the
  `dataset.empty` check in `claudeMenu` so the menu always opens fails 3 in
  section C, which is the requirement in its own words: with no history the ✻
  button must launch a fresh Claude, not show a one-row menu.

- In `resume.mjs`: making `resumable` in `terminalPlaceholder` always false
  fails 1 (the button is never offered), and the negative controls stay green,
  which is what says they are controls. Wiring the box back to
  `box.onclick = start` fails 1 in section E with
  `{"session":"clicked","resume":true}` — the DOM passes the event as the first
  argument and an Event is truthy, so every plain click resumed. Dropping
  `e.target === box` from the box's keydown fails 1 in section C with
  `{"session":"ghost2"}` — keydown reaches the box before the button's own
  click, so Enter on a focused Resume button started a bare shell instead.
  Dropping the button's `stopPropagation` fails **nothing**, and its comment
  says so: the button's handler runs first and `dataset.sent` swallows the
  bubbled start.

- Reverting the reconnect to its pre-fix behaviour (mark the entry stale, never
  retry) fails 7 assertions in `reconnect.mjs`.
- Deleting the `term.reset()` before the replay fails 1, on copy count.
- Deleting the `refreshTree()` call app.js makes when a State flips
  `show_hidden` fails 4 assertions in `dotfiles.mjs`; pinning its glyph to a
  constant fails 3.
- In `autosave.mjs`: deleting the input timer fails 2 assertions, the blur
  flush 1, and reading `AUTOSAVE` as a constant instead of from `data-autosave`
  fails 2. Deleting the conflict *pause* fails 3 — but only after those
  assertions were rewritten to count conflict banners (0 from autosave, 1 from
  ⌘S). The obvious assertion, that the diverged file is not overwritten, passes
  with the pause deleted: that property comes from the server's `force: false`,
  not from the client, and asserting it proves nothing about the pause.
- In `notices.mjs`: reverting `hub::publish` to `broadcast_all` fails 8. The
  other two reverts each failed **nothing** as first written — the connect
  replay had no coverage (both pages connect before any notice exists), and
  the "other project's notice survived a Clear" assertion was reading the
  other page's stale local array rather than the server, so it held while the
  store was in fact emptied. Sections B2 and E were rewritten around that;
  the same two reverts now fail 1 and 2.
- Dropping the State-driven unpause in `autosave.mjs`'s D3 fails 2: the header
  goes on claiming the file changed underneath a buffer that was just
  discarded, and autosave never resumes for it again.
- Rebinding the save shortcut to the textarea (`ta.onkeydown`, its shape before
  the document-level handler) fails 2 assertions in `save.mjs` — both unfocused
  cases time out with the file unchanged on disk — while the focused case goes
  on passing, which is what says the test is testing focus and not saving.
- In `edit-by-default.mjs`: putting the tree click back to `mode: "Preview"`
  fails 2; handing the ✎ to every editable file again fails 2 — one because a
  code tab regains a toggle to a mode nothing opens in, one because the count
  is per tab rather than per strip. The svg section is the guard on the rule
  that broke first: an svg draws *and* is text, so a "markdown only" toggle
  rule silently made it read-only, which `mdlinks.mjs` caught before it shipped.
- In `hledit.mjs`: making every file plain fails 3; setting the wrong
  `language` attribute fails 3 different ones (spans still exist, but not
  Rust's); wiring a textarea other than the one `<code-input>` builds fails
  exactly 1 — the disk assertion — which is the whole point of that assertion,
  since the text still types and still highlights. Dropping the vendored
  `code-input.min.css` link puts the two layers 153px apart and fails the
  geometry pair; dropping this app's font override fails the font assertion
  alone. Note that overriding the textarea's `font-size` does *not* fail the
  metrics assertion — code-input forces `font-size: inherit !important` on both
  layers, so that pair covers the stylesheet being loaded, not the override.
  On the wrapping half: removing `white-space: pre-wrap` fails 1, letting the
  highlighted layer keep code-input's `width: max-content` fails 1 (the editor
  grows to 4739px inside a 590px pane rather than wrapping), and letting the
  highlight.js theme keep its own background fails 1. The fixture carries an
  unbreakable 420-character token on purpose — the library pins
  `word-wrap: normal` on both layers, so that line scrolls rather than wraps,
  and asserting "nothing overflows" would have been asserting the wrong thing.
- Mounting the editor without its breadcrumb fails 2 assertions in `save.mjs`;
  keeping it but dropping the `.editwrap` flex rules fails 1 more — the
  textarea ends 26px below the pane, hiding its own last lines. Forcing the
  Save button always-hidden fails 3 in `autosave.mjs`, always-shown fails 1 in
  `save.mjs`; the two configs are asserted from opposite directions so neither
  can pass by the button simply never being built.
- Deleting the Shift+Enter handler fails 1 assertion in `shiftenter.mjs` (the
  pty sees 13, not 10) while the plain-Enter assertion goes on passing;
  dropping its `!e.shiftKey` guard so every Enter sends LF flips exactly which
  of the two fails. Both halves were watched failing — the plain-Enter half
  first passed for the wrong reason, reading the *previous* probe's number out
  of the scrollback, which only agreed while both answers were 13.
- In `renamed.mjs`: dropping the `follow_rename` call from `watch.rs`'s batch
  fails 10 of the 20 — the tab never moves. Keeping it and deleting only the
  `BufferText` that follows the rekey fails exactly 1, and it is the one that
  matters: the editor re-mounts at the new name reporting `""`, which is the
  empty editor `vanished.mjs` exists to prevent, arriving through the rename
  door. Deleting the `disk_hash != base_hash` guard in `file_changed_externally`
  fails 2 (the moved buffer is flagged stale and autosave pauses, over a file
  whose bytes never changed).
  Also checked and *not* asserted: sending that `BufferText` before the `State`
  instead of after leaves the file fully green. The prune app.js runs on every
  State keeps the new rel, because the State that moves the tab lists the
  buffer under it — so an ordering assertion would have been a trap rather
  than a guard.
- In `vanished.mjs`: making `file_changed_externally` return a bare `false` for
  a deleted file again — the state before `hub::file_vanished` — fails 9 of the
  20, including the reported one, where the pane reads
  `notes.rssavedSavecode-input…fn one() {` — an editor, mounted, empty, over a
  file that is gone. Restoring that and reverting only app.js's `modeButton`
  guard fails exactly 1 (the demoted tab has no way back to Edit); reverting
  only `render::file_error_fragment` fails the same 1, because the switch is
  appended to the `.path` breadcrumb that fragment carries. Section B polls for
  the not-found text rather than reading it once: the demotion arrives as a
  State event and the pane re-mounts by fetching, so a single read can catch an
  empty `.content` — which would have passed the `!hasEditor` half on its own.
  That was seen during the revert run, not reasoned about.
- In `changes.mjs`: putting `StatusChanged` back behind `.git/index`/`.git/HEAD`
  alone (the `Class::Ignore` guard in `watch.rs`'s batch loop) fails 8 of the 13
  — every "it appeared" assertion, in all four sections. Restoring that and
  dropping only app.js's `new Event("git")` dispatch fails exactly 2, both in
  the header chip, so the two halves of the fix are separately attributable.
  Section B's 2-second settle is load-bearing, not politeness: serving the pane
  runs `git status`, which writes `.git/index` to refresh its stat cache, and
  that write was already a refresh trigger — without the wait, the load's own
  round trip carries B's edit into the pane and B is the *only* section that
  survives the revert. It passed for that wrong reason once, which is how the
  wait got there.
- In `claudetab.mjs`: deleting `app.js`'s `b.dataset.claude` fails 3, starting
  with the marking itself; deleting the `.tabstrip .tab[data-claude]` rule
  from `style.css` fails only 2 — "the picture actually changed" and "brand-
  filled" — while "marks its tab" goes on passing. That second run is the
  reason the assertions read `getComputedStyle(tab, "::before")
  .backgroundImage` rather than stopping at the attribute: a tab can carry
  `data-claude` and still look exactly like every other terminal, so an
  attribute-only test would have shipped green over a feature that draws
  nothing. Both were watched failing, then restored.

  A third failure was the fixture's own, and is worth recording because it
  looked like a product bug: the fake `claude` began as a copy of `/bin/sleep`
  and never ran at all — coreutils is a multi-call binary that dispatches on
  `argv[0]` and answers `unknown program 'claude'`. The screen dump is what
  found it. It is a copy of `bash` now, with a trailing `; :` so bash does not
  exec-optimise itself away and hand `comm` back to `sleep`.
- In `claudeterm.mjs`: deleting `term.rs`'s write of the launch keystrokes
  fails 2 (claude never starts; no port line to read); pinning `LAUNCHES` to
  `["claude"]` instead of reading `data-launches` fails 1 (a ✻ on a server
  whose shell has no claude); and restoring `do_new_terminal`'s old order —
  `TerminalStarted` *before* the snapshot that carries the tab — fails 6,
  starting with "the tab is attached": the client drops a start event for a
  tab it does not hold yet, and both + and ✻ land on the "press Enter"
  placeholder. That last one was the + button's actual behaviour until this
  test clicked it; no Rust test had, because the guard that drops the event
  lives in app.js.
- Restoring the tab strip's single scrolling row (`overflow-x: auto` with a
  hidden scrollbar, `height: 32px` on `.panehead`) fails 11 assertions in
  `tabwrap.mjs`; keeping the wrap but deleting render()'s re-fit of a terminal
  under a header that changed height fails exactly 1 — the terminal's row
  count, which is the only thing that says the PTY was told.
- Disabling the `raw` fragment route (`src/routes.rs`) fails the naturalWidth
  assertions in `mdlinks.mjs` (`naturalWidth === 0`, not DOM presence);
  restoring `if (t.k === "File")`'s dropped `!isImage(t.rel)` fails the
  no-edit-toggle assertion; narrowing the double-contextmenu guard back to
  `closest("a.file")` fails the markdown-link right-click assertion with
  `got 2`.
- In `termlinks.mjs`: deleting `ensureTerm`'s `registerTermLinks` call fails 14
  assertions, deleting the `linksArmed` gate inside the provider fails 3,
  registering the path provider ahead of the URL one fails 2 (the marked text
  is `/example.com/a/b`, the URL's tail, instead of the whole URL), and
  letting `PATH_RE` match zero directory segments fails 1 (a bare
  `backlog.md` becomes a link). The two "no link is offered" assertions pass
  with the whole feature deleted — zero links is also what no providers, and
  an off-screen row, produce — so that file carries a provider-count guard
  and a row-was-found guard beside each of them.
  Sections F and G cover what the provider-level assertions cannot: that
  arming re-marks the link under a pointer that never moved, and that it does
  so without the application noticing. Dispatching the synthetic mousemove on
  `.termhost` rather than on `.xterm-screen` fails 3, and so does making the
  detour a sideways one within the same line; letting those events bubble
  fails 1, because xterm's own `bindMouse` listener sits on `.xterm` and
  forwards any buttons-less motion to the PTY once an app is in mode 1003 —
  four phantom reports per Ctrl chord. Sections B-E stay green through all
  three, since they ask the providers directly and never touch xterm's hover
  path. Section F's precedence assertion hovers a cell **both** matchers
  claim and asserts that it does: at its first seat, inside `https:`, only
  the URL matcher reached and it passed with the registration order reverted.
- Removing the `refreshFile(ev.rel)` call from `FileChanged`'s handler fails 2
  assertions in `preview-follows.mjs` — the update times out and the stale
  text is still on screen — while the initial fetch (the file opening with
  its unchanged content) goes on passing, which is what says the test is
  testing the refresh and not the open.
- Reverting `Buffer::set_text` (`workspace.rs`) to an unconditional
  `Content::Edited(text)` — dropping the hash comparison against the base —
  fails 2 assertions in `buffer-lifecycle.mjs`: ⌘S on an untouched file now
  writes it (mtime changes), and undoing a typed character no longer comes
  back clean. Section A, on arrow/End/PageDown keys, keeps passing unchanged —
  those never reach `EditBuffer` at all, so they cannot discriminate the hash
  rule; that is why B and C exist. Section C runs against a second project
  with autosave off rather than racing a timing window against `AUTOSAVE_MS`
  on the autosave-on one: `do_save` resets any successfully-saved buffer to
  `Content::Clean` regardless of why it was dirty, so with autosave on, a
  window wide enough to be reliable is also wide enough for autosave to fire
  and clean up a wrongly-dirtied buffer itself — masking a broken hash rule
  with the write that comes after it, the same shape of trap as the
  conflict-pause one above, where the wrong property was being measured. With
  autosave off nothing but the hash rule can clean that buffer, so the check
  can use as generous a window as any other assertion here and still fail
  correctly when the rule is gone.
- In `ide.mjs`: dropping `mountTab`'s `Tab::Proposal` branch fails 6
  assertions across sections B and C (no hunk, no Accept/Reject button, no
  reply, tab never closes); deleting only the Accept/Reject button-append in
  `renderProposal` fails 6 different ones — **the two hunk-visibility
  assertions keep passing**, which is what says those two are testing the
  diff view and not the buttons (if button-removal had failed them too, they
  would not be discriminating between "the diff is broken" and "the buttons
  are broken"). Deleting the Alt+K `keydown` listener fails the 3 mention
  assertions in section E and nothing else. Folding `tabKey`'s `"Proposal"`
  case down to `` `Proposal:${t.id}` `` (dropping the content/pending
  distinction) passes sections B/C/D unchanged — this task's own
  `wsconn.rs` fix makes content arrive before the tab in every ordinary run,
  so nothing timing-based here can tell the fold apart from the real code —
  which is why section D also calls `tabKey` directly and asserts its
  output changes once `state.proposals` gains an entry; that direct
  assertion is the one that fails (`"before":"Proposal:...","after":"Proposal:..."`,
  identical) with the fold in place. Neutering `renderProposal`'s `if (!p)`
  guard (`if (false) {`) is the one that needed a second look: with the
  hunk view still built client-side, this failed on an uncaught exception
  before a button could ever be built. After review moved the hunk view to
  a server fragment (`renderProposal`'s content branch now does its own
  `fetch`), the same break instead let a wrongly-issued fetch for the
  bogus id return "this proposal is no longer open" and **append real
  Accept/Reject buttons a moment later** — which a synchronous check right
  after calling `renderProposal` missed entirely (the fetch hadn't resolved
  yet), passing for the wrong reason. Section D now waits ~1.5s after
  calling `renderProposal` before reading the result, specifically so a
  regression that removes the guard is still caught even though it manifests
  asynchronously rather than as an immediate throw. The equivalent check for
  the diff view itself — emptying `render::proposal_fragment` down to just
  the file name — now lives in `src/render.rs`'s own tests
  (`proposal_fragment_reports_distant_changes_as_separate_hunks` and its
  siblings), since the hunk view is Rust now, not a second implementation in
  `app.js`.
  Section I covers `activeTerminalSession()` itself, which none of the above
  reach: making it always return `null` fails the session-name assertion
  (`got {"...,"session":null}`) while the weaker "not session2" assertion
  **keeps passing** — a direct instance of the "no link is offered" trap
  further up this file, which is why the section asserts equality to the
  focused terminal's name, not just inequality to the other live one.
- In `worktrees.mjs`: commenting out the `["frag", "_worktrees"]` arm in
  `routes.rs` fails 5 — the chip label, the two row checks in section B
  against an empty fragment, "the current row is the main worktree", and,
  cascading, section C's navigation (there is no row left to click). The
  href/target pair check passes vacuously against zero rows, which is why it
  alone does not appear in that count. Commenting out `wtBtn.onclick` in
  `app.js` fails exactly 1 — "clicking the chip opens the panel" — while
  every other row/branch/href/current assertion in B still passes, because
  the fragment loads on its own `hx-trigger="load"` regardless of the
  button; only panel *visibility* depends on the handler. Adding
  `target="dl-x"` to the reachable row's anchor in `worktrees_strip` fails
  2: the href/target pair assertion directly, and, cascading, section C's
  navigation check — a targeted anchor opens a new browsing context instead
  of navigating the tab, which is exactly the bug the missing `target=`
  exists to prevent.
- In `worktree-launch.mjs`: removing `force: true` from the prompt's "start
  here anyway" button fails section D (the prompt reappears instead of a
  second terminal opening). Making the prompt call `newTerminal` on its own,
  with no click, does *not* fail the obvious assertion ("no terminal was
  opened") — the server intercepts that call exactly like the one that
  raised the prompt and answers with another `ClaudeHere`, so the two chase
  each other forever without ever reaching a real terminal, and whether that
  contention starves some unrelated poll enough to fail depends on host load
  at the time (observed both ways). The reliable catch counts
  `NewTerminal{launch:"claude"}` sends over the 1.5s after the prompt
  appears, by wrapping `window.send` (a plain top-level function, reachable
  off `window` since this is not a module script) — 0 with the bug fixed,
  dozens to low hundreds with it back. Dropping `history.replaceState` from
  the launch consumer fails "the ?launch= parameter was consumed" only, with
  no cascade — the terminal still opens from the still-present query param,
  it just never gets cleared. See the file's own header for the full
  revert-check log, including a second trap this test needed a workaround
  for: `Workspace::default_layout` always seeds pane 3 with one Terminal tab
  named `"term"` before anything is clicked, so every session-count
  assertion here is written against that baseline rather than an empty pane.
- In `closeproject.mjs`: removing both `drop_terminal_tabs()` calls from
  `hub.rs`'s `do_close_project` — the state this bug was reported in — fails 3:
  the reopened project shows `term`, `term1`, `term2` again, the
  saved layout still lists them, and Section C's "fresh" terminal comes up as
  `term3` beside the three ghosts. Removing only that helper's `persist()`
  fails exactly 1, the saved-layout read. Everything the *page* shows still
  passes there, because the reopen talks to the same still-running hub whose
  in-memory layout was cleared — which is why "even after reload" is asserted
  against the state file rather than against the DOM, and why a DOM-only
  version of this file would have shipped green over half the bug. Section D:
  dropping the second `kill_project` sweep fails it 3 runs of 3. Section E:
  removing `e.gone = true` / `clearTimeout(e.timer)` from app.js's
  ProjectClosed teardown fails it with `[false]`. E took three attempts to
  become honest — its first setup assertion was vacuous on an empty map, and
  its second read `[]` after the page had navigated and called that "not
  disarmed" rather than "could not look". Section F (reserved session
  creation): restoring `session::attach`'s create-when-absent fails all 4 of
  it, and the failure is the original report — one reconnect after a close
  yields `sockets: ["term1"]` and two dtach masters. F replaced D as the
  primary guard because D could only ever be stated as a rate (3-of-3
  failing, 4-of-4 passing): it depended on a spawn landing inside a timing
  window, while F depends on a rule.
- In `search.mjs`: Section C's index-alignment assertion (clicking the second
  search-result group's first row) was checked by deliberately reintroducing
  an off-by-one — counting `.searchgroup` headers as rows before the click
  target — and it fails on the captured `OpenAtLine` intent, not just on
  "some row is selected". Sections F, G and H exercise `revealInEditor`'s
  scroll, which measures the highlighted `<pre>`'s own rendered text rather
  than delegating to the browser's native "focus a selected textarea and it
  scrolls" behavior — that native behavior turned out to fire only on an
  actual focus *transition*, never when the file is already open and
  focused (section G's own case), and not reliably even on a fresh mount,
  since `<code-input>`'s highlight can still be a frame behind. Neutering the
  sync guard that detects an unsynced `<pre>` (`static/app.js`, the
  `pre.textContent.length < ta.value.length` check inside `scrollEditorTo`)
  fails 2 — F itself, plus H, which mounts the same file fresh on page two —
  because a still-unhighlighted `<pre>` gets silently measured and reported
  as a successful scroll instead of asked to retry. Making `scrollEditorTo`
  return `true` unconditionally, with no real scroll performed, fails all 3
  — F, G, and H — which is the guard against this file's own delta-based
  assertions passing on an absent or unmoved editor: G asserts the *target
  line is actually in the host's viewport*, not merely that some number
  changed, and H binds `boxScrollTop()`'s result and requires it non-null
  before comparing, since `Math.abs(null - x)` is a real, positive number in
  JS and would otherwise satisfy a bare `> 5` check with no editor mounted
  at all.
- In `dialogs.mjs`: the file's own native-dialog guard (window.confirm/
  prompt/alert stubbed to record a call rather than block) was checked by
  temporarily reverting `fileMenu`'s `delete` branch in `static/app.js` back
  to a bare `confirm(...)`, and driving it by clicking the file menu's fourth
  item (delete) instead of the first. That failed the guard's own assertion:
  `FAIL  no code path in this file reached a native browser dialog`, with
  every other assertion in the file still passing — a plain `FAIL (1)`, not a
  crash or a hang, which is what says the guard actually observes a real call
  site rather than only the stub existing. Restored, the file returns to a
  clean PASS. This guard is deliberately not applied in `termlinks.mjs`,
  which stubs `confirm()` for xterm's own OSC 8 fallback and asserts on its
  silence as positive evidence that roost's `linkHandler`, not xterm's, took
  the activation — applying this guard there would conflate two different
  claims about the same primitive.
- In `closetab.mjs`: `clearPane`'s loop is capped at 10 attempts specifically
  so a genuine failure to close a tab fails loudly instead of hanging the
  suite (its own header comment claims this; CLAUDE.md is explicit that a
  hang is worse than a failure here). Checked by replacing the loop's
  `send({ t: "CloseTab", ... })` with a no-op, so the pane can never actually
  empty: the run terminated (it did not hang) with `FAIL  pane failed to
  clear after 10 attempts before scenario 2 (1 tab(s) remain)`, then the same
  failure again before scenario 3, then three more assertions failed as a
  direct consequence (the never-cleared pane contaminates the next scenario's
  setup) — `FAIL (6)` overall, exit code 1. That is the discriminating
  behavior: an uncapped version of the same neutering has nothing to stop the
  outer `while`, so it would spin forever inside `until`'s per-step timeout
  instead of ever reaching that assertion. Restored, the file returns to a
  clean PASS.

- In `gutter.mjs`: removing the `gutterFor` calls entirely — the whole feature —
  fails 13. The one that matters is narrower: leaving the `.ln` spans in place
  and adding `top: 0` to `.ln::before`, so the numbers no longer keep their
  static position, fails 6 and nothing else. That is the difference between a
  wrap-aware gutter and a naive one, and the offsets it prints say so
  (`[-10,-30,-171,-191,-211,-232]` — the jump is the wrapped line). Reverting
  just the `synthetic` argument, so code-input's appended newline is treated
  like a file's own, fails exactly 1: the preview then numbers five lines where
  the editor numbers six, and the last number changes as you switch modes.
  That defect was found *by* this file, not guarded after the fact.

  Two traps specific to it, both load-bearing. Geometry alone cannot see an
  empty `content`: the ::before box would still be there, correctly placed, and
  every placement assertion would pass — which is CLAUDE.md's strip-test
  failure exactly. Hence the screenshot, decoded on a canvas in the page, and
  hence the *widths* of the ink as well as its positions, since six `0`s paint
  six bands in the six right places and only their width gives them away. And a
  pseudo-element cannot be measured from the page at all —
  `getComputedStyle(el, "::before").content` returns the literal `counter(ln)`,
  the accessibility tree does not carry it (both checked, not assumed), and in
  the editor `elementFromPoint` hits the textarea stacked over the gutter. CDP's
  `DOM.getBoxModel` against the pseudo-element node is the only way in.

- In `revert.mjs`: each section is revert-checked against a break in
  `static/app.js` (the Changes/Diff menu wiring, `confirmRevert`'s focus and
  its `Revert` send, `revertBlock`'s hints). Four traps found doing it, each
  commented at its site:

  - `closeMenu()` cannot be `el.close()`. `dialog.js`'s `runDialog` clears
    its one-dialog-at-a-time gate only inside `finish`, which a bare
    `.close()` bypasses, so the next `askMenu`/`askChoice` silently resolves
    dismissed with no dialog shown. Dismiss with a real CDP Escape keypress.
  - Enter must be a trusted CDP `Input.dispatchKeyEvent`. `askChoice` has no
    keydown handler; only the browser's native "Enter activates the focused
    button" can act, and it ignores a synthetic `KeyboardEvent`. With the
    untrusted form, the `.click()` that followed was the only thing tested.
  - Settle before reading the file after the dialog closes. Discard closes
    the dialog exactly like Cancel, and the revert is an async round trip;
    an immediate read passed under the `focus: "first"` break on timing luck.
  - One file per section, and a before/after stash count. When C and D
    shared `a.txt`, a C that really discarded it let D pass off C's
    leftovers; C now uses `c.txt` alone and D asserts exactly one new entry.

  A missing row makes `rightClick`/`openConfirm` fail an assertion rather
  than throw, so a break that discards a file early still reports every
  later section instead of crashing the run.

- In `version.mjs`: making `latestLabel` fall through to "up to date" instead
  of "could not check" fails 5 — the two `unknown` rows, the unrecognised-
  status row, and both `label(null)`/`label({})` rows: the whole point of a
  three-valued answer is the one variant that is not cheerful. Dropping its
  `off` case fails 2 — section B's row assertion and the last row of section
  C, since a status of `off` now falls through to the same default as no
  status at all. Removing `ROOST_CONFIG` from `startRoost` fails 2, not 1: with
  no config file the state file is also absent, so the server reports `never`
  rather than `off`, failing both section A's `status === "off"` assertion and
  section B's row text — the fixture-that-silently-does-nothing trap this
  section exists to catch, and here it would also mean the suite was hitting
  crates.io on every connect.

- In `update.mjs`: dropping the `b.channel !== "checkout"` clause from
  `updateWanted` (`static/app.js`) fails 3, not 1 — "no mark for a checkout"
  as expected, plus "and no dialog" and "the command is shown instead",
  because the mark now shows and the dialog auto-opens on the very first
  render, before section B gets to assert either was still absent; the
  cascade is real, and the fix is still one clause. Sending `DeferUpdate`
  instead of `SkipUpdate` from the Skip button fails 4 from section D on
  (the snapshot never carries the skip, the mark never disappears, the row
  never reads "skipped", and the un-skip after restart has nothing to
  restore). Planting a *stale* `checked_at` (25 hours old) instead of a fresh
  one fails section A's byte-identical assertion as the header predicts, but
  on a host with real internet access — this one — the cascade goes further
  than a single fixture-author's environment without it: the real check
  succeeds, overwrites `check.json` with this crate's actual published
  version, and every hardcoded `"999.x"` assertion downstream disagrees with
  it, ending in an uncaught `TypeError` on a `null` `.click()` in section E
  once the row it expected is simply not there. That is still the same
  underlying failure — a real request went out — just louder than "FAIL 1"
  when the request does not fail closed. Section F's own revert (the
  controller-required proof; see the file's own header for what it isolates
  and why) fails exactly 1 — the "saw it almost immediately" assertion —
  with every other assertion in the section, including the refusal text,
  staying green.

Five things will make a browser test lie to you here. Each is commented at its
site; do not "simplify" them away:

| Trap | What it does to a naive test |
|---|---|
| `Network.emulateNetworkConditions {offline:true}` | Blocks *new* requests, leaves established sockets open. The test asserts a reconnect while nothing ever disconnected. Cut TCP at the proxy instead. |
| `term.paste()` | bash enables bracketed paste, so a pasted newline is inserted literally instead of submitting. The command sits on the prompt and every later wait times out. Use `term.input()` with `\r`. |
| Typing before the prompt | readline discards typeahead while initialising, so the first command silently vanishes. Wait for a prompt. |
| Content that fits one screen | `dtach`'s redraw opens with `\e[H\e[J`, which hides duplicated output all by itself — the no-duplication assertion passes with the reset deleted. Scroll past one screen first. |
| The default 800x600 headless window | Narrower than the default left (260px) and right (520px) panes together: the middle column collapses and the right pane hangs off the viewport. A layout assertion then measures *that*, and `elementFromPoint` returns null off-screen, so a reachability test fails (or passes) for the wrong reason. Override the metrics — see `tabwrap.mjs` and `save.mjs`, where a layout assertion measured 1px of overshoot instead of the real 26px until the viewport was widened. |

## Measuring what they cover

`cargo llvm-cov` measures `src/` and cannot see a line of `static/*.js` —
which is a fifth of the shipped code. This does:

```sh
deno run -A tests/browser/coverage.mjs            # every test
deno run -A tests/browser/coverage.mjs --only search,dotfiles
```

It runs each test with `ROOST_JS_COV` set, which makes the harness dump each
page's V8 precise-coverage report as it closes, then **unions the covered byte
ranges across every test**. The union is the point: each test drives a narrow
slice and they all share the same startup path, so averaging per-test
percentages would count that path forty times over.

Two things to know before reading a number from it:

- **Instrumentation is not free.** `altscreen.mjs` is throughput-bound — it
  pushes 1 MB of output to turn the ring over — and times out under coverage
  while passing in 8 seconds without it. A failure in a coverage run is not
  automatically a regression, and the total is a slight under-estimate.
- **Bytes, not lines.** V8 reports offsets. Converting to lines would call a
  line covered because one expression on it ran.

Coverage is off unless `ROOST_JS_COV` is set, so an ordinary run of any test
is completely unaffected.

## What these cannot prove

A real browser on this host is still one browser on one platform. Safari and
Firefox are untested, as is a real laptop suspend: the harness reproduces its
*effect* on the connection (an abrupt TCP close with no close frame, which the
browser reports as 1006) rather than the suspend itself.
