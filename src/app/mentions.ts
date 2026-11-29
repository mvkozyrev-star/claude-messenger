// Mentions are stored as `@[uid]` (names are never stored; they are looked up
// at render). The composer shows and edits them as `@Name`.

export interface Who {
  uid: string;
  name: string;
}

const AFTER = "(?=$|[^\\p{L}\\p{N}_])";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `@Name` to `@[uid]` for the given people; `@everyone` / `@channel` in a group. */
export function toTokens(text: string, people: Who[], group: boolean): string {
  let out = text;
  if (group) out = out.replace(new RegExp(`@(everyone|channel)${AFTER}`, "giu"), "@[all]");
  const byLength = [...people].filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  for (const p of byLength) out = out.replace(new RegExp(`@${esc(p.name)}${AFTER}`, "gu"), `@[${p.uid}]`);
  return out;
}

/** `@[uid]` back to `@Name`, for editing. */
export function fromTokens(text: string, nameOf: (uid: string) => string): string {
  return text.replace(/@\[([A-Za-z0-9_-]{1,64})\]/g, (_, u: string) => (u === "all" ? "@everyone" : `@${nameOf(u)}`));
}

/** The `@query` being typed just before the caret, if any. */
export function activeQuery(text: string, caret: number): { start: number; q: string } | null {
  const m = /(^|\s)@([^\s@]{0,30})$/u.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: caret - m[2]!.length - 1, q: m[2]! };
}
