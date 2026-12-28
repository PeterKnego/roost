//! Terminal websocket: one connection = one attachment to a session in
//! `session`. The session owns the PTY and outlives this connection.
//!
//! Only the writer thread ever writes. tungstenite answers an inbound `Ping`
//! or `Close` from the object that *read* it, which would splice a reply into
//! whatever frame the writer is part-way through — and this writer is pumping
//! PTY output continuously, so it is nearly always part-way through one.
//! `wsio::Gate` takes writing away from the reader once the writer exists,
//! and the reader forwards the reply instead. Collapsing to a single thread,
//! as `ide.rs` does, is not an option here: a poll interval would land on
//! every keystroke echo. See
//! `docs/superpowers/specs/2026-08-22-one-writer-per-socket-design.md`.
use crate::session;
use crate::wsio::{Gate, GatedStream};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tungstenite::handshake::server::{Request as WsRequest, Response as WsResponse};
use tungstenite::protocol::{Role, WebSocketConfig};
use tungstenite::{accept_hdr_with_config, Message, WebSocket};

/// See wsconn.rs's identical constant for the rationale: bound below
/// tungstenite's 64 MiB default so an oversized frame is refused at the
/// protocol layer rather than buffered, with headroom above the 2 MB text
/// cap for framing overhead. This socket never carries file text, but there
/// is no reason its cap should be looser than the one that does.
const MAX_FRAME_BYTES: usize = crate::workspace::MAX_TEXT_BYTES * 4;

pub fn handle_ws(stream: TcpStream, roots: &[PathBuf]) {
    let mut path = String::new();
    // WebSocket handshakes bypass the same-origin policy: without this check any
    // page the user visits can open this socket and get a shell. See spec §Security.
    let allowed = crate::config::allowed_origins();
    let config = WebSocketConfig::default().max_message_size(Some(MAX_FRAME_BYTES));
    // Open through the handshake and through every refusal below — each of
    // those closes this object itself, before any writer thread exists — and
    // closed at the one point a second writer appears.
    let gate = Gate::open();
    let accepted = accept_hdr_with_config(
        GatedStream::new(stream, gate.clone()),
        |req: &WsRequest, resp: WsResponse| {
            path = req.uri().path().to_string();
            let origin = req.headers().get("origin").and_then(|v| v.to_str().ok());
            if !crate::origin::origin_allowed(origin, &allowed) {
                eprintln!("roost: rejected ws origin={origin:?} (set allowed_origins)");
                return Err(tungstenite::http::Response::builder()
                    .status(403)
                    .body(Some("origin not allowed".to_string()))
                    .expect("static 403"));
            }
            Ok(resp)
        },
        Some(config),
    );
    let Ok(mut ws_read) = accepted else { return };

    // /ws/{project}/term/{name} — {project} may itself be multi-segment
    // (a nested rel path), so split from the right off the two fixed
    // trailing segments ("term", {name}) rather than assuming project is
    // segs[0], same rationale as lib.rs's route_ws for `_workspace`.
    let rest = path.trim_start_matches("/ws/");
    let segs: Vec<&str> = rest.split('/').filter(|s| !s.is_empty()).collect();
    if segs.len() < 3 || segs[segs.len() - 2] != "term" {
        let _ = ws_read.close(None);
        return;
    }
    let name = segs[segs.len() - 1];
    let project = segs[..segs.len() - 2].join("/");
    // Every failure below closes the socket, which the client sees only as a
    // terminal that never starts — no error text reaches the UI, because a
    // closed socket carries none. So each one must say why on the way out, or
    // a user whose terminal silently refuses to start (and whoever reads
    // `journalctl --user -u roost` afterwards) has nothing at all to go
    // on. Diagnosing an intermittent "live_sessions stayed empty" needed
    // exactly this and did not have it.
    let Some((dir, renamed_to)) = target(roots, &project, &crate::home::moved_to) else {
        eprintln!("roost: term socket refused — project {project:?} does not resolve under the roots");
        let _ = ws_read.close(None);
        return;
    };
    if let Some(new) = &renamed_to {
        eprintln!(
            "roost: term socket for {project:?}, renamed to {new:?} — attaching {name} to an existing session only"
        );
    }
    // The guard that used to stand here asked `Hub::is_closing`, which takes
    // the *hub* mutex — while the spawn it was guarding is serialised by the
    // *session* mutex. A check on a different lock from the operation it
    // guards orders nothing: a connect could pass it and spawn arbitrarily
    // later, and did, leaving a live shell in a project the user had closed.
    //
    // `session::attach` now decides for itself, under the one lock that also
    // serialises the close (see `session::Registry`), so both orders are
    // correct and there is no window here to widen. The refusal comes back
    // below as an error, where it is answered rather than pre-empted.
    // Must run before `attach`, not after: `attach` builds the spawned
    // shell's environment (`session::session_env`) from
    // `ide::port_for(project)`, which on a brand-new project's first-ever
    // terminal has nothing to find yet — the only other thing that starts
    // the ide listener is `Hub::for_project`, and there is no earlier
    // `_workspace` connection to have called that already. Caught by driving
    // a real `claude` through this exact path (see this task's report): the
    // very first shell spawned in a fresh project came up with no
    // `CLAUDE_CODE_SSE_PORT` at all.
    //
    // Calls `ide::for_project` directly rather than the full
    // `Hub::for_project` (which also still runs, unchanged, further down):
    // `ide`'s registry is deliberately its own, separate from the hub's (see
    // its doc comment) precisely so a caller can guarantee the listener
    // exists without paying for `Hub::new`'s own blocking I/O (wsstate load,
    // buffer reconciliation) too. That distinction is load-bearing, not
    // just an optimisation — an earlier version of this fix called the full
    // `Hub::for_project` here and broke five unrelated integration tests
    // that open this websocket and immediately assume `attach` has already
    // run server-side (e.g. an immediately-following `POST /paste`, which
    // got a genuine "no such session" 404). That race already existed
    // before this task (the handshake completes, and so the client's
    // connect call returns, before `attach` is ever called) — it was just
    // narrow enough not to lose in practice. `Hub::new`'s I/O was enough
    // extra width to lose it routinely under load; `ide::for_project`
    // alone (TCP bind, token, one small file write) was not.
    //
    // **Not redundant with `Hub::for_project`, and deleting it silently kills
    // IDE integration for every reopened project.** The comment above frames
    // this as a first-terminal race, which reads like something the hub's own
    // call already covers once a `_workspace` socket exists. It does not, past
    // the first close: `CloseProject` calls `ide::stop`, which removes the
    // *ide* registry entry, but nothing ever removes the project from
    // `hub::REGISTRY` — so `Hub::for_project`'s `or_insert_with` closure, the
    // only other caller of `ide::for_project`, can never run again for that
    // project for the life of the process. After one close this line is the
    // *only* path that can rebuild the listener, and the failure is invisible:
    // shells still spawn, they just spawn with no `CLAUDE_CODE_SSE_PORT` and
    // no lock file, so `claude` silently comes up with no IDE at all.
    // `tests/integration.rs::reopening_a_closed_project_rebuilds_its_ide_listener`
    // is what fails if this goes.
    //
    // A renamed project's old URL gets its listener below instead, after
    // `attach_existing` succeeds: nothing is spawned there, so the ordering
    // need above does not apply.
    if renamed_to.is_none() {
        crate::ide::for_project(&project, dir.clone());
    }
    let attached = match &renamed_to {
        Some(new) => session::attach_existing(&project, name, &dir, new),
        None => session::attach(&project, name, &dir),
    };
    // #158 §5b: the old URL's listener — keyed by the old URL, the session's
    // home and the key its port and token are persisted under — over the
    // new directory. The followed Claude's environment holds the old key's
    // `CLAUDE_CODE_SSE_PORT`, and after a restart nothing else rebuilds the
    // listener it redials: no hub is ever opened for a URL that no longer
    // resolves. Skipping this left Alt+K dead for every followed Claude after
    // every deploy (#170's failure). Only on a successful attach, so the
    // listener exists only where a followed session really does. And
    // retargeted, since `for_project` hands back an existing listener as it
    // is — built, before the rename, over the directory that is gone.
    //
    // Accepted cost, for this slice (noted for the final review): that
    // listener's lock file names the new directory, beside the new
    // project's own lock file. A fresh `claude` started in the new project
    // may pick the old key's. Its `ROOST_PROJECT` is the new project, so
    // `idesess::session_of_in` reads it as `Outside`, delivery targets the
    // old key, and its proposals park against a hub nobody opens: they do
    // *not* reach the new project's page. No collision otherwise: the
    // registry, the port record and the token are all keyed by project, and
    // the lock file is named by port.
    if let (Ok(_), Some(_)) = (&attached, &renamed_to) {
        crate::ide::for_project(&project, dir.clone());
        crate::ide::retarget(&project, &dir);
    }
    let att = match attached {
        Ok(a) => a,
        Err(e) => {
            eprintln!("roost: term socket refused — attach {project}/{name} failed: {e}");
            // Flushed as well as closed: `close` only *enqueues* the frame,
            // and a Close that is never written reaches the browser as 1006,
            // which `onclose` reads as a dead connection and answers with a
            // reconnect — back into this same refusal on a backoff. Defensive
            // rather than demonstrated: removing the flush does not fail
            // `an_unreserved_terminal_connect_creates_nothing_and_closes_cleanly`,
            // so treat it as cheap insurance, not as a tested property.
            //
            // The reason travels in the frame because this stderr line reaches
            // only the journal, and the person at the browser is often on
            // another machine (#123). A close with a code is still a clean
            // close, so `app.js` still does not reconnect into this refusal.
            let _ = ws_read.close(Some(tungstenite::protocol::CloseFrame {
                code: tungstenite::protocol::frame::coding::CloseCode::Error,
                reason: close_reason(&e).into(),
            }));
            let _ = ws_read.flush();
            return;
        }
    };
    // Only the attach that spawned the shell carries a launch (see
    // `session::Attachment::launch`), so a reconnect or a mirroring browser
    // never types it twice. Typed through `write_input` — the same lock-free
    // path as keystrokes from the browser — and before any browser input
    // can arrive on this socket, so it lands at the shell's first prompt.
    if let Some(l) = att.launch {
        let typed = crate::launch::keystrokes(l.launch, l.session.as_ref());
        if let Err(e) = session::write_input(&att.key, &typed) {
            eprintln!("roost: could not start {:?} in {project}/{name}: {e}", l.launch);
        }
    }
    let Ok(write_half) = ws_read.get_ref().try_clone_inner() else { return };
    // From here on this connection has two threads and exactly one writer.
    gate.close();
    // Shared so the read thread can send the control replies it no longer
    // writes itself. The lock is held across a whole `send` deliberately:
    // these sockets are blocking, so `send` queues and flushes one frame
    // before returning, and nothing can be spliced into it. Locking the
    // stream per `write` call would not do — a frame can drain in several
    // calls and a splice fits between them.
    //
    // CLAUDE.md forbids holding a lock across blocking I/O, and that rule is
    // about a *shared* lock stalling unrelated work — the session registry
    // held across a PTY write wedged every session in every project. This
    // lock guards the socket being written, its only contenders are this
    // connection's own two threads, and the wait is one frame long.
    let ws_write: Arc<Mutex<WebSocket<TcpStream>>> =
        Arc::new(Mutex::new(WebSocket::from_raw_socket(write_half, Role::Server, None)));
    let ws_ctl = ws_write.clone();
    let rx = att.rx;
    // recv_timeout rather than recv: a session can be silent for hours, and
    // this thread is the only one that ever writes to this socket. Without a
    // periodic write, a peer that vanished without TCP noticing (a slept
    // laptop, a moved network) is never discovered — the read loop below
    // blocks forever, and the attachment goes on holding a `sizes` entry that
    // clamps the PTY to its dead geometry for every live client, since
    // `min_geometry` takes the smallest attachment. A failed write is
    // positive evidence the peer is gone; silence is evidence of nothing,
    // which is why nothing here times an attachment out on suspicion.
    let ping_every = crate::config::ping_interval();
    let out = std::thread::spawn(move || {
        loop {
            let msg = match rx.recv_timeout(ping_every) {
                Ok(chunk) => Message::Binary(chunk.into()),
                // Browsers answer a Ping without involving page JavaScript,
                // and the reply lands in the read loop below, which already
                // ignores frames it has no use for.
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Message::Ping(Vec::new().into()),
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            };
            if ws_write.lock().unwrap_or_else(|e| e.into_inner()).send(msg).is_err() {
                break;
            }
        }
        let mut w = ws_write.lock().unwrap_or_else(|e| e.into_inner());
        let _ = w.close(None);
        let _ = w.get_ref().shutdown(std::net::Shutdown::Both);
    });

    // `StartTerminal` (hub.rs) refreshes `live_sessions` before the PTY
    // actually exists — the real spawn happens here, via `attach` — so
    // without this, every mirrored browser (and the tab's own client, on
    // its next `State`) would keep seeing "not live" until some unrelated
    // intent happened to touch the hub. No later task wires attach back to
    // the hub, so this connection does it directly: look the hub up
    // (`for_project` does create the Hub and can start the project's
    // filesystem watcher if this happens to be the first connection, but
    // that setup runs off-thread, so it doesn't block here), lock it just
    // long enough to refresh and broadcast, then release before entering
    // the blocking read loop below.
    //
    // Placement matters: this must run *after* `out` is spawned, not
    // before. `out` is what drains this connection's own subscriber
    // channel (`att.rx`, a bounded 64-slot queue); a hub critical section
    // can legitimately run for seconds (the `gitio` calls under the hub
    // lock carry a 15s deadline), and nothing else reads that channel. If
    // this block ran first, output arriving on a busy session (e.g. a
    // build or Claude streaming) plus the scrollback replay could fill the
    // queue while this waited on the hub mutex; the pump thread's
    // `retain(|_, tx| tx.try_send(..).is_ok())` permanently drops any
    // subscriber whose queue fills, killing this tab's socket before it
    // ever started reading. With `out` already running first, the channel
    // is being drained the whole time this contends for the hub lock.
    //
    // Not for a renamed project's old URL. An attach there changes no
    // liveness (the session was already running, and its page is the new
    // project's, which lists it as a resident), and `Hub::for_project` on
    // the old URL would build a hub, watcher and IDE listener for a project
    // whose directory is gone, over the new one's.
    if renamed_to.is_none() {
        let hub = crate::hub::Hub::for_project(&project, dir.clone());
        let mut h = crate::hub::Hub::lock(&hub);
        h.refresh_live_sessions();
        let ev = h.snapshot_event(&String::new());
        h.broadcast(&ev);
    }
    // And every *other* project's ◆ panel: this attach is where the socket
    // file that panel counts actually appears (the hub's `TerminalStarted`
    // went out before it existed). Outside the block above — `broadcast_all`
    // locks every hub, including the one just released. Only when this
    // attach spawned the process: every tab that mirrors a session attaches
    // too, and a nudge per mere reconnect would have every browser on the
    // machine refetch (and `known_projects` fork `ps` per session) each time
    // one tab reloads.
    if att.spawned && renamed_to.is_none() {
        crate::hub::broadcast_all(&crate::proto::Event::ProjectsChanged { project: project.clone() });
    }

    loop {
        match ws_read.read() {
            Ok(Message::Binary(b)) => {
                crate::recent::touch_typed(&project, &b);
                if session::write_input(&att.key, &b).is_err() {
                    break;
                }
            }
            Ok(Message::Text(t)) => {
                if let Some(sz) = t.strip_prefix("resize:") {
                    if let Some((c, r)) = sz.split_once('x') {
                        if let (Ok(cols), Ok(rows)) = (c.parse(), r.parse()) {
                            session::resize(&att.key, att.id, cols, rows);
                        }
                    }
                }
            }
            // Sent by the one writer, because the reply tungstenite queued
            // on this object went into the gate's bit bucket. The existing
            // comment on the writer's ping tick notes browsers answer a Ping
            // without page JavaScript; this is the other direction, for a
            // peer that pings us.
            Ok(Message::Ping(p)) => {
                let _ = ws_ctl.lock().unwrap_or_else(|e| e.into_inner()).send(Message::Pong(p));
            }
            Ok(Message::Close(c)) => {
                let _ = ws_ctl.lock().unwrap_or_else(|e| e.into_inner()).send(Message::Close(c));
                break;
            }
            Err(_) => break,
            Ok(_) => {}
        }
    }
    session::detach(&att.key, att.id); // detach only; the session survives
    let _ = out.join();
}

/// Where a terminal socket for `project` attaches, and whether only to an
/// existing session: `project`'s own directory, or — when that does not
/// resolve — the directory its `.moved-to` (`moved_to`) names, with that
/// new URL (#158 §5b). `None` is the refusal. The project's own directory
/// wins whenever it resolves: a `.moved-to` that outlived a move back is
/// stale, and `reconcile` removes it.
///
/// `moved_to` is read only for a project that does not resolve, and only
/// when the URL has a session key's shape: it names a file under `sock/`.
/// `resolve_project` on the new URL may run git (a renamed worktree has a
/// dot segment); this runs on the connection's own thread with no lock held.
fn target(
    roots: &[PathBuf],
    project: &str,
    moved_to: &dyn Fn(&str) -> Option<String>,
) -> Option<(PathBuf, Option<String>)> {
    if let Some(dir) = crate::projects::resolve_project(roots, project) {
        return Some((dir, None));
    }
    if !session::valid_project(project) {
        return None;
    }
    let new = moved_to(project)?;
    let dir = crate::projects::resolve_project(roots, &new)?;
    Some((dir, Some(new)))
}

/// An attach error cut to fit a websocket Close reason, which RFC 6455 caps at
/// 123 bytes. Cut at a character boundary: tungstenite refuses a reason that
/// is not valid UTF-8, and a refused frame is a close with no reason at all,
/// which is the silence this exists to end.
fn close_reason(err: &str) -> String {
    const MAX: usize = 123;
    if err.len() <= MAX {
        return err.to_string();
    }
    let mut end = MAX - '…'.len_utf8();
    while !err.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &err[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The term socket's half of #158 §5b: a URL that does not resolve is
    /// refused unless its `.moved-to` names one that does, and then only as
    /// an attach to an existing session (the `Some(new)`).
    ///
    /// Revert-checked, run and restored: without the `resolve_project` on
    /// the new URL, fails "a .moved-to naming nothing that resolves is still
    /// a refusal"; with `moved_to` consulted before the project's own
    /// directory, fails "a project that resolves ignores a stale .moved-to".
    #[test]
    fn a_renamed_projects_old_url_attaches_existing_sessions_in_the_new_directory() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("now-here")).unwrap();
        std::fs::create_dir_all(root.path().join("still-here")).unwrap();
        let roots = vec![root.path().to_path_buf()];
        let new_dir = root.path().join("now-here").canonicalize().unwrap();

        assert_eq!(target(&roots, "was-here", &|_| None), None, "no .moved-to: the old refusal");
        assert_eq!(
            target(&roots, "was-here", &|p| (p == "was-here").then(|| "now-here".to_string())),
            Some((new_dir, Some("now-here".to_string()))),
            "the new directory, existing sessions only"
        );
        assert_eq!(
            target(&roots, "was-here", &|_| Some("nowhere".into())),
            None,
            "a .moved-to naming nothing that resolves is still a refusal"
        );
        assert_eq!(
            target(&roots, "still-here", &|_| Some("now-here".into())),
            Some((root.path().join("still-here").canonicalize().unwrap(), None)),
            "a project that resolves ignores a stale .moved-to"
        );
    }

    #[test]
    fn a_short_reason_is_sent_whole() {
        assert_eq!(close_reason("that session has ended"), "that session has ended");
    }

    /// The fixture puts the cut inside a character on purpose: an ASCII string
    /// cannot tell a byte cut from a character cut, and neither can bare `é`s,
    /// whose two-byte boundaries include the cut point (the first version of
    /// this test used those and passed against a byte cut). The leading `x`
    /// shifts every boundary by one.
    ///
    /// Revert-checked: cutting bytes and repairing with `from_utf8_lossy`
    /// fails the last assertion with a U+FFFD where an `é` was split.
    #[test]
    fn a_long_reason_is_cut_to_fit_at_a_character_boundary() {
        let long = format!("x{}", "é".repeat(100));
        let r = close_reason(&long);
        assert!(r.len() <= 123, "{} bytes", r.len());
        assert!(r.ends_with('…'), "a cut reason must say it was cut: {r:?}");
        let body = r.strip_prefix('x').unwrap().trim_end_matches('…');
        assert!(body.chars().all(|c| c == 'é'), "cut mid-character: {r:?}");
    }
}
