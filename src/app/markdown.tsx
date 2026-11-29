// A small Markdown subset rendered straight to Preact elements. No HTML string
// is ever built, so stored text can't inject markup. Links only for https.
//   **bold**  *italic* / _italic_  `code`  ```code block```  ~~strike~~
//   > quote   - list item   bare https:// links   [text](https://…)

import type { ComponentChildren, VNode } from "preact";

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\*[^*\n]+\*|_[^_\n]+_)|(\[[^\]\n]{1,200}\]\(https:\/\/[^\s)]{1,2000}\))|(https:\/\/[^\s<>()]{1,2000}[^\s<>().,;:!?'"])|(@\[[A-Za-z0-9_\-]{1,64}\])/g;

/** Names for `@[uid]` mention tokens; set by the app. */
export const mentionName = { of: (uid: string): string => uid, isMe: (_uid: string): boolean => false };

function inline(text: string, key = 0): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  let last = 0;
  let i = key;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const s = m[0];
    if (m[1]) out.push(<code key={i++}>{s.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={i++}>{inline(s.slice(2, -2), i * 100)}</strong>);
    else if (m[3]) out.push(<s key={i++}>{inline(s.slice(2, -2), i * 100)}</s>);
    else if (m[4]) out.push(<em key={i++}>{inline(s.slice(1, -1), i * 100)}</em>);
    else if (m[5]) {
      const close = s.indexOf("](");
      const label = s.slice(1, close);
      const href = s.slice(close + 2, -1);
      out.push(
        <a key={i++} href={href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>,
      );
    } else if (m[7]) {
      const uid = s.slice(2, -1);
      const label = uid === "all" ? "everyone" : mentionName.of(uid);
      out.push(
        <span key={i++} class={`mention ${mentionName.isMe(uid) || uid === "all" ? "me" : ""}`}>
          @{label}
        </span>,
      );
    } else if (m[6]) {
      out.push(
        <a key={i++} href={s} target="_blank" rel="noopener noreferrer">
          {s}
        </a>,
      );
    }
    last = at + s.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }): VNode {
  const blocks: VNode[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) body.push(lines[i++]!);
      i++;
      blocks.push(
        <pre key={key++} class="md-pre">
          <code>{body.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    if (/^>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) body.push(lines[i++]!.replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key++}>{withBreaks(body)}</blockquote>);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*[-*]\s+/, ""));
      blocks.push(
        <ul key={key++}>
          {items.map((t, j) => (
            <li key={j}>{inline(t)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && !lines[i]!.startsWith("```") && !/^>\s?/.test(lines[i]!) && !/^\s*[-*]\s+/.test(lines[i]!)) {
      para.push(lines[i++]!);
    }
    while (para.length && para[para.length - 1] === "") para.pop();
    if (para.length) blocks.push(<p key={key++}>{withBreaks(para)}</p>);
  }
  return <div class="md">{blocks}</div>;
}

function withBreaks(lines: string[]): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  lines.forEach((l, j) => {
    if (j > 0) out.push(<br key={`br${j}`} />);
    out.push(...inline(l, j * 1000));
  });
  return out;
}
