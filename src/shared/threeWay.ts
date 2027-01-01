import { compareText, lines, type Edit, type Review } from "./selectiveMerge";

export type MergeEdit = Edit & { conflict?: string[] };
export type MergeReview = Omit<Review,"edits"> & {
  base: string | null;
  edits: MergeEdit[];
  conflicts: number;
};

type Change = Edit & { incoming: boolean };

// Reconstruct one side of an overlapping region in common-ancestor coordinates.
function region(base: string[], start: number, end: number, changes: Change[], incoming: boolean) {
  let cursor = start;
  const parts: string[][] = [];
  for (const change of changes) {
    if (change.incoming !== incoming) continue;
    parts.push(base.slice(cursor, change.at), change.after);
    cursor = change.at + change.before.length;
  }
  parts.push(base.slice(cursor, end));
  return parts.flat();
}

const normalized = (text: string) => text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");

// null means the file is absent. An empty file is a distinct, valid snapshot.
export function threeWay(base: string | null, local: string | null, source: string): MergeReview | null {
  const target = local ?? "";
  const original = lines(target);
  const edits: MergeEdit[] = [];
  const result: MergeReview = { base, source, target, original, edits, conflicts: 0 };
  const incoming = normalized(source);
  if (local !== null && normalized(local) === incoming) return result;
  if (base !== null && normalized(base) === incoming) return result;
  if (base === null || local === null) {
    // Add/add or local deletion versus modification needs explicit consent.
    const edit: MergeEdit = { at: 0, before: original, after: lines(incoming) };
    if (base !== null || local !== null) {
      edit.conflict = lines(base ?? "");
      result.conflicts++;
    }
    edits.push(edit);
    return result;
  }

  const ours = compareText(base, local);
  const theirs = compareText(base, source);
  if (!ours || !theirs) return null;
  const ancestor = lines(normalized(base));
  const changes: Change[] = [
    ...ours.edits.map(e => ({ ...e, incoming: false })),
    ...theirs.edits.map(e => ({ ...e, incoming: true })),
  ].sort((a,b) => a.at - b.at || a.before.length - b.before.length);

  // Sweep both edit lists. Adjacent replacements are independent. Insertions
  // at the same gap overlap each other, but precede a replacement at that gap.
  let shift = 0;
  for (let i = 0; i < changes.length;) {
    const first = changes[i++];
    const group = [first];
    const start = first.at;
    let end = start + first.before.length;
    while (i < changes.length) {
      const next = changes[i];
      if (next.at >= end && !(start === end && next.at === start && !next.before.length)) break;
      group.push(next);
      end = Math.max(end, next.at + next.before.length);
      i++;
    }
    const at = start + shift;
    const current = region(ancestor, start, end, group, false);
    shift += current.length - (end - start);
    if (!group.some(e => e.incoming)) continue;
    const after = region(ancestor, start, end, group, true);
    if (current.join("") === after.join("")) continue;
    const edit: MergeEdit = { at, before: original.slice(at, at + current.length), after };
    if (group.some(e => !e.incoming)) {
      edit.conflict = ancestor.slice(start, end);
      result.conflicts++;
    }
    edits.push(edit);
  }
  return result;
}

// A bulk action never changes a resolution the user made by hand.
export function toggleSafe(review: MergeReview, picked: ReadonlySet<number>) {
  const next = new Set(picked);
  const safe = review.edits.flatMap((e,i) => e.conflict === undefined ? [i] : []);
  const all = safe.every(i => picked.has(i));
  for (const i of safe) {
    if (all) next.delete(i);
    else next.add(i);
  }
  return next;
}
