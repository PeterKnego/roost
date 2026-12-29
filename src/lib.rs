pub mod agents;
pub mod appeared;
pub mod assets;
pub mod backup;
pub mod chat;
pub mod bind;
pub mod cli;
pub mod claudehooks;
pub mod claudes;
pub mod claudehist;
pub mod claudesess;
pub mod cwds;
pub mod config;
pub mod dirid;
pub mod errlog;
pub mod fileops;
pub mod gitignore;
pub mod gitio;
pub mod health;
pub mod home;
pub mod hooksock;
pub mod handoff;
pub mod browser;
pub mod mcp;
pub mod hub;
pub mod http;
pub mod ide;
pub mod idecwd;
pub mod idelock;
pub mod ideport;
pub mod idesess;
pub mod install;
pub mod jsonview;
pub mod launch;
pub mod modes;
pub mod notify;
pub mod origin;
pub mod osc;
pub mod outside;
pub mod paste;
pub mod zipdl;
pub mod procsess;
pub mod projects;
pub mod proto;
pub mod recent;
pub mod registry;
pub mod relaunch;
pub mod render;
pub mod restore;
pub mod revert;
pub mod roots;
pub mod routes;
pub mod screen;
pub mod search;
pub mod session;
pub mod sqlite;
pub mod term;
pub mod textdiff;
pub mod themes;
pub mod upload;
pub mod update;
pub mod version;
pub mod watch;
pub mod workspace;
pub mod worktree;
pub mod wsconn;
pub mod wsio;
pub mod wsstate;
pub mod wtname;

use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

pub fn serve(listener: TcpListener, startup_roots: Vec<PathBuf>) {
    // Notices raised while no browser was connected are the point of the
    // store; load them before anything can connect.
    crate::notify::load();
    // Sessions outlive roost, so the registry must be rebuilt from disk
    // and live processes rather than assumed empty.
    // Lock files a previous roost left behind. systemd stops it with SIGTERM,
    // which unwinds nothing, so `idelock::Lock::drop` never runs and every
    // restart strands one file per open project. Swept before anything binds,
    // so this instance's own locks — written later, as projects open — are
    // never candidates. Only files that say `ideName: roost`, whose pid is
    // known dead, and whose port answers nothing: `~/.claude/ide` belongs to
    // every IDE on the host, not to us.
    let swept = crate::idelock::sweep_strays();
    if swept.removed > 0 {
        eprintln!("roost: startup reap — {} stale ide lock file(s) from a previous run", swept.removed);
    }
    // Periodic, and it only ever logs — see health.rs for why it may not
    // repair anything and why it calls nothing that reaps.
    crate::health::spawn();
    let report = registry::reconcile(&startup_roots);
    if report.dead_sockets > 0 || report.gone_projects > 0 {
        eprintln!(
            "roost: startup reap — {} dead sockets, {} sessions for missing projects",
            report.dead_sockets, report.gone_projects
        );
    }
    // A rename found at startup follows here, as on every throttled pass:
    // after the sweep, with nothing locked (#158 §5). Every one, not only
    // those this pass wrote: a previous run that died between writing
    // `.moved-to` and following would otherwise leave its sessions stranded
    // for good, and following is idempotent.
    let moved: Vec<registry::Moved> =
        report.moved.into_iter().map(|m| registry::Moved { fresh: true, ..m }).collect();
    registry::follow_moves(&moved);
    // Not fatal: the hook is how `roost worktree-hook` (Task 8) reaches a
    // running server at all, but a project with an unwritable state dir
    // must still serve every existing project rather than refuse to start.
    if let Err(e) = crate::hooksock::start() {
        eprintln!("roost: worktree hook socket not started: {e}");
    }
    // Not fatal either: without it only `roost mcp`'s browser and handoff
    // tools are missing.
    if let Err(e) = crate::browser::start() {
        eprintln!("roost: browser bridge socket not started: {e}");
    }
    // An explicit operator setting, so silence here would look like "my edits
    // do nothing". The optional user directory is different: absent is normal
    // and says nothing, so it warns about neither.
    if let Some(d) = std::env::var_os("ROOST_STATIC") {
        let p = std::path::Path::new(&d);
        if !p.is_dir() {
            eprintln!(
                "roost: ROOST_STATIC={} is not a readable directory; serving embedded assets",
                p.display()
            );
        }
    }
    // Per connection, not once: a root added from the front page must be
    // seen by the next request. An env read and one small file parse, the
    // cost the rest of config already pays per request.
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        std::thread::spawn(move || {
            // Resolved on the connection's own thread: on the accept thread
            // a slow or blocking config read would stall every other
            // pending connection behind it.
            let roots = projects::roots();
            if is_ws(&stream) {
                route_ws(stream, &roots);
            } else {
                routes::handle(stream, &roots);
            }
        });
    }
}

/// `/ws/{project}/_workspace` and `/ws/{project}/term/{name}` are peeked
/// apart here so each gets its own handler; both re-check Origin themselves.
fn route_ws(stream: TcpStream, roots: &[PathBuf]) {
    // Room for a nested path in encoded form, where a non-ASCII letter is six
    // bytes: a truncated target would route to the wrong handler.
    let mut buf = [0u8; 4096];
    // Poll like is_ws does, but wait for the whole request line (CRLF), not
    // just a fixed byte count: a short peek can land mid-path (e.g.
    // "GET /ws/proj/_worksp"), truncating "_workspace" and silently
    // misrouting the connection to the wrong handler.
    let mut n = 0usize;
    for _ in 0..50 {
        match stream.peek(&mut buf) {
            Ok(k) => {
                n = k;
                if buf[..n].windows(2).any(|w| w == b"\r\n") || n == buf.len() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(2));
            }
            Err(_) => return,
        }
    }
    let head = String::from_utf8_lossy(&buf[..n]);
    let Some(target) = head.split_whitespace().nth(1) else { return };
    let segs = ws_segments(target);
    // The project identifier can now be a nested rel path (e.g.
    // /ws/karpie/src/_workspace), so it's no longer just `segs[0]` — split
    // from the right off the fixed trailing marker instead, the same way
    // routes.rs's frag route does. This can misfire only if a real project
    // directory is itself named "_workspace" at exactly this position;
    // unlike static/ws/frag (checked by projects::RESERVED because they sit
    // on the plain-HTTP URL surface too), "_workspace" isn't reserved
    // there, since it belongs only to this websocket surface.
    if segs == ["_roots"] {
        return roots::handle_ws(stream);
    }
    let is_workspace_request =
        segs.len() >= 2 && segs[segs.len() - 1] == "_workspace";
    if is_workspace_request {
        let project = segs[..segs.len() - 1].join("/");
        if let Some(dir) = projects::resolve_project(roots, &project) {
            return wsconn::handle(stream, &project, dir);
        }
        return;
    }
    // `/ws/{project}/chat/{name}`: the chat view of a terminal (`chat.rs`).
    // Checked before the fallthrough below, whose parser would refuse it.
    if segs.len() >= 3 && segs[segs.len() - 2] == "chat" {
        return chat::handle_ws(stream, roots);
    }
    // Anything else (including a well-formed .../term/{name}) is
    // term::handle_ws's own job to parse and validate for real; this
    // function's only other responsibility is routing _workspace.
    term::handle_ws(stream, roots);
}

/// The segments of a `/ws/…` target, each percent-decoded.
///
/// Decoded because a browser encodes what it must: `new WebSocket` on a
/// project called `my app` asks for `/ws/my%20app/…`, and matched as it
/// arrived that names no directory. The page (decoded by `http::parse`) would
/// load and its socket be refused, so the project never opened.
///
/// `decode_storage_key`, the plain decoder, and not `http::percent_decode`,
/// which also turns `+` into a space: a page loaded before clients encoded
/// the name still asks for `/ws/gtk+/…`, and CLAUDE.md's table starts with
/// the session that reading killed. Split first, so an encoded slash cannot
/// move the fixed trailing segments the callers match on.
pub(crate) fn ws_segments(target: &str) -> Vec<String> {
    target
        .trim_start_matches("/ws/")
        .split('/')
        .filter(|s| !s.is_empty())
        .map(projects::decode_storage_key)
        .collect()
}

/// Peek the first bytes without consuming them: websocket requests go to
/// tungstenite with the request intact; everything else to the HTTP parser.
fn is_ws(stream: &TcpStream) -> bool {
    let mut buf = [0u8; 8];
    for _ in 0..50 {
        match stream.peek(&mut buf) {
            Ok(n) if n >= 8 => return &buf[..8] == b"GET /ws/",
            Ok(_) => std::thread::sleep(Duration::from_millis(2)),
            Err(_) => return false,
        }
    }
    false
}
