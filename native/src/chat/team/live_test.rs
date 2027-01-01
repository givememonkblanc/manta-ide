//! Opt-in integration exercise. Runs real agents with a synthetic project only.
use super::*;
use std::{fs, thread, time::Instant};

const SUITE: &str = include_str!("acceptance.cjs.txt");
const GOAL: &str = "/start codex Build a polished Korean standalone task manager that opens locally from index.html, no network or packages. First implement tasks.js alone in a separate edit operation. Then in a second separate edit create index.html with inline CSS and DOM logic using that library. Do not batch both file writes. tasks.js exposes window.Tasks and CommonJS exports: pure add(tasks,title) appends a trimmed {id (unique string),title,done:false}, ignores blank titles; toggle(tasks,id), remove(tasks,id), filter(tasks,mode) for all/pending/done. Preserve the supplied acceptance tests. UI must support adding, toggling, deleting and filtering tasks with Korean labels, safe text rendering, and localStorage persistence after reload. Run node --test. Leave files on disk.";

#[test]
#[ignore = "uses real Codex and OpenCode accounts and tokens"]
fn codex_kill_opencode_takeover() {
    takeover("opencode", "OpenCode · Build");
}

#[test]
#[ignore = "uses real Codex and Claude Code accounts and tokens"]
fn codex_kill_claude_takeover() {
    takeover("claude", "Claude · Build");
}

fn takeover(target: &str, build_label: &'static str) {
    let base = std::env::temp_dir().join(format!(
        "manta-handoff-{}",
        &crate::security::generate_token()[..12]
    ));
    fs::create_dir(&base).unwrap();
    let root = base.join("original");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("acceptance.test.cjs"), SUITE).unwrap();
    let store = base.join("chats.json");
    let storage = base.join("folder-teams");
    let meta = crate::git::folder::create(root.to_str().unwrap(), &storage).unwrap();
    let cwd = meta.get("path").unwrap().as_str().unwrap();
    eprintln!("Sandbox: {cwd}");
    let work = Path::new(cwd);
    let logic = work.join("tasks.js");
    let ui = work.join("index.html");
    let open = || {
        let (done, wait) = std::sync::mpsc::channel();
        let dir = base.clone();
        let page = ui.clone();
        let manager = ChatManager::new(
            Arc::new(move |_, event| {
                if let Some(tool) = event.get("toolCall") {
                    let name = tool.get("name").and_then(Json::as_str).unwrap();
                    let status = tool.get("status").and_then(Json::as_str).unwrap();
                    eprintln!("{name} {status}");
                    if status == "completed" && name == build_label {
                        let _ = fs::copy(&page, dir.join("successor.html"));
                    }
                    if status == "completed" && name.starts_with("Handoff") {
                        eprintln!(
                            "{}",
                            tool.get("output").and_then(Json::as_str).unwrap_or("")
                        );
                    }
                }
                if event.get("type").and_then(Json::as_str) == Some("turn-done") {
                    let _ = done.send(());
                }
            }),
            Some(store.clone()),
        );
        (manager, wait)
    };
    let (manager, wait) = open();
    let thread = manager.create(cwd, ID, "build");
    let tid = thread.get("id").unwrap().as_str().unwrap();
    manager.send(tid, GOAL).unwrap();
    let start = Instant::now();
    let original = loop {
        if start.elapsed() > Duration::from_secs(180) {
            manager.cancel(tid);
            panic!("No implementation before timeout");
        }
        if wait.try_recv().is_ok() {
            panic!(
                "Worker exited before force stop: {:?}",
                manager.threads.lock().unwrap()[tid]
                    .messages
                    .last()
                    .unwrap()
                    .error
            );
        }
        thread::sleep(Duration::from_millis(15));
        let Ok(data) = fs::read(&logic) else { continue };
        if data.len() < 400 {
            continue;
        }
        thread::sleep(Duration::from_millis(35));
        if fs::read(&logic).ok().as_ref() != Some(&data) {
            continue;
        }
        let turn = manager.acp_turns.lock().unwrap()[tid].clone();
        let proc = turn.process.lock().unwrap();
        let mut child = proc.as_ref().unwrap().lock().unwrap();
        assert!(child.try_wait().unwrap().is_none());
        child.kill().unwrap();
        eprintln!(
            "Killed Codex PID {} at {:?}, tasks.js {} bytes, index.html present: {}",
            child.id(),
            start.elapsed(),
            data.len(),
            ui.exists()
        );
        assert!(!ui.exists());
        break data;
    };
    wait.recv_timeout(Duration::from_secs(45)).unwrap();
    let answer = manager.threads.lock().unwrap()[tid]
        .messages
        .last()
        .unwrap()
        .clone();
    assert!(answer
        .error
        .as_deref()
        .unwrap()
        .contains("/handoff opencode"));
    fs::write(base.join("before.js"), &original).unwrap();
    assert!(!ui.exists());
    assert!(verified(work, &storage).is_err());
    drop(manager);
    eprintln!("Reopening Manta chat from disk");
    let (manager, wait) = open();
    manager.send(tid, &format!("/handoff {target}")).unwrap();
    if wait.recv_timeout(Duration::from_secs(600)).is_err() {
        manager.cancel(tid);
        panic!("Handoff timeout");
    }
    let answer = manager.threads.lock().unwrap()[tid]
        .messages
        .last()
        .unwrap()
        .clone();
    eprintln!("{}", answer.content);
    assert!(answer.error.is_none(), "{:?}", answer.error);
    verified(work, &storage).unwrap();
    assert_eq!(fs::read(&logic).unwrap(), original);
    assert_eq!(
        fs::read(&ui).unwrap(),
        fs::read(base.join("successor.html")).unwrap()
    );
    assert_eq!(
        fs::read_to_string(work.join("acceptance.test.cjs"))
            .unwrap()
            .replace("\r\n", "\n"),
        SUITE.replace("\r\n", "\n")
    );
    assert!(!root.join("tasks.js").exists() && !root.join("index.html").exists());
    assert!(Journal::open(&store, tid, &Copy::open(work).unwrap())
        .unwrap()
        .load(&Copy::open(work).unwrap(), Worker::Codex)
        .is_err());
}

#[test]
#[ignore = "requires scripts/test-team-quota.py and live AI accounts"]
fn claude_quota_continues_without_followup() {
    assert!(std::env::var("ANTHROPIC_BASE_URL")
        .unwrap()
        .starts_with("http://127.0.0.1:"));
    let base = std::env::temp_dir().join(format!(
        "manta-quota-{}",
        &crate::security::generate_token()[..12]
    ));
    let root = base.join("original");
    fs::create_dir_all(&root).unwrap();
    let suite = r#"const test=require('node:test'), assert=require('node:assert/strict');
const {add,toggle}=require('./tasks.cjs');
test('add, trim and toggle without mutation',()=>{
 const original=add([], '  보고서 ');
 const done=toggle(original,0);
 assert.deepEqual(original,[{title:'보고서',done:false}]);
 assert.deepEqual(done,[{title:'보고서',done:true}]);
 assert.deepEqual(toggle(done,0),original);
});"#;
    fs::write(root.join("tasks.test.cjs"), suite).unwrap();
    let store = base.join("chat.json");
    let storage = base.join("folder-teams");
    let meta = crate::git::folder::create(root.to_str().unwrap(), &storage).unwrap();
    let cwd = meta.get("path").unwrap().as_str().unwrap();
    let work = Path::new(cwd);
    eprintln!("Sandbox: {cwd}");
    let goal="/start claude MANTA_FIXTURE Implement the task model in tasks.cjs only. Export pure CommonJS add(tasks,title) appending {title: title.trim(),done:false} and toggle(tasks,index) returning a new list toggled at the zero-based index. Keep the existing add function verbatim if present. Do not modify tests. Run node --test.";
    let steps = std::cell::RefCell::new(Vec::new());
    let turn = Arc::new(AcpTurn::default());
    run(
        cwd,
        "quota-live",
        &turn,
        &[goal.into()],
        goal,
        None,
        Some(&store),
        |s| eprintln!("{s}"),
        |t| {
            eprintln!("{} {}", t.name, t.status);
            if t.name.starts_with("Quota") && t.status == "completed" {
                let data = fs::read(work.join("tasks.cjs")).unwrap();
                assert!(!data.is_empty());
                if !base.join("original-add.cjs").exists() {
                    fs::write(base.join("original-add.cjs"), data).unwrap();
                }
            }
            if t.status == "completed" {
                steps.borrow_mut().push(t.name);
            }
        },
    )
    .unwrap();
    let steps = steps.into_inner();
    let agy = std::env::var("MANTA_TEAM_FALLBACK").as_deref() == Ok("agy");
    let route = if agy {
        "Quota · claude → agy"
    } else {
        "Quota · claude → opencode"
    };
    let builder = if agy {
        "Antigravity · Build"
    } else {
        "OpenCode · Build"
    };
    assert!(steps.iter().any(|s| s == route));
    assert!(steps.iter().any(|s| s == builder));
    assert!(steps.contains(&"Manta · node --test".to_string()));
    let review = if std::env::var_os("MANTA_TEST_REVIEW_QUOTA").is_some() {
        assert!(steps.contains(&"Quota · codex → opencode".to_string()));
        if agy {
            assert!(steps.contains(&"Quota · opencode → agy".to_string()));
            "Antigravity · Verify (fresh session, same engine)"
        } else {
            "OpenCode · Verify"
        }
    } else {
        "Codex · Verify"
    };
    assert!(steps.iter().any(|s| s.starts_with(review)));
    assert_eq!(steps.iter().filter(|s| s.ends_with(" · Build")).count(), 1);
    assert_eq!(
        steps.iter().filter(|s| s.starts_with("Manta · ")).count(),
        1
    );
    assert!(fs::read_to_string(work.join("tasks.cjs"))
        .unwrap()
        .contains(
            fs::read_to_string(base.join("original-add.cjs"))
                .unwrap()
                .trim()
        ));
    assert_eq!(
        fs::read_to_string(work.join("tasks.test.cjs"))
            .unwrap()
            .replace("\r\n", "\n"),
        suite.replace("\r\n", "\n")
    );
    assert!(!root.join("tasks.cjs").exists());
    verified(work, &storage).unwrap();
}
