# Order of the project list

*2026-12-28. The front page sorted projects by storage key, byte by byte:
every capitalised name came before every lowercase one, and a non-ASCII name
(`%C4%8C…`) before both. And with dozens of projects, the few in use were
scattered through the list. It now starts with the most recently used, and
sorting by name ignores case.*

## Shape

- **Default: most recently used first.** Projects never used follow, by name.
- **A button in the pane's header** (`Recent` / `A–Z`) switches. The choice
  is kept in this browser's `localStorage`, and is sent as `?sort=name`.
- **By name** means `projects::sort_key` everywhere: the front page, the
  header's project strip, worktree rows. Names are compared by URL, not key.
  Beyond ASCII the order is still code-point order, as `sort_key` documents.
- `/api/projects` stays in name order.

## What counts as use

`src/recent.rs` keeps `state/used/<key>`, whose mtime is the last use. It is
written, at most every 30 s per project, when someone opens the project's
page, types in a terminal or the chat, edits a file, or creates the project.

- **A websocket connecting does not count.** An open tab reconnects on its
  own, so after a restart every forgotten tab would jump to the top.
- **Terminal input that starts with ESC does not count.** xterm answers
  queries and reports focus by itself. The cost is that arrow keys alone do
  not count either.
- **Work in a worktree counts for its project**, which is the row on the list.
- **Until a project has a marker**, its layout file's mtime stands in, so the
  order is sensible right after an update. A marker always wins, because
  roost also rewrites layouts for its own reasons.

It is a display order only. Nothing destructive may read it.
