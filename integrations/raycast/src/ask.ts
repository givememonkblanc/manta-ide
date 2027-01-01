import { AI, environment, LaunchProps, showHUD } from "@raycast/api";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export default async function ask({ launchContext }: LaunchProps<{ launchContext: { id?: string } }>) {
  const id = launchContext?.id;
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    await showHUD("Start a Raycast task in Pado first");
    return;
  }
  const dir = join(homedir(), ".pado", "raycast", id);
  const file = (name: string) => join(dir, name);
  // Claim this request only once. No file paths or prompts come from the URL.
  try {
    await rename(file("request"), file("claimed"));
  } catch {
    await showHUD("Pado request expired or already claimed");
    return;
  }
  try {
    if (!environment.canAccess(AI)) throw Error("Raycast AI unavailable");
    const answer = await AI.ask(await readFile(file("claimed"), "utf8"));
    await writeFile(file("pending"), answer, { flag: "wx", mode: 0o600 });
    await rename(file("pending"), file("answer"));
  } catch {
    await writeFile(file("failed"), "", { flag: "wx" }).catch(() => {});
    await showHUD("Pado request failed or was cancelled");
  }
}
