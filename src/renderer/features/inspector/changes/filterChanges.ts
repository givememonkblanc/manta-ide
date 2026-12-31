export function filterChanges<T extends { path: string }>(entries: T[], query: string): T[] {
  const terms = query.trim().replaceAll("\\", "/").toLowerCase().split(/\s+/);
  if (!terms[0]) return entries;
  return entries.filter(({ path }) => {
    const normalized = path.replaceAll("\\", "/").toLowerCase();
    return terms.every((term) => normalized.includes(term));
  });
}
