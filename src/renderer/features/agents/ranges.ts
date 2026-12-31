// Locations in each working copy, not merge coordinates. Exclude context lines.
export function changedLines(diff:string) {
  const ranges:string[] = [];
  let line=0, first=0, removed=0;
  function flush() {
    if (first) ranges.push(first===line-1 ? String(first) : first+"–"+(line-1));
    else if (removed) ranges.push("−"+removed+" @ "+line);
    first=removed=0;
  }
  for (const row of diff.split("\n")) {
    const match = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(row);
    if (match) { flush(); line=Number(match[1]) || 1; }
    else if (line && row.startsWith("+")) { first ||= line; line++; }
    else if (line && row.startsWith("-")) removed++;
    else if (row.startsWith(" ")) { flush(); line++; }
    else if (row.startsWith("diff --git ")) { flush(); line=0; }
    if (ranges.length>=5) return ranges.join(", ")+" …";
  }
  flush();
  return ranges.join(", ");
}
