import { diffArrays } from "diff";

export interface Edit {
  at: number;
  before: string[];
  after: string[];
}

type Snapshot = { content: string; truncated: boolean };

export function readable(file: Snapshot) {
  return !file.truncated && !/\0|\uFFFD|^\[Binary file: \d+ bytes\]$|\r(?!\n)/.test(file.content);
}

// Keep line terminators on their lines so a final newline is itself reviewable.
export function lines(text: string) {
  return text.replace(/^\uFEFF/, "").match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

export function compareText(target: string, source: string) {
  const original = lines(target);
  const normalize = (line: string) => line.replace("\r\n", "\n");
  const changes = diffArrays(original.map(normalize), lines(source).map(normalize), {
    timeout: 200,
    maxEditLength: 2500,
  });
  if (!changes) return null;
  const edits: Edit[] = [];
  let at = 0;
  for (let i = 0; i < changes.length; i++) {
    const part = changes[i];
    if (!part.added && !part.removed) {
      at += part.value.length;
      continue;
    }
    const before = part.removed ? part.value : [];
    const after = part.added ? part.value : changes[i + 1]?.added ? changes[++i].value : [];
    if (before.length === after.length) {
      before.forEach((line, j) => edits.push({ at: at + j, before: [line], after: [after[j]] }));
    } else {
      edits.push({ at, before, after });
    }
    at += before.length;
  }
  if (edits.length > 500) return null;
  return { original, edits, target, source };
}

export type Review = NonNullable<ReturnType<typeof compareText>>;

export function combine(review: Review, selected: ReadonlySet<number>) {
  const { original, edits, target } = review;
  const result: string[] = [];
  const eol = target.match(/\r?\n/)?.[0] ?? review.source.match(/\r?\n/)?.[0] ?? "\n";
  let cursor = 0;
  for (const [i, edit] of edits.entries()) {
    if (!selected.has(i)) continue;
    for (; cursor < edit.at; cursor++) result.push(original[cursor]);
    edit.after.forEach((line, j) => {
      const local = original[edit.at + j]?.match(/\r?\n$/)?.[0] ?? eol;
      result.push(line.replace(/\n$/, local));
    });
    cursor = edit.at + edit.before.length;
  }
  const joined = result.concat(original.slice(cursor)).map((line, i, all) =>
    i < all.length - 1 && !line.endsWith("\n") ? line + eol : line,
  ).join("");
  const bom = target.startsWith("\uFEFF") ? "\uFEFF" : "";
  return bom + joined;
}

export async function applySelection(
  review: Review,
  selected: ReadonlySet<number>,
  read: () => Promise<Snapshot[]>,
  write: (content: string) => Promise<void>,
) {
  const output = combine(review, selected);
  if (!selected.size || output === review.target) return false;
  const [target, source] = await read();
  if (!readable(target) || !readable(source) ||
      target.content !== review.target || source.content !== review.source) return false;
  await write(output);
  return true;
}
