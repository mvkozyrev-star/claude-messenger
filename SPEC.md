# Claude Messenger: specs handoff for Claude Code

Version 1.0, 2026-11-28. Working name "Claude Messenger" (internal only, see open questions).

## 1. Summary and recommendation

Claude Messenger is a small-team chat app (channels, DMs, threads, files, reactions, search) that lives entirely inside Claude as one shared artifact, so a team can talk and pass around Claude chats, artifacts and docs without a separate server.

**Recommended architecture: one multi-file artifact, owned inside the company's Claude Team or Enterprise organization, using the artifact runtime's own capabilities.** Messages live in the artifact's `db` (a realtime JSON document store), people come from `user`, live presence and typing from `room`, files from `assets`, Claude help from `sample`, desktop notifications and a tray badge from `desktop`. No external server, no API keys, and no data leaves the organization's Claude workspace.

**Main alternative:** a standalone web app (for example Next.js + PostgreSQL + Socket.IO, hosted on company infrastructure with Microsoft Entra ID single sign-on) plus a custom remote MCP server added to Claude as a connector, so Claude can read and post messages. It gives real private channels, push notifications to phones, unlimited history and proper audit logs, but it needs hosting, an IT security review of a new system, and ongoing maintenance, and it does not "run inside Claude". Choose it if the pilot proves the idea and the team outgrows the limits in section 3.

## 2. What "running inside Claude" can do today (checked 2026-11-28)

Checked against the claude-artifacts server's own capability descriptions (runtime contract 0.2.99) and the Claude Help Center.

| Need | How it works inside Claude | Source |
| --- | --- | --- |
| Shared, lasting data | `db` capability: realtime document store per artifact, `onSnapshot` live updates (realtime stream, about 30 s polling fallback), last-writer-wins, no transactions | describe_capabilities `db` |
| Several users | Anyone who can open the artifact. On Team/Enterprise, org members at Contributor level (`interact`) can write; Viewers/Commenters read only; outside guests read only | `db` types, `user` |
| Who is who | `user` capability: opaque per-artifact user id, names and email via scopes `profile`, `email`, people `search(q)` for mentions | describe_capabilities `user` |
| Presence and typing | `room` capability: live presence per open page and short events; nothing persists, messages can drop; event topics are Editor-only unless opened to Contributors | describe_capabilities `room` |
| Files | `assets` capability: upload image, SVG, video, PDF, CSV, Markdown, JSON, text up to 20 MiB; Contributors can upload when declared `{assets:{upload:"interact"}}` | describe_capabilities `assets` |
| Ask Claude | `sample` capability: the viewer's page calls Claude with instructions and data; first call asks consent; uses the viewer's own Claude usage | describe_capabilities `sample` |
| Use connectors | `mcp` capability: the page calls the viewer's own claude.ai connectors with their credentials, after consent | describe_capabilities `mcp` |
| Desktop app | `desktop` capability: install from the Claude desktop app as its own window with notifications, menu bar/tray item, shortcuts | describe_capabilities `desktop` |
| Claude writing into the app from elsewhere | Claude's Artifact tool (and the claude-artifacts server's `db_write`) can write an artifact's db by its slug | `db` notes; to verify in M0 |
| Sharing chats | Team/Enterprise: chat share stays inside the org, invited people or "Anyone at org", view-only snapshot, sender can "Update shared chat"; no public links | [Share a chat with specific people](https://support.claude.com/en/articles/16762496-share-a-chat-with-specific-people) |
| Sharing artifacts | Private by default; "Only people invited", "Anyone at org", or "Anyone with the link" (only if an Owner allows external sharing); levels Can view, Commenter, Can edit; groups on Enterprise | [Share artifacts](https://support.claude.com/en/articles/9547008-share-artifacts) |

**What is not possible inside Claude:**

- **No live fetch or embed of other pages.** The page's content security policy blocks fetch/XHR/WebSocket to other hosts and refuses iframes of other sites, so the app cannot load a shared chat or artifact to build a preview. Previews are built from what the sharer supplies (section 6.9).
- **No voice or video calls.** WebRTC, camera, microphone and screen capture are refused in the artifact frame. `dictation` (speech to text) and `tts` (read aloud) are available instead.
- **No per-channel or per-DM access rules.** `db` rules are fixed at publish and keyed on the viewer's sharing level, not on channel membership. Every member can technically read every stored document. DMs are therefore encrypted in the browser (section 8.3); "private channels" are a later feature on the same mechanism.
- **No push notifications when the app is closed.** The page runs only while someone has it open. The desktop app can notify while it is running; phones get nothing when closed; the page cannot send email.
- **No background bot.** Claude only answers when a member's open page calls `sample`, using that member's usage.
- **Office files cannot be uploaded** to `assets` (no .docx/.xlsx). Share a SharePoint/Drive link or a PDF instead.
- **No `alert`, `confirm`, `prompt`, print, page-started downloads (except via the `downloads` capability), clipboard reads, service workers.** Build dialogs into the UI.

## 3. Hard limits the design must respect

| Limit | Value | Design response |
| --- | --- | --- |
| Documents per artifact database | 25,000 | Bucket messages: one doc per author per channel per ISO week; retention and archive tool for admins |
| Document size | 256 KiB, 32 levels | Roll to an overflow bucket `~2` at about 200 KiB |
| Active subscriptions per view | 64 | One subscription per member covers all their recent buckets, so the team is capped near 50 members |
| Queries | No indexes, scan whole collection, one `orderBy`, up to 10 filters | Keep each member's bucket collection modest; filter by week |
| Total database size | Exists, value not stated in the contract (press reports 20 MB per artifact, unverified) | Measure in M0; show storage use in admin screen |
| Write rate | Per-viewer call budget; one write at a time per document | Debounce, queue writes per document |
| Outside guests | Read only; up to 50 outside people per artifact | Keep external sharing off |

**Biggest limit:** this only works as intended when the artifact is owned in the company's own Claude Team or Enterprise organization. On a personal Pro/Max account, colleagues are outside guests who can only read; to post they would have to be invited as Editors, which also lets them republish the app and change its rules.

## 4. Goal and users

**Goal:** give a small team (5 to 50 people at one organization) one place inside Claude to talk in channels and DMs, keep threads, share files and pass around Claude chats, artifacts and docs with readable previews, without new infrastructure or data leaving the organization's Claude workspace.

**Users and roles:**

- **Member** (Claude sharing level Contributor): reads and posts everywhere, reacts, uploads files, DMs.
- **Admin** (Editor): everything a member does, plus creates/archives channels, moderates, runs retention/export. Keep to 1 or 2 people, because Editors can also publish new versions of the app.
- **Owner** (the artifact's owner): same as Admin; owns the artifact. Ideally a company admin account, not a personal one.
- **Reader** (Viewer/Commenter or outside guest): read-only view, if ever needed. Not part of the MVP audience.

## 5. Scope

### 5.1 MVP

1. Workspace: one workspace per artifact, name and icon, default channels `#general` and `#random`.
2. Channels: public channels; create, rename, set topic, archive (admins).
3. Direct messages: 1:1 and group DMs up to 8 people, encrypted in the browser.
4. Messages: Markdown text, edit, delete, @mentions, `@channel`.
5. Threads: reply to any message in a side panel; reply count and last reply time on the parent.
6. Reactions: emoji reactions with counts and who reacted.
7. Files: upload images, PDFs, CSV, text, video up to 20 MiB; image thumbnails inline; PDF and other files as cards.
8. Links: plain links with a basic card; rich cards for Claude chat, artifact and doc links (section 6.9).
9. Search: full-text over loaded history, filters `in:#channel`, `from:@person`, `has:file`, `has:claude-link`.
10. Presence and unread: online/away dots, typing indicator, unread counts and mention badges per channel, "new messages" divider.
11. Notifications: in-app toasts and title badge; desktop notifications and tray badge when installed as a desktop app.
12. Admin: member list (from who has opened the app), storage use, export of a date range, deletion of history older than N days, moderation (delete any message), moderation log.

### 5.2 Later

- Claude as a channel member: `@claude` in a thread answers using the thread as context (via `sample`, on the asker's usage), with "Summarize channel since my last visit" and "Draft a reply".
- Share to Messenger from any Claude chat: Claude posts a chat/artifact link card into a channel through the artifact's db (depends on the M0 spike).
- Private channels using the same group-key encryption as DMs.
- Connector actions on a message (via `mcp`): "Create task", "Add to calendar", using the viewer's own connectors.
- Voice notes as text (`dictation`), read-aloud (`tts`).
- Pinned messages, bookmarks, channel sections, custom emoji (as assets), polls.
- Daily digest written by a scheduled Claude routine that reads the db.
- Voice/video calls: not feasible inside an artifact (WebRTC and microphone are refused). Out of scope; link to the company's Teams/Zoom meeting instead.

## 6. Feature specs and acceptance criteria

Each criterion must pass with two real accounts in two browsers unless marked "unit".

### 6.1 Identity and membership
- On load, resolve `user`; show a "You need Contributor access to post" read-only banner when `can("data.write")` is false or a write rejects `invalid_argument`.
- First open writes `members/<uid>/p/profile` with `joinedAt`, `lastSeenAt`, notification prefs. Names and avatars are never stored; resolve with `user.profiles(ids)` at render.
- AC: a new member appears in the member list for others within 30 s; renaming yourself in Claude shows the new name without any data migration.

### 6.2 Channels
- Admin creates a channel with name (lowercase, digits, hyphens, max 40 chars), topic, description. Channel id is a random id; name is a field.
- Archived channels are read-only and move to an "Archived" section.
- AC: a member cannot create or rename a channel (button hidden; direct write rejected by rules). Archiving hides the composer for everyone live.

### 6.3 Messages
- Composer: Markdown (bold, italic, code, code block, lists, links, quotes), Enter to send, Shift+Enter newline, paste or drop files, `@` opens people search, `:` opens emoji search.
- Edit keeps previous text in `hist` (last 5) and shows "(edited)". Delete sets `del: true` and blanks text; shows "message deleted".
- Rendering: Markdown via marked, sanitized with DOMPurify, links only `https://`, opened with plain `<a href target>` (they open outside the frame). All member data rendered as text, never as raw HTML.
- AC: a message appears for another member within 3 s on the realtime stream and within 35 s on polling fallback. Two members posting in the same channel at the same second both survive (no lost writes). A 4,000-character message works; longer is blocked with a counter.

### 6.4 Threads
- "Reply in thread" opens the right panel; replies carry `thr` = parent key. Parent shows reply count, participant avatars, last reply time. "Also send to channel" checkbox.
- AC: replying to a 3-week-old message works and notifies the parent's author and earlier repliers.

### 6.5 Reactions
- Picker with recent and common emoji; clicking an existing reaction toggles yours. Stored in the reactor's own bucket (`rx`), merged at render.
- AC: two members reacting to the same message at once both count; tooltip lists who reacted.

### 6.6 Mentions and `@channel`
- `@person` stores the uid in `ment`. `@channel` stores `"*"` and is allowed for everyone in MVP (admin-only setting later).
- AC: mentions show a badge on the channel and in the "Mentions" view; mention of a non-member of a DM is refused.

### 6.7 DMs
- Start a DM from a person's profile or the "+" in the DM section. Group DMs up to 8.
- Content is encrypted in the browser (section 8.3); metadata (who, when, which DM) is visible to anyone who can read the db.
- AC: reading the raw bucket with `db_get` shows only ciphertext for DM messages; both participants read it on two devices each.

### 6.8 Files
- Upload via `assets.upload`; store the returned `id` in the message `files` array; serve as `/_blob/<id>`. Show image thumbnails and a lightbox; PDF opens via link. Refuse unsupported types with a clear message ("Office files can't be uploaded here; share a link or a PDF").
- AC: a 19 MiB PDF uploads and opens for another member; a 21 MiB file is refused before upload; a .docx is refused with the message above.

### 6.9 Claude chat, artifact and doc links
- Detect links on `claude.ai` and classify by path: chat share, artifact, Claude Doc, other. Keep the patterns in one config list, confirmed in M0 by sharing a real chat, artifact and doc from the org account.
- The app cannot fetch these pages. When a member pastes such a link, the composer opens a small "Share card" form: kind (pre-filled), title (pre-filled from the URL's title part when it has one), one-line description, and an optional "Summarize" button that takes pasted text from the chat and asks `sample` for a 2-sentence summary.
- The card shows kind icon, title, description, sharer, date and an "Open in Claude" link, plus a note: "Shared chats are snapshots; you need access in Claude to open it."
- AC: a pasted chat share link becomes a card with title and description; another member clicks it and Claude opens the chat (if they have access). No network request leaves the frame (check the console).

### 6.10 Search
- Index loaded buckets with MiniSearch in a Web Worker; "Search all history" loads older weeks on demand with `get()` per member collection. DM text is decrypted locally before indexing and never written back.
- AC: finding a word from a message 6 months old across 20 members takes under 10 s on a normal laptop; filters combine.

### 6.11 Presence, typing, unread
- `room.presence({status, ch, typingIn, ts})` on focus, channel change, and every 2 s while typing (debounced); away after 5 min idle. Render `onPeers` dots. Presence is only a hint, never trusted for anything.
- Unread: `data/users/<uid>/s/state` holds `lastRead[channelOrDmId] = ts`, written at most every 5 s.
- AC: the typing indicator shows within 2 s and clears within 5 s of stopping; unread counts match after switching devices.

### 6.12 Notifications
- In the web/app view: toast for mentions and DMs, title prefix `(n)`.
- Installed desktop app: `desktop` notifications for mentions, DMs, and channels set to "All", tray/menu-bar unread count; per-channel setting All / Mentions / Mute; quiet hours.
- AC: with the desktop app minimized, a mention produces a system notification within 35 s; muted channels never notify.

### 6.13 Admin
- Storage panel: document count vs 25,000, approximate size, oldest week kept.
- Export: pick channels and a date range, produce a JSON + Markdown file through the `downloads` capability.
- Retention: delete buckets older than N days (admin writes are allowed on `msg` by rule), with a typed confirmation built into the UI.
- Moderation: admin can delete any message; each action appends to `audit/<yyyy-mm>` (admin-only write).
- AC: export of one month opens as valid JSON; after retention runs, document count drops and nothing newer than N days is touched.

## 7. Data model (artifact `db`)

Path rules: even segment count = document, odd = collection. `{self}` subtrees are writable only by their owner viewer.

```
ws/main                                  workspace: {name, iconAssetId, createdAt, settings:{retentionDays, atChannel}}
channels/<cid>                           {name, topic, desc, createdBy, createdAt, archived, kind:"public"|"private"}
members/<uid>/p/profile                  {joinedAt, lastSeenAt, notify:{default, perCh:{<cid>:"all"|"mentions"|"mute"}}, quiet:{from,to}}
keys/<uid>/k/pub                         {alg:"ECDH-P256", jwk, createdAt}            (public key for DMs)
dms/<dmid>                               {members:[uid...], createdBy, createdAt}      (dmid = hash of sorted uids)
msg/<uid>/b/<chOrDm>~<isoWeek>[~n]       message bucket, see below
inbox/<id>                               {ch, kind, url, title, desc, via:"claude", at}  (later: posts written by Claude from elsewhere)
audit/<yyyy-mm>                          {events:{<id>:{at, by, action, target}}}
data/users/<uid>/s/state                 {lastRead:{<id>:ts}, drafts:{<id>:text}}      (private to that person)
data/users/<uid>/s/keys                  {privJwk}                                       (private key, private to that person)
```

Message bucket body:

```json
{
  "ch": "c_8f2k", "wk": "2026-W48", "v": 1,
  "msgs": {
    "01JD9X...": {
      "t": 1764345600000,
      "text": "Pump 3 alarm cleared, see thread",
      "thr": "u_abc/c_8f2k~2026-W47/01JD1...",
      "ment": ["u_def"],
      "files": ["asset_123"],
      "links": [{"url": "https://claude.ai/share/...", "kind": "chat", "title": "Alarm review", "desc": "Claude's read of last night's alarms"}],
      "enc": null,
      "ed": null, "hist": [], "del": false
    }
  },
  "rx": { "u_def/c_8f2k~2026-W48/01JD8...": ["👍"] }
}
```

- Message key = `<authorUid>/<bucketId>/<msgId>`; `msgId` is a time-sortable random id made in the browser.
- Each person writes only their own buckets, so concurrent posts never overwrite each other. Use `set` of the whole bucket from a local copy, one write at a time per bucket.
- DM messages put `{iv, ct, keys:{<uid>: wrappedKey}}` in `enc` and leave `text` empty.

Access rules (declared with `declare_capabilities`):

```json
{
  "db": { "rules": [
    {"path": "",                  "read": "interact", "write": "admin"},
    {"path": "msg",               "read": "interact", "write": "admin"},
    {"path": "msg/{self}",        "read": "interact", "write": "interact"},
    {"path": "members",           "read": "interact", "write": "admin"},
    {"path": "members/{self}",    "read": "interact", "write": "interact"},
    {"path": "keys",              "read": "interact", "write": "admin"},
    {"path": "keys/{self}",       "read": "interact", "write": "interact"},
    {"path": "data/users/{self}", "read": "interact", "write": "interact"}
  ]},
  "user":   {"scopes": ["profile", "email"]},
  "room":   {"topics": {"ping": "interact"}},
  "assets": {"upload": "interact"},
  "sample": {},
  "downloads": true,
  "desktop": {}
}
```

Confirm every key's exact shape against `describe_capabilities <name> types:true` before declaring; the shapes above follow the contract text but the types are authoritative.

## 8. Permissions, security and privacy

### 8.1 Organization setup (needs IT/admin approval before any real use)
- The artifact is owned by an account in the company's Claude Team or Enterprise organization.
- Sharing: general access "Anyone at [company name]" as **Contributor**, or invited people/groups as Contributor. Admins as **Can edit**. External sharing stays off; no "Anyone with the link".
- Data stays in the organization's Claude workspace under its existing Anthropic commercial terms; nothing is sent to other hosts (the CSP blocks it anyway).
- Enterprise audit logs record sharing changes; the app adds its own moderation log.

### 8.2 App-level rules
- Render all stored values as text; Markdown goes through DOMPurify; links only `https://`; asset URLs only `/_blob/<id>`.
- Store only user ids, never names or emails.
- No secrets, passwords, API keys or network addresses in messages: show a one-line banner in `#general` and the composer placeholder. Messenger is for collaboration and collective work, and a chat is not the place for credentials.
- Rate-limit own writes (queue, debounce) and back off on `resource_exhausted`.

### 8.3 DM encryption
- Each person gets an ECDH P-256 key pair from WebCrypto on first use. Public key goes to `keys/<uid>/k/pub`; private key (JWK) to `data/users/<uid>/s/keys`, which the platform keeps private to that person.
- Each DM message: random AES-GCM 256 key, encrypt text and link cards, wrap the key for every participant with ECDH + HKDF + AES-KW.
- Honest limits to show in the UI's "About DMs": metadata is visible; the platform rule, not a passphrase, protects the private key; an Editor could publish a new app version that reads keys. Later option: wrap the private key with a passphrase (PBKDF2, 600,000 iterations).

### 8.4 Threat notes
- Editors can republish code and rules: keep the Editor list to 1 or 2 trusted admins.
- `self` rules are access rules, not encryption.
- Presence and room messages are untrusted input.

## 9. Tech stack

- **Language/build:** TypeScript (strict), Vite building a static multi-file site into `dist/` with `base: "./"`; published with the claude-artifacts `publish_files` tool, `index.html` plus hashed JS/CSS.
- **UI:** Preact with `@preact/signals` for state; plain CSS with custom properties; `light-dark()` for themes; follows `data-theme`.
- **Libraries (pin exact versions from the lockfile at install, each release at least two weeks old):** `preact`, `@preact/signals`, `marked` (Markdown), `dompurify` (sanitizing), `minisearch` (search, in a Web Worker), `date-fns` (dates), `emojibase-data` (emoji list, bundled subset).
- **Crypto:** browser WebCrypto only, no library.
- **Tests:** `vitest` for units against an in-memory fake of `db`, `room`, `user`, `assets`; a local dev shim of `window.claude.use` (in-memory db + BroadcastChannel room) so two tabs on `localhost` behave like two members.
- **No server, no external network calls, no analytics.**

## 10. Internal API surface

Every platform capability sits behind one adapter, so the UI never calls `claude.use` directly and the local shim can stand in.

```ts
interface Platform {
  identity: { me(): Promise<string|null>; profiles(ids: string[]): Promise<Record<string,{name:string,avatar?:string}>>; search(q: string): Promise<{id:string,name:string}[]>; canWrite(): Promise<boolean|null>; isAdmin(): Promise<boolean> };
  store:    { watchMemberBuckets(uid: string, sinceWeek: string, cb): Unsub; loadMemberBuckets(uid: string, fromWeek: string, toWeek: string): Promise<Bucket[]>; writeBucket(b: Bucket): Promise<void>; watchChannels(cb): Unsub; watchMembers(cb): Unsub; getState(): Promise<State>; setState(s: State): Promise<void> };
  presence: { set(p: Presence): void; onPeers(cb): Unsub; ping(target: string): void };
  files:    { upload(f: File): Promise<{id:string,url:string,size:number,type:string}> };
  ai:       { summarize(text: string): Promise<string>|null; answerInThread(ctx: Msg[], q: string): Promise<string>|null };
  desktop:  { notify(title: string, body: string): void; setBadge(n: number): void; installState(): Promise<string>; install(): Promise<void> } | null;
}
```

Domain modules: `messages.ts` (post, edit, delete, react, thread), `buckets.ts` (week ids, overflow, merge), `unread.ts`, `search.worker.ts`, `dmcrypto.ts`, `links.ts` (Claude link detection and cards), `admin.ts` (export, retention, audit).

External surface for Claude (later): documented `inbox/<id>` JSON shape so Claude in a chat or Claude Code can post a card with `db_write`; the app shows such posts as "via Claude" and admins can remove them.

## 11. UI screens

1. **Loading and access gate:** spinner up to 10 s, then "Can't reach the workspace yet"; read-only banner for viewers.
2. **First run (owner):** name the workspace, pick an icon, create default channels, show the sharing checklist from 8.1.
3. **Main shell:** left sidebar (workspace name, search box, Mentions, Channels with unread/mention badges, DMs with presence dots, Archived); center (channel header with topic and member count, message list with day dividers and "new" divider, composer); right panel (thread, profile, search results). Below 600 px the sidebar and panels become full-screen views with a back button.
4. **Share card dialog:** for Claude links (6.9).
5. **Search:** query, filters, grouped results, jump to message.
6. **Profile popover:** name, presence, "Message", local time.
7. **Channel settings (admin):** name, topic, archive.
8. **Notification settings:** per channel, quiet hours, desktop install button when `install.state()` is "available".
9. **Admin:** storage meter, export, retention, moderation log.
10. **About DMs:** what encryption covers and what it doesn't.

Routing uses plain hashes only: `#c-<cid>`, `#dm-<dmid>`, `#mentions`, `#search`, `#admin`.

## 12. Milestones

Each milestone ends with a private publish, a two-account test, and a short note in `CHANGELOG.md`.

1. **M0 spikes (gate for everything else).** Confirm: the rules in section 7 publish and behave (member writes own `msg/<uid>/...`, cannot write another's, admin can); `{self}` coverage of the documents used; `room` presence works for Contributors; `assets` upload as Contributor; WebCrypto ECDH/AES-GCM works in the frame; `desktop` notifications from an installed app; database size cap (write test buckets until `quota_exceeded`, then delete them); Claude chat, artifact and doc link patterns; whether Claude in a claude.ai chat can `write_db` to this artifact and as whom. Write results to `SPIKES.md`; adjust this spec where a spike fails.
2. **M1 core chat.** Platform adapter, local shim, identity, channels, posting and live messages, Markdown rendering, day dividers, light/dark, phone layout.
3. **M2 conversation features.** Threads, reactions, mentions, edit/delete, unread and "new" divider, presence and typing.
4. **M3 sharing.** Files and thumbnails, link cards, Claude chat/artifact/doc share cards with `sample` summary.
5. **M4 DMs, search, notifications.** Encrypted DMs, MiniSearch worker, notification settings, desktop install, tray badge.
6. **M5 admin and hardening.** Storage meter, export, retention, moderation log, error states for every capability being `null`, load test with 20 fake members and 20,000 messages.
7. **Later.** Claude in channels, share-from-chat into Messenger, private channels, connector actions, digest routine.

## 13. Open questions for Mikhail

1. Does the company have a Claude Team or Enterprise organization, and who administers it? Without it, this stays a prototype (section 3).
2. Has the company's IT approved Claude for internal chat, and does it already use Microsoft Teams? If Teams is the standard, this may be a duplicate tool; a lighter idea is a "Claude share board" for passing chats and artifacts only.
3. How many people in the first team (the design caps near 50)?
4. Any retention rule for internal messages (for example 90 days, 1 year, never delete)?
5. Are private channels needed in the first version, or are DMs enough?
6. Who are the 1 or 2 admins (Editors)?
7. Should `@claude` in threads be in the first version, knowing it uses the asker's own Claude usage?
8. Name: "Claude" is Anthropic's product name. Fine as an internal working name; pick your own if this is ever shared outside the company.

## 14. First prompt for Claude Code

Paste this into Claude Code with `SPEC.md` in the working folder:

```
You are building "Claude Messenger", a small-team chat app that runs entirely inside Claude as one multi-file artifact. Read SPEC.md in full first; it is the source of truth.

Rules:
- Use only the claude-artifacts tools to publish (guide, describe_capabilities, publish_files, declare_capabilities, db_get/db_list/db_query/db_write). If you don't have them in this session, stop and tell me.
- Before writing code that uses a capability, call describe_capabilities with that capability and types:true (db, user, room, assets, sample, downloads, desktop) and follow the types over SPEC.md where they differ; note any difference in SPIKES.md.
- Call guide with topic "pages" before the first publish. Keep every artifact private (do not change sharing). New page: publish, then declare capabilities.
- No external network calls, no servers, no analytics. Render all stored data as text or sanitized Markdown.
- Do not put any company data, names or credentials in test data; use made-up names.

Start with milestone M0 only:
1. Scaffold the Vite + TypeScript + Preact project from SPEC.md section 9, with the Platform adapter (section 10) and a local shim so two localhost tabs act as two members.
2. Build a minimal spike page that exercises every M0 check in SPEC.md section 12, publish it privately, declare the capabilities from section 7, and run what you can with db_write/db_get yourself.
3. Write SPIKES.md: each check, pass/fail, evidence, and the spec change it implies.
4. List the checks that need a second human account (for example Contributor writes, presence between two people, DM decrypt on another device) as a short test script I can run with a colleague.
Then stop and show me SPIKES.md and the artifact link before starting M1.
```

## Sources

- claude-artifacts server, `describe_capabilities` for db (with types), user, room, assets, sample, mcp, desktop, artifact, comments; `guide` topic pages (runtime contract 0.2.99), read 2026-11-28.
- [Share a chat with specific people](https://support.claude.com/en/articles/16762496-share-a-chat-with-specific-people), Claude Help Center.
- [Share artifacts](https://support.claude.com/en/articles/9547008-share-artifacts), Claude Help Center.
