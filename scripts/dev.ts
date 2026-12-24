import { spawn } from "node:child_process";

const port = 5179;
const vite = spawn("bunx", ["vite", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  stdio: "inherit",
});

async function waitForVite(): Promise<void> {
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for dev server startup.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Vite dev server did not start in time");
}

await waitForVite();

const electron = spawn("bunx", ["electron", "."], {
  stdio: "inherit",
  env: {
    ...process.env,
    MANTA_IDE_DEV_URL: `http://127.0.0.1:${port}`,
  },
});

electron.on("exit", (code) => {
  vite.kill("SIGTERM");
  process.exit(code ?? 0);
});
