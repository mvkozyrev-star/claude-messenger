// Claude link detection. One config list, confirmed in M0 against real
// links from the account (see SPIKES.md). The app cannot fetch these pages;
// cards are built from what the sharer types.

export type ClaudeLinkKind = "chat" | "artifact" | "doc" | "project" | "private-chat" | "other";

export interface LinkPattern {
  kind: ClaudeLinkKind;
  label: string;
  re: RegExp;
}

const ID = "[A-Za-z0-9_-]+";

export const CLAUDE_LINK_PATTERNS: LinkPattern[] = [
  { kind: "chat", label: "Shared chat", re: new RegExp(`^https://claude\\.ai/share/${ID}/?$`) },
  // Claude Docs are published on the same artifact URLs, so a link of this
  // shape may be either; the share card lets the sharer pick.
  { kind: "artifact", label: "Artifact or doc", re: new RegExp(`^https://claude\\.ai/(?:artifact|code/artifact|public/artifacts)/${ID}/?(?:#[A-Za-z0-9-]*)?$`) },
  { kind: "project", label: "Project", re: new RegExp(`^https://claude\\.ai/(?:project|code/project)/${ID}`) },
  { kind: "private-chat", label: "Private chat", re: new RegExp(`^https://claude\\.ai/chat/${ID}/?$`) },
];

export function classifyLink(url: string): { kind: ClaudeLinkKind; label: string } | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const clean = `${u.origin}${u.pathname}${u.hash}`;
  for (const p of CLAUDE_LINK_PATTERNS) if (p.re.test(clean)) return { kind: p.kind, label: p.label };
  if (u.hostname === "claude.ai") return { kind: "other", label: "Claude link" };
  return null;
}

/** All https links in a text (plain text, before Markdown rendering). */
export function findLinks(text: string): string[] {
  return [...text.matchAll(/https:\/\/[^\s<>"')\]]+/g)].map((m) => m[0].replace(/[.,;:!?]+$/, ""));
}
