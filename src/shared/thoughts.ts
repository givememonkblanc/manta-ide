/**
 * Thought records: the compact, engine-neutral history of what was intended and decided.
 *
 * Git records what changed in the code. When an agent rewrites hundreds of lines per request,
 * that no longer tells a person where the project stands or why. A thought record is written at
 * the end of a session (or a stage of it) and keeps only what outlives the conversation: what
 * was wanted, what was decided, what earlier decision was reversed, and which commits came out
 * of it. Records are plain Markdown files that can be read and edited by hand and handed to any
 * agent — the next session starts from the records, not from a transcript.
 *
 * They are NOT stored in the project. They describe what a person intended and decided, which
 * a code repository (above all a public one) must not carry. They live in Manta's private
 * documents store (`manta docs path`), keyed by the project, with their own history and an
 * optional private remote for other computers.
 */

/** Folder inside the project's private documents folder. */
export const THOUGHTS_DIR = "thoughts";

export interface ThoughtReversal {
  /** What is no longer true, in one sentence. */
  what: string;
  /** Id of the earlier record whose decision this replaces, when known. */
  supersedes?: string;
}

export interface ThoughtRecord {
  /** `YYYYMMDD-HHMMSS-xxxx`; also the file name without `.md`. Sorts chronologically. */
  id: string;
  title: string;
  /** ISO timestamp. */
  createdAt: string;
  /** Engine that produced it, e.g. `claude`, `codex`, `manta-native`. */
  engine: string;
  /** Permission mode of the session, e.g. `plan`, `build`, `yolo`. */
  mode: string;
  branch: string;
  /** Short hashes of the commits made during the recorded work. */
  commits: string[];
  /** What the person wanted. */
  intent: string[];
  /** What was decided and should be treated as settled from now on. */
  decisions: string[];
  /** Earlier decisions or directions that were given up. */
  reversed: ThoughtReversal[];
  /** What exists now as a result. */
  result: string[];
  /** What is still open. */
  open: string[];
}

/** The part of a record an agent writes; the rest is filled in by the IDE. */
export type ThoughtDraft = Pick<ThoughtRecord, "title" | "intent" | "decisions" | "reversed" | "result" | "open">;

const SECTIONS: Array<{ key: "intent" | "decisions" | "result" | "open"; heading: string }> = [
  { key: "intent", heading: "Intent" },
  { key: "decisions", heading: "Decisions" },
  { key: "result", heading: "Result" },
  { key: "open", heading: "Open" },
];
const REVERSED_HEADING = "Reversed";

export function newThoughtId(now: Date = new Date(), random: () => number = Math.random): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  const stamp =
    `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}` +
    `-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  const suffix = Math.floor(random() * 0x10000)
    .toString(16)
    .padStart(4, "0");
  return `${stamp}-${suffix}`;
}

export function thoughtFileName(id: string): string {
  return `${THOUGHTS_DIR}/${id}.md`;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Renders a record as Markdown with a small front-matter block. */
export function serializeThought(r: ThoughtRecord): string {
  const lines: string[] = [
    "---",
    `id: ${r.id}`,
    `created: ${r.createdAt}`,
    `engine: ${oneLine(r.engine)}`,
    `mode: ${oneLine(r.mode)}`,
    `branch: ${oneLine(r.branch)}`,
    `commits: ${r.commits.map(oneLine).join(" ")}`,
    "---",
    "",
    `# ${oneLine(r.title) || "Untitled"}`,
    "",
  ];
  const bullets = (items: string[]) => (items.length ? items.map((i) => `- ${oneLine(i)}`) : ["- (none)"]);
  for (const { key, heading } of SECTIONS) {
    if (key === "result") {
      lines.push(`## ${REVERSED_HEADING}`, "");
      lines.push(
        ...(r.reversed.length
          ? r.reversed.map((v) => `- ${oneLine(v.what)}${v.supersedes ? ` (supersedes ${oneLine(v.supersedes)})` : ""}`)
          : ["- (none)"]),
        "",
      );
    }
    lines.push(`## ${heading}`, "", ...bullets(r[key]), "");
  }
  return lines.join("\n");
}

/** Reads a record back. Tolerates hand edits: unknown sections are ignored, missing ones are empty. */
export function parseThought(text: string): ThoughtRecord | null {
  const normalized = text.replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(normalized);
  if (!fm) return null;
  const meta: Record<string, string> = {};
  for (const line of fm[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (!meta.id) return null;

  const body = normalized.slice(fm[0].length);
  const title = /^#\s+(.+)$/m.exec(body)?.[1].trim() ?? "Untitled";
  const sections: Record<string, string[]> = {};
  let current: string | null = null;
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = heading[1].toLowerCase();
      sections[current] = [];
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet && current) {
      const item = bullet[1].trim();
      if (item && item !== "(none)") sections[current].push(item);
    }
  }
  const list = (heading: string) => sections[heading.toLowerCase()] ?? [];
  const reversed: ThoughtReversal[] = list(REVERSED_HEADING).map((item) => {
    const m = /^(.*?)\s*\(supersedes\s+([^)\s]+)\)\s*$/.exec(item);
    return m ? { what: m[1].trim(), supersedes: m[2] } : { what: item };
  });
  return {
    id: meta.id,
    title,
    createdAt: meta.created ?? "",
    engine: meta.engine ?? "",
    mode: meta.mode ?? "",
    branch: meta.branch ?? "",
    commits: (meta.commits ?? "").split(/\s+/).filter(Boolean),
    intent: list("Intent"),
    decisions: list("Decisions"),
    reversed,
    result: list("Result"),
    open: list("Open"),
  };
}

/** Oldest first. Ids start with a UTC timestamp, so they sort chronologically. */
export function sortThoughts(records: ThoughtRecord[]): ThoughtRecord[] {
  return [...records].sort((a, b) => a.id.localeCompare(b.id));
}

/** Ids of records that a later record says it (partly) reversed, mapped to the reversing records. */
export function supersededBy(records: ThoughtRecord[]): Map<string, ThoughtRecord[]> {
  const out = new Map<string, ThoughtRecord[]>();
  for (const r of records) {
    for (const v of r.reversed) {
      if (!v.supersedes) continue;
      const list = out.get(v.supersedes) ?? [];
      if (!list.includes(r)) list.push(r);
      out.set(v.supersedes, list);
    }
  }
  return out;
}

const DRAFT_KEYS = ["title", "intent", "decisions", "reversed", "result", "open"] as const;

/**
 * The request sent to the session's own agent at the end of a piece of work. It answers with a
 * JSON object; the IDE writes the file, so this also works in read-only (PLAN) sessions.
 */
export function buildRecordPrompt(previous: ThoughtRecord[], maxPrevious = 8): string {
  const recent = sortThoughts(previous).slice(-maxPrevious);
  const earlier = recent.length
    ? recent
        .map((r) => {
          const decisions = r.decisions.length ? r.decisions.map((d) => `    - ${d}`).join("\n") : "    - (none)";
          return `- id ${r.id} — ${r.title}\n${decisions}`;
        })
        .join("\n")
    : "(none yet)";
  return [
    "Write a thought record for the work in this conversation so far. It will be saved in the repository and read by people and by other coding agents that never saw this conversation, so it must stand on its own.",
    "",
    "Reply with ONLY one JSON object in a ```json code block, with exactly these keys:",
    '- "title": one short line naming the work.',
    '- "intent": what the user wanted, as short statements. Include how the request changed during the conversation if it did.',
    '- "decisions": what was decided and should be treated as settled from now on. Each item must make sense without the conversation: name the file, API, rule or choice.',
    '- "reversed": earlier decisions or directions that were given up. Each item is {"what": "...", "supersedes": "<id of the earlier record below, or empty string>"}.',
    '- "result": what exists now because of this work (features, files, behaviour). Do not list commit hashes.',
    '- "open": what is still undecided or unfinished.',
    "",
    "Rules: every value except \"title\" is an array (use [] when empty). Keep each item to one sentence. Record decisions and intent, not the steps taken. Do not invent anything that was not said or done. Write in the language the user used. Do not run tools or change files for this request.",
    "",
    "Earlier records in this project (decisions you may be reversing):",
    earlier,
  ].join("\n");
}

function asStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return typeof value === "string" && value.trim() ? [value.trim()] : [];
  return value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean);
}

/** Extracts the draft from an agent's reply. Returns null when no usable JSON object is found. */
export function parseAgentDraft(reply: string): ThoughtDraft | null {
  const candidates: string[] = [];
  const fence = /```(?:json)?\s*\n([\s\S]*?)```/g;
  for (let m = fence.exec(reply); m; m = fence.exec(reply)) candidates.push(m[1]);
  const first = reply.indexOf("{");
  const last = reply.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(reply.slice(first, last + 1));

  for (const raw of candidates.reverse()) {
    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    const o = obj as Record<string, unknown>;
    if (!DRAFT_KEYS.some((k) => k in o)) continue;
    const reversedRaw = Array.isArray(o.reversed) ? o.reversed : [];
    const reversed: ThoughtReversal[] = [];
    for (const item of reversedRaw) {
      if (typeof item === "string" && item.trim()) reversed.push({ what: item.trim() });
      else if (item && typeof item === "object") {
        const what = String((item as Record<string, unknown>).what ?? "").trim();
        const supersedes = String((item as Record<string, unknown>).supersedes ?? "").trim();
        if (what) reversed.push(supersedes ? { what, supersedes } : { what });
      }
    }
    const draft: ThoughtDraft = {
      title: typeof o.title === "string" ? o.title.trim() : "",
      intent: asStrings(o.intent),
      decisions: asStrings(o.decisions),
      reversed,
      result: asStrings(o.result),
      open: asStrings(o.open),
    };
    const empty = !draft.intent.length && !draft.decisions.length && !draft.result.length && !draft.open.length;
    if (empty && !draft.title) continue;
    return draft;
  }
  return null;
}

/**
 * The context handed to a new session, in any engine, instead of an old transcript: the recent
 * records in order, with reversals spelled out so the newest state wins.
 */
export function buildContextBlock(records: ThoughtRecord[], limit = 6): string {
  const recent = sortThoughts(records).slice(-limit);
  if (!recent.length) return "";
  const lines: string[] = [
    "[Project thought records — context from earlier sessions. Later records override earlier ones; anything listed under \"Reversed\" is no longer true. Treat \"Decisions\" as settled unless I say otherwise.]",
    "",
  ];
  for (const r of recent) {
    const date = r.createdAt.slice(0, 10);
    lines.push(`### ${r.title} (${[date, r.engine, r.commits.length ? `commits ${r.commits.join(" ")}` : ""].filter(Boolean).join(", ")})`);
    const section = (name: string, items: string[]) => {
      if (items.length) lines.push(`${name}:`, ...items.map((i) => `- ${i}`));
    };
    section("Intent", r.intent);
    section("Decisions", r.decisions);
    section("Reversed", r.reversed.map((v) => v.what));
    section("Result", r.result);
    section("Open", r.open);
    lines.push("");
  }
  lines.push("[End of thought records. My request follows.]");
  return lines.join("\n");
}
