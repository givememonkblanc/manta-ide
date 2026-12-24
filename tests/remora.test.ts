import { expect, test } from "bun:test";
import { ChatManager } from "../src/main/chat/manager";
import { AGENT_PRESETS } from "../src/shared/presets";
import { resolvePresetCommand } from "../src/main/pty/presets";

test("new tabs and chats default to native and preserve explicit external selections", () => {
  const chat = new ChatManager();
  expect(chat.create(".").backend).toBe("manta-native");
  expect(AGENT_PRESETS[0].id).toBe("manta-native");
  expect(resolvePresetCommand("manta-native").cmd.slice(1)).toEqual(["--backend", "native"]);
  expect(chat.create(".", "manta-agy").backend).toBe("manta-agy");
  expect(chat.create(".", "manta-codex").backend).toBe("manta-codex");
});
