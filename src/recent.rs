//! When each project was last used, so the front page can put the ones someone
//! is working in at the top.
//!
//! A one-byte marker per project, `state/used/<storage key>`, whose mtime is
//! the answer. Nothing else on disk could give it: a layout file is rewritten
//! by a restart's own bookkeeping as well as by a person, and a terminal
//! someone types into all day touches no file of roost's at all.
//!
//! **Only something a person did counts**: opening the page, typing in a
//! terminal or the chat, editing a file. A websocket connecting does not. An
//! open tab reconnects by itself, so after a restart every project with a
//! forgotten tab would claim to be the most recent one.
//!
//! This is a display order and nothing more. Every failure here is silent and
//! costs a row its place in a list, so no decision may ever be based on it.
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

/// How often one project's marker is rewritten. Typing calls `touch` on every
/// keystroke, and the order of a list does not need better than this.
const EVERY: Duration = Duration::from_secs(30);

static TEST_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Points a test binary's markers away from the real state directory of
/// whoever runs it. For the integration tests, which link this crate without
/// `cfg(test)`; `ideport::set_ports_dir_for_test` is the same seam. A
/// `ROOST_STATE_DIR` a test sets itself still wins.
pub fn set_dir_for_test(dir: PathBuf) {
    let _ = TEST_DIR.set(dir);
}

fn dir() -> PathBuf {
    match TEST_DIR.get() {
        Some(d) if std::env::var_os("ROOST_STATE_DIR").is_none() => d.clone(),
        _ => crate::wsstate::state_dir().join("used"),
    }
}

/// The front-page row a URL counts towards: a worktree is a child row, so
/// work in one is use of its project.
fn row_url(url: &str) -> &str {
    url.split("/.claude/").next().unwrap_or(url)
}

/// Records that `project` is being used now. Throttled, and the lock is
/// released before the write (CLAUDE.md: never hold one across I/O).
pub fn touch(project: &str) {
    // Unit tests drive the routes that call this without pointing
    // ROOST_STATE_DIR anywhere, which would write into the real state
    // directory of whoever runs them.
    #[cfg(test)]
    if std::env::var_os("ROOST_STATE_DIR").is_none() {
        return;
    }
    static LAST: OnceLock<Mutex<HashMap<PathBuf, Instant>>> = OnceLock::new();
    let path = dir().join(crate::projects::storage_key(row_url(project)));
    {
        let mut last = LAST.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
        if last.get(&path).is_some_and(|t| t.elapsed() < EVERY) {
            return;
        }
        last.insert(path.clone(), Instant::now());
    }
    let _ = std::fs::create_dir_all(dir());
    let _ = std::fs::write(&path, b"\n");
}

/// `touch` for bytes a browser sent to a terminal. Anything starting with ESC
/// is left out: xterm answers a program's queries and reports focus by itself,
/// and replaying a screen on reconnect makes it do so with nobody there.
pub fn touch_typed(project: &str, bytes: &[u8]) {
    if bytes.first().is_some_and(|b| *b != 0x1b) {
        touch(project);
    }
}

/// Last use by front-page row URL. A project with no marker yet falls back to
/// its layout file's mtime, or its worktrees': the best evidence there is for
/// everything used before markers existed.
pub fn all() -> HashMap<String, SystemTime> {
    let mut out: HashMap<String, SystemTime> = HashMap::new();
    let add = |out: &mut HashMap<String, SystemTime>, key: &str, e: &std::fs::DirEntry| {
        let Ok(t) = e.metadata().and_then(|m| m.modified()) else { return };
        let url = crate::projects::decode_storage_key(key);
        let slot = out.entry(row_url(&url).to_string()).or_insert(t);
        *slot = (*slot).max(t);
    };
    if let Ok(rd) = std::fs::read_dir(crate::wsstate::state_dir()) {
        for e in rd.flatten() {
            if let Some(key) = e.file_name().to_string_lossy().strip_suffix(".json") {
                add(&mut out, key, &e);
            }
        }
    }
    let mut marked = HashMap::new();
    if let Ok(rd) = std::fs::read_dir(dir()) {
        for e in rd.flatten() {
            add(&mut marked, &e.file_name().to_string_lossy(), &e);
        }
    }
    out.extend(marked);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_state(f: impl FnOnce(&std::path::Path)) {
        let _g = crate::wsstate::STATE_ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let d = tempfile::tempdir().unwrap();
        std::env::set_var("ROOST_STATE_DIR", d.path());
        f(d.path());
        std::env::remove_var("ROOST_STATE_DIR");
    }

    fn aged(path: &std::path::Path, secs: u64) -> SystemTime {
        let t = SystemTime::UNIX_EPOCH + Duration::from_secs(secs);
        std::fs::write(path, "{}").unwrap();
        std::fs::File::options().write(true).open(path).unwrap().set_modified(t).unwrap();
        t
    }

    #[test]
    fn work_in_a_worktree_is_use_of_its_project() {
        with_state(|_| {
            touch("team/app/.claude/worktrees/fix");
            let all = all();
            assert!(all.contains_key("team/app"), "{all:?}");
            assert_eq!(all.len(), 1, "{all:?}");
        });
    }

    /// A marker wins even over a newer layout: roost rewrites a layout for
    /// reasons of its own.
    #[test]
    fn a_layout_counts_only_until_there_is_a_marker() {
        with_state(|d| {
            let old = aged(&d.join("a.json"), 1_000);
            let newer = aged(&d.join("a%2F.claude%2Fworktrees%2Fw.json"), 2_000);
            assert!(old < newer);
            assert_eq!(all().get("a"), Some(&newer), "the latest of a project's layouts");
            std::fs::create_dir_all(dir()).unwrap();
            let marked = aged(&dir().join("a"), 1_500);
            assert_eq!(all().get("a"), Some(&marked));
        });
    }

    #[test]
    fn what_a_terminal_says_by_itself_is_not_use() {
        with_state(|_| {
            touch_typed("quiet", b"\x1b[?1;2c");
            touch_typed("quiet", b"\x1b[I");
            touch_typed("quiet", b"");
            assert!(all().is_empty(), "{:?}", all());
            touch_typed("quiet", b"l");
            assert!(all().contains_key("quiet"));
        });
    }
}
