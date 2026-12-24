import fs from "node:fs";
import path from "node:path";

import type { UiLayoutState } from "../shared/types";
import { getConfigDir, safeWritePrivateFile } from "./platform";

export interface PersistedState {
  repoPaths: string[];
  hubUrl?: string;
  hubToken?: string;
  layout?: UiLayoutState;
}

function defaultStateFile(): string {
  return path.join(getConfigDir("manta-ide"), "state.json");
}

function legacyStateFile(): string {
  return path.join(getConfigDir("rustcode-ide"), "state.json");
}

export class WorkspaceStore {
  private readonly filePath: string;
  private readonly allowLegacyFallback: boolean;

  constructor(filePath?: string) {
    this.filePath = filePath ?? defaultStateFile();
    this.allowLegacyFallback = filePath === undefined;
  }

  load(): PersistedState {
    const candidates = this.allowLegacyFallback
      ? [this.filePath, legacyStateFile()]
      : [this.filePath];
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) {
          const raw = JSON.parse(fs.readFileSync(candidate, "utf8")) as Partial<PersistedState>;
          if (Array.isArray(raw.repoPaths)) {
            return {
              repoPaths: raw.repoPaths.filter(
                (p): p is string => typeof p === "string" && p.trim().length > 0 && fs.existsSync(p),
              ),
              hubUrl: typeof raw.hubUrl === "string" ? raw.hubUrl : undefined,
              hubToken: typeof raw.hubToken === "string" ? raw.hubToken : undefined,
              layout: raw.layout && typeof raw.layout === "object" ? raw.layout : undefined,
            };
          }
        }
      } catch {
        // Fall through to next candidate / clean default if state file is corrupted.
      }
    }

    return { repoPaths: [], hubUrl: "http://127.0.0.1:7700" };
  }

  save(state: PersistedState): void {
    const tmp = `${this.filePath}.tmp`;
    safeWritePrivateFile(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, this.filePath);
  }
}
