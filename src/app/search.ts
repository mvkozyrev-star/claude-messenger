// Search over the messages this page has loaded. Plain matching rather than an
// index: a few thousand messages scan in milliseconds, and nothing extra is
// downloaded. Filters (SPEC 6.10): in:<chat>, from:<person>, has:file,
// has:link, has:claude-link. A name with spaces goes in quotes: from:"Ann Lee".

import { classifyLink, findLinks } from "../domain/links";
import type { Msg } from "./model";

export interface Query {
  terms: string[];
  inChat?: string;
  from?: string;
  hasFile: boolean;
  hasLink: boolean;
  hasClaudeLink: boolean;
}

export function fold(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

export function parseQuery(q: string): Query {
  const out: Query = { terms: [], hasFile: false, hasLink: false, hasClaudeLink: false };
  for (const m of q.matchAll(/(\w+:)?(?:"([^"]*)"|(\S+))/g)) {
    const key = m[1]?.toLowerCase();
    const val = (m[2] ?? m[3] ?? "").trim();
    if (key === "in:") out.inChat = fold(val.replace(/^#/, ""));
    else if (key === "from:") out.from = fold(val.replace(/^@/, ""));
    else if (key === "has:") {
      const v = val.toLowerCase();
      if (v === "file") out.hasFile = true;
      else if (v === "link") out.hasLink = true;
      else if (v === "claude-link") out.hasClaudeLink = true;
    } else if (val) out.terms.push(fold(m[0]!.replace(/^"|"$/g, "")));
  }
  return out;
}

export function isEmpty(q: Query): boolean {
  return !q.terms.length && !q.inChat && !q.from && !q.hasFile && !q.hasLink && !q.hasClaudeLink;
}

/** The searchable text of a message (mention tokens already turned into names). */
export function haystack(m: Msg, plain: string): string {
  return fold([plain, m.file?.name ?? "", m.card?.title ?? "", m.card?.desc ?? ""].join(" \n"));
}

export function matches(q: Query, m: Msg, plain: string, chatName: string, authorName: string): boolean {
  if (m.del) return false;
  if (q.inChat && !fold(chatName).startsWith(q.inChat)) return false;
  if (q.from && !fold(authorName).startsWith(q.from)) return false;
  if (q.hasFile && !m.file) return false;
  const links = q.hasLink || q.hasClaudeLink ? findLinks(m.text) : [];
  if (q.hasLink && !links.length && !m.card) return false;
  if (q.hasClaudeLink && !m.card && !links.some((u) => classifyLink(u))) return false;
  const h = haystack(m, plain);
  return q.terms.every((t) => h.includes(t));
}
