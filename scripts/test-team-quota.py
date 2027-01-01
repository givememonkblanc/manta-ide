"""Opt-in quota test. Uses a real Claude Code CLI against loopback, plus real
OpenCode or Antigravity, and (unless --review-quota) Codex. Runs with isolated Claude settings.
"""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["content-length"])))
        history = json.dumps(request.get("messages", []))
        tools = {tool["name"] for tool in request.get("tools", [])}
        if "MANTA_FIXTURE" not in history or "Write" not in tools or "toolu_manta" in history:
            self.send_response(429)
            self.send_header("Content-Type", "application/json")
            self.send_header("Retry-After", "3600")
            self.send_header("anthropic-ratelimit-unified-status", "rejected")
            self.end_headers()
            self.wfile.write(b'{"type":"error","error":{"type":"rate_limit_error","message":"Usage limit reached"}}')
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def send(event, **data):
            payload = json.dumps(dict(type=event, **data))
            self.wfile.write(f"event: {event}\ndata: {payload}\n\n".encode())
            self.wfile.flush()

        send("message_start", message=dict(
            id="msg_fixture", type="message", role="assistant", model=request["model"],
            content=[], stop_reason=None, stop_sequence=None, usage=dict(input_tokens=10, output_tokens=1)))
        send("content_block_start", index=0, content_block=dict(
            type="tool_use", id="toolu_manta", name="Write", input={}))
        tool_input = dict(file_path="tasks.cjs", content=(
            "exports.add = (tasks, title) => [...tasks, {title: title.trim(), done: false}];\n"))
        send("content_block_delta", index=0, delta=dict(
            type="input_json_delta", partial_json=json.dumps(tool_input)))
        send("content_block_stop", index=0)
        send("message_delta", delta=dict(stop_reason="tool_use", stop_sequence=None), usage=dict(output_tokens=30))
        send("message_stop")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review-quota", action="store_true", help="also simulate a limited Codex reviewer")
    parser.add_argument("--antigravity", action="store_true", help="use the signed-in agy CLI for implementation")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="manta-quota-") as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Endpoint) as server:
        env = {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC_", "CLAUDE_", "MANTA_TEST_"))}
        env.update(
            ANTHROPIC_BASE_URL=f"http://127.0.0.1:{server.server_port}",
            ANTHROPIC_AUTH_TOKEN="loopback-fixture",
            ANTHROPIC_MAX_RETRIES="0",
            CLAUDE_CONFIG_DIR=str(Path(tmp) / "claude-config"),
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
            CLAUDE_CODE_DISABLE_AUTO_MEMORY="1",
            CLAUDE_CODE_USE_POWERSHELL_TOOL="1",
        )
        env.pop("MANTA_TEAM_FALLBACK", None)
        if args.antigravity:
            env["MANTA_TEAM_FALLBACK"] = "agy"
        if args.review_quota:
            exe = Path(tmp) / ("codex.exe" if os.name == "nt" else "codex")
            # A process with the real CLI's NDJSON failure protocol. Only the
            # test subprocess sees this executable.
            program = r'''fn main() {
                use std::io::Read;
                std::io::stdin().read_to_end(&mut Vec::new()).unwrap();
                println!("{}", r#"{"type":"turn.failed","error":{"codexErrorInfo":"usageLimitExceeded","message":"Usage limit reached"}}"#);
                std::process::exit(1);
            }'''
            subprocess.run(["rustc", "-", "-o", str(exe)], input=program, text=True, check=True)
            if args.antigravity:
                # Reproduce the observed OpenCode failure: log quota once,
                # then keep the ACP request open instead of sending an error.
                acp = Path(tmp) / ("opencode.exe" if os.name == "nt" else "opencode")
                program = r'''fn main() {
                    use std::io::BufRead;
                    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
                        if line.contains("initialize") {
                            println!("{}",r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}"#);
                        } else if line.contains("session/new") {
                            println!("{}",r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"test"}}"#);
                        } else if line.contains("session/prompt") {
                            eprintln!("{}",r#"timestamp=2027-01-01T00:00:00.000Z level=ERROR run=test message="stream error" providerID=opencode modelID=test session.id=test small=false agent=build mode=primary error.error="AI_APICallError: Free usage limit reached.""#);
                            std::thread::sleep(std::time::Duration::from_secs(15));
                            break;
                        }
                    }
                }'''
                subprocess.run(["rustc", "-", "-o", str(acp)], input=program, text=True, check=True)
            env["PATH"] = tmp + os.pathsep + env["PATH"]
            env["MANTA_TEST_REVIEW_QUOTA"] = "1"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            subprocess.run(["cargo", "test", "--manifest-path", "native/Cargo.toml",
                            "claude_quota_continues_without_followup", "--", "--ignored", "--nocapture",
                            "--test-threads=1"], cwd=ROOT, env=env, check=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
