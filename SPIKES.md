# M0 spikes: results

Artifact: a private test copy (private, version 2, runtime contract 0.2.99)
Date: 2026-11-28

## How each check was run

- **Server**: Claude Code wrote and read the published artifact's real database with the ArtifactData tool. With `as_level` it acts at a lower sharing level (view, interact, admin), and the server enforces the published rules. This tests the real rules, but not the page running in the frame.
- **Shim**: two localhost tabs (`?as=alice` as owner, `?as=bob&level=interact`) ran the spike page against the local shim. This tests the app code and the shim, not the platform.
- **Frame**: Mikhail opened the artifact in a signed-in browser as owner on 2026-11-28 and ran Part A of [TEST-SCRIPT.md](TEST-SCRIPT.md). The page saved its results to `spike/<uid>`, and Claude read them back from there.

## Results

| # | M0 check (SPEC 12) | Result | How | Evidence |
|---|---|---|---|---|
| 1 | Rules in section 7 publish | **Pass** | Server | The publish stored all 12 rules and the 7 capabilities, unchanged. |
| 2a | A member writes their own `msg/<uid>/b/...` | **Pass** | Server, shim | At `interact`, `set msg/<me>/b/c_spike~2026-W48` was committed. Reading it back with `where wk >= 2026-W40 and wk <= 2026-W53` returned it. |
| 2b | A member cannot write someone else's bucket | **Pass** | Server, shim | At `interact`, `set msg/u_spike_nobody/b/...` failed with `invalid_argument`. |
| 2c | An admin can write any bucket (moderation) | **Pass** | Server, shim | At `admin`, the same write was committed (then deleted). `channels/c_spike` was also committed at admin. |
| 3 | `{self}` coverage of every document the app uses | **Pass, with path changes** | Server, shim | At interact, these were allowed: `members/<me>`, `keys/<me>/k/spike`, `dms/<me>/d/dm_spike` and `data/users/me/state`. These were refused: `channels/*`, `members/<other>/p/profile` and `msg/<other>/...`. See spec changes 1 to 3. |
| 3b | Viewers | **Observed** | Server | At `view`, reading a bucket returns nothing, because every rule reads at `interact`. Viewers see an empty app. See spec change 6. |
| 4 | `room` presence for Contributors | **Pass** with an outside guest at interact (see Part B attempt) | Frame, shim | In the frame, the room connected and listed 1 peer (me). A `ping` emit echoed after 48 ms. Contributor-to-owner presence needs Part B. |
| 5 | `assets` upload as Contributor | Owner frame **pass**; Contributor **pending** | Frame, shim | In the frame, a PNG (164 B) and a text file (36 B) were uploaded and fetched back intact. A generated 19 MiB PDF uploaded in 8.1 s. The .docx and 21 MiB guards behaved as specified. Contributor uploads need Part B. |
| 6 | WebCrypto ECDH/AES-GCM in the frame | **Pass** in the frame; cross-account **pending** | Frame, shim | In the frame, the 2-recipient round trip worked and a tampered ciphertext was rejected. A key pair was created and stored, and a sealed test DM opened. Decrypting on another person's device needs Part B. |
| 7 | `desktop` notifications from the installed app | **Pass (Windows)** | Frame | In the installed app's own window: `install.state()` = `installed`; notification permission went from `prompt` to allowed (Windows asked twice: Claude's prompt, then the OS); `notification.show` displayed a Windows notification; `tray.set` returned `true`; `app.dock.setBadge` returned `false`. Outside that window, only `install` is offered. |
| 8 | Database size cap | **Pass: at least 93.8 MiB** | Server, frame | The size probe wrote 400 documents of 240 KiB (93.8 MiB) and was never refused, so it hit its own limit. It then deleted all the probe documents, and none are left. The document cap is 25,000 and the per-document limit is 262,144 bytes. The "20 MB per artifact" press figure is wrong, or does not apply to `db`. |
| 9 | Claude chat, artifact and doc link patterns | **Pass** | Frame | Real links from your account: shared chat `https://claude.ai/share/<uuid>`, artifact `https://claude.ai/artifact/<id>`, Claude Doc `https://claude.ai/artifact/<id>` (the same shape). An artifact and a Doc cannot be told apart from the URL. |
| 10 | Can Claude write into the app from elsewhere, and as whom | **Pass from Claude Code; not shown from a claude.ai chat** | Server, frame | Claude Code wrote `inbox/i_claude_spike_1` as the person running the session (owner), and the installed app shows it live. After Part A, step 8, no `inbox/i_chat_test` exists, so a plain claude.ai chat did not write to the database. End to end from Claude Code: on Mikhail's request, Claude read one non-work email through the Gmail connector and posted it as `inbox/i_gmail_1` (title, two-line summary, https link, no address). It appeared live in the open app, as Mikhail confirmed with a screenshot. |
| 11 | Frame blocks outside network | **Pass** | Frame | `fetch https://example.com/` was blocked (TypeError) by the frame's content security policy. |
| 12 | `sample` and `downloads` | **Pass** | Frame | After consent, `sample` returned a two-sentence summary of made-up test text in 3.6 s. `downloads.save()` reported `saved`. |

Part A also confirmed these in the frame as owner: identity, own-bucket write (set resolved in 139 ms, confirmed by the live snapshot in 222 ms), foreign write as owner, and own-subtree coverage. The spike page saves each viewer's results to `spike/<uid>`, so Part B results can be read back the same way.

**Still open after Part A:** only Part B, which needs a Contributor in a Team or Enterprise organization.

**Part B attempt, 2026-11-28, with an outside guest.** The second person was a personal Gmail account invited by Mikhail, who also uses a personal account. Her header showed Runtime "Claude artifact" and Your level "interact". Capabilities: db, user, room, sample, downloads and desktop were on; assets was crossed out. Identity passed: id present, `can("data.write")` = null, `canEdit()` = false, `isOwner()` = false. Her own-bucket write `msg/<her id>/b/...` was refused with `invalid_argument`, the same code a foreign write gets. Nothing of hers reached the database: no `members/<id>`, no `spike/<id>`. So an outside guest at "interact" can read but cannot write anywhere, `{self}` paths included, and gets no `assets`. This was seen in the frame and is not documented. Writes by a real Contributor still need two accounts in one Team or Enterprise organization.

The live room worked both ways between the owner and that guest, as Mikhail reported:
- Each saw the other under People here now.
- Each saw the other's "typing…".
- Each heard the other's room pings. The arrival time read about -1.7 s, which is the clock difference between their computers.

A room ping heard by the owner's installed app showed a Windows notification, once two things were fixed:
- The app must ask for notification permission while its window is on screen, again after each new version.
- The notify condition is `document.hidden || !document.hasFocus()`, because a minimised desktop window does not set `document.hidden`.

So row 4 passes for room presence and typing with a guest. Desktop notifications triggered by another person pass.

## Spec changes these results imply

1. **`data/users/<uid>/s/state` and `.../s/keys` are collections, not documents.** They have 5 segments, and the path grammar makes an odd segment count a collection. Use `data/users/<uid>/state` and `data/users/<uid>/keys` (4 segments). SPEC 7 and 8.3 need updating. The local tests caught this.
2. **`dms/<dmid>` cannot be written by members.** No `{self}` rule covers it, so it falls under the root rule (write: admin). DM metadata moves to `dms/<creatorUid>/d/<dmid>`, with a new rule pair `dms` (read interact, write admin) and `dms/{self}` (read and write interact). This is now published.
3. **A member needs a `members/<uid>` document of their own**, not only `members/<uid>/p/profile`. Listing a collection returns only documents that exist. A parent that only has subcollections is not listed: listing `msg` came back empty while `msg/<me>/b/...` existed. Without `members/<uid>`, `watchMembers` would find no one, and nobody could discover whose buckets to subscribe to. The profile fields (`joinedAt`, `lastSeenAt`, notification settings) can live directly on `members/<uid>`.
4. **`user` scopes: `["profile"]` only.** The app stores ids and shows names, and never needs email (SPEC 8.2 says not to store emails). Dropping `email` means one fewer consent prompt.
5. **Platform interface (SPEC 10), small differences found against the capability types:**
   - `writeBucket(uid, id, bucket)` takes the bucket's path parts.
   - `getState(uid)` and `setState(uid, s)` take the viewer's id.
   - `files.url(id)` was added.
   - `desktop.notify(body)` is body only, because the notification call takes `{body}`.
   - `setBadge` uses `app.dock.setBadge(text)`, where an empty string clears it.
   - `install()` returns the resulting state.
   - `ai.answerInThread` moves to "Later".
6. **Viewers are locked out.** With `read: "interact"` everywhere, a Can view person sees an empty app. Section 11's "read-only banner for viewers" needs either `read: "view"` on `""`, `msg` and `members`, or the page telling viewers to ask for Contributor access. I recommend the second for M1, because it keeps read-only guests out by default.
7. **`can("data.write")` answers for the root rule**, which is write: admin. So it is `false` for every Contributor, even though they can write their own subtrees. The app should decide what the composer allows from the sharing level (`canEdit()` / `isOwner()`), not from `can("data.write")`.
8. **`assets: {upload: "interact"}` has a rule that comes with it:** an uploaded file must never be run or loaded as code, CSS or HTML. Uploaded Markdown or text is shown as text, or rendered through DOMPurify, and never put into the page as HTML. Add this to SPEC 8.2.
9. **The publish skeleton:** the published page is a fragment. The title, metas, font links and inlined CSS come first, and the platform supplies `<html>`, `<head>` and charset. `scripts/postbuild.mjs` turns Vite's `index.html` into that fragment, and the build publishes `index.html` plus one hashed JS file. SPEC 9's "publish_files" tool is the Artifact tool's `files` map in this session.
10. **Database size (SPEC 3): at least 93.8 MiB, and no cap was hit.** The binding limits are 25,000 documents and 256 KiB per document, as designed. The admin storage meter (M5) shows document count and estimated bytes, with no hard MiB ceiling.
11. **Room latency in the frame is about 50 ms and a db write is confirmed in about 220 ms.** Both fit typing indicators and live messages, so no design change is needed.
12. **Link cards (SPEC 6.9): an artifact and a Claude Doc share the URL shape `/artifact/<id>`.** The share card labels both "Artifact or doc" and lets the sharer pick "Artifact" or "Doc". Shared chats are `/share/<uuid>`.
13. **"Claude writes into the app from elsewhere" (SPEC 10, external surface) works from Claude Code only.** A plain claude.ai chat did not write. The documented `inbox/<id>` shape stays, and the instructions name Claude Code (or a chat with an artifact-database tool) as the way to post. Re-test from a chat if that tool becomes available there.
14. **Desktop (SPEC 6.12, 11.8): notifications work only in the installed app's own window.** In a browser or the Claude app's panel, `desktop` offers only `install`. On Windows there is no Dock, so `setBadge` returns `false`: show the unread count through the tray item's title and tooltip instead (`tray.set` works). Ask for notifications from a click (the first call shows two prompts on Windows). Give the app its own icon with `app.dock.setIcon` on load (M4). A new published version asks for permission again, and a hidden window cannot ask: `notification.show` then fails with `ENOTSUP` ("can't be asked … while the app's window is hidden"). So the app checks `permissions.state("notifications")` when it starts. If the answer is not "granted", it shows a visible "Turn on notifications" prompt, and it never relies on the first notification to ask.

## Not affected

- Bucketing per author, channel and ISO week; overflow at 200 KiB; ULID message ids; one queued write at a time per document. All of these work in the unit tests and the shim.
- The 64-subscription cap. The shim enforces it, and the design (one subscription per member) stays inside it for about 50 members.

## Risk worth deciding before M1

The artifact is owned by the account this session runs as. On a personal Pro/Max account, a colleague is an outside guest, and guests can only read (SPEC 3). Part B then cannot test Contributor writes with a real second person. The rules themselves are already proven at the `interact` level above. Part B needs the artifact owned in a Team or Enterprise organization, or a second account inside the same organization.

## M1 decisions (2026-11-28)

- Relay storage. Guests can read and use the room but cannot write, so all writes go through a store page (owner or Editor) that listens on room topic `req`, checks the request against the author the platform reports, writes it, and acks on `ack`. Messages from guests are saved only while the owner's (or an Editor's) page is open; until then they wait in the sender's outbox.
- The owner can read every stored conversation. DM encryption from the spec is deferred.
- Calls blocked: publishing with `camera` and `microphone` was refused as unknown capabilities on contract 0.2.99, and the frame does not support WebRTC. Dictation is offered instead.
- View-level participants (Commenter, Viewer): the root read rule is now `view`, so they read every conversation. They can set presence but cannot send room messages, so a page whose probe send is refused carries its oldest pending request in its presence (`out`), and the store page takes it from there. Long messages from them are split into 1000-character parts to stay within the presence size limit.
- App levels (Admin, Member, Read-only) live in `people/<uid>.role` and are enforced by the store page; the artifact owner is always Admin (`people/<uid>.owner`). They are separate from Claude's Share levels, which only decide who can open the page.
- Files go in the database, not assets: assets refuse many file types, serve a Contributor's upload only inside the organization, and give outside guests nothing. A record `f/<id>` holds name, type, size and author; the bytes are base64 in `fc/<id>.<k>`, 180,000 raw bytes per document. The store page checks that the author named in `f/<id>` posted it in that conversation before attaching it to a message.
- Files from people without a store page travel in pieces to the leading store page, which reports the pieces it holds in its presence (`rx`). At "Can interact" pieces are room messages on `post` (2,400 bytes each, up to 12 in flight, about 12 a second); at Commenter or Viewer one piece at a time rides in presence `up` (1,500 bytes). The limit for this path is 5 MiB. Real-frame speed is not yet measured.
