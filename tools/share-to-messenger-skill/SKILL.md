---
name: share-to-messenger
description: Share a claude.ai link (artifact, Claude Doc, shared chat, chat or project) into a Claude Messenger chat. Use when the user says "share this/<link> to Messenger", "send it to <chat> in Messenger", "post to Messenger", or similar.
---

# Share to Claude Messenger

Claude Messenger is the user's own artifact. Replace MESSENGER_URL with your copy's link: MESSENGER_URL
A share is one document written to its database with the `ArtifactData` tool (load it with ToolSearch `select:ArtifactData` if it is deferred). The user's open Messenger page posts it as a link card marked "via Claude" and deletes the document.

1. **The link.** Use the claude.ai link the user named. "This" means the artifact, doc or chat from this conversation; if there is none, ask for the link. Only `https://claude.ai/...` links. Never share the Messenger link itself.
2. **Who am I.** `ArtifactData` get, collection `data/users/me`, doc_id `whoami` → `data.uid`. If it is missing, use the `people` document with `owner: true`.
3. **The chat.** `ArtifactData` list, collection `conv`. Keep the ones whose `members` include my uid. Groups match by `name`. Direct messages match by the other member's name: `ArtifactData` profiles with their ids. If more than one chat or none matches, list the chats and ask.
4. **Kind.** `/share/` → `chat`; `/artifact/`, `/code/artifact/` or `/public/artifacts/` → `artifact` (`doc` when it is a Claude Doc); `/project/` → `project`; `/chat/` → `private-chat`; anything else → `other`.
5. **Write.** `ArtifactData` set, collection `inbox`, doc_id `sh-<base36 time>-<6 random chars>`, data:
   `{ conv, by: <my uid>, url, kind, title: <short name, at most 120 chars>, desc: "", note: <the user's note or "">, at: <now in ms> }`
6. **Tell the user** in one line: shared to <chat>; it appears when their Messenger page is open. For anything but a shared chat (`/share/`), remind them that only people they added in Claude's Share dialog can open it.

Never put secrets, passwords or personal data in the note. Share only what the user asked to share.
