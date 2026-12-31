export type Theme = "dark" | "light" | "system";
export type Pack = { name: string; prompts: string[] };

export function parsePack(input: string): Pack {
  if (input.length > 32768) throw new Error("size");
  const data = JSON.parse(input);
  if (typeof data?.name !== "string" || !data.name.trim() || data.name.length > 48 ||
      !Array.isArray(data.prompts) || !data.prompts.length || data.prompts.length > 12 ||
      !data.prompts.every((p: unknown) => typeof p === "string" && p.trim() && p.length <= 2000)) {
    throw new Error("format");
  }
  return { name: data.name.trim(), prompts: [...new Set<string>(data.prompts)] };
}

export function loadPreference(key: string) {
  try { return localStorage.getItem("manta.desk." + key); } catch { return null; }
}

export function savePreference(key: string, value: string) {
  try { localStorage.setItem("manta.desk." + key, value); } catch { /* ephemeral profile */ }
}

export function initialTheme(): Theme {
  const theme = loadPreference("theme");
  return theme === "light" || theme === "dark" ? theme : "system";
}
