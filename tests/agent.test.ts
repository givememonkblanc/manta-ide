import { expect, test } from "bun:test";
import { AcpChatClient } from "../src/main/chat/acp-client";

test("an unavailable agent rejects the turn instead of hanging", async () => {
  const agent = new AcpChatClient("manta-missing-test-binary", [], process.cwd(), "build");
  try {
    await expect(agent.ensureSession(process.cwd())).rejects.toThrow(/was not found/i);
    expect(agent.isAlive()).toBe(false);
  } finally {
    agent.dispose();
  }
});

test("PLAN cancels a write when the agent offers only allow options", async () => {
  const stub = `
    const lines = require("node:readline").createInterface({ input: process.stdin });
    const reply = (msg) => console.log(JSON.stringify({ jsonrpc: "2.0", ...msg }));
    lines.on("line", (line) => {
      const { method, id, result } = JSON.parse(line);
      if (method === "initialize") reply({ id, result: {} });
      if (method === "session/new") reply({ id: "permission", method: "session/request_permission",
        params: { toolCall: { kind: "edit" }, options: [{ kind: "allow_once", optionId: "yes" }] } });
      if (id === "permission") reply({ id: 2, result: { sessionId: result.outcome.outcome } });
    });`;
  const agent = new AcpChatClient("node", ["-e", stub], process.cwd(), "plan");
  try {
    expect(await agent.ensureSession(process.cwd())).toBe("cancelled");
  } finally {
    agent.dispose();
  }
});
