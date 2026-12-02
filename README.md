# RoomTalk

**A messenger for Claude.**

Your own team chat inside Claude: group chats, encrypted direct messages, threads, files, search, @Claude in any conversation, and voice and video calls for up to 6 people. It runs as one Claude artifact in your own account. There is no RoomTalk server. Free and open source (MIT).

RoomTalk is an independent project. It is not made, endorsed or supported by Anthropic. "Claude" is a trademark of Anthropic and is used here only to say what RoomTalk runs on.

## Demo video

[Watch the 1-minute demo](docs/demo/roomtalk-demo.mp4) (MP4, 65 seconds). It shows an encrypted group chat, Claude posting an artifact into a chat and opening it in Claude, Claude reading a chat to update that artifact, @Claude, Catch me up, the Use connectors button, Settings and starting a call. These scenes are real screenshots of RoomTalk v55 inside Claude, from a demo copy with one test account. The last three scenes, with several people chatting and in a video call, are a local run of the same code with invented test users and test camera feeds, and are marked "Simulation" on screen.

[Watch the installation video](docs/demo/roomtalk-install.mp4) (MP4, 44 seconds): adding the marketplace, installing the plugin, setting up your own copy, inviting your team and installing RoomTalk as a desktop app. The terminal steps are real output from a clean Claude Code setup; asking Claude to set it up and pressing "Install as a desktop app" are shown as title cards.

## Get your own RoomTalk

- **Claude plugin:** the ready-to-install plugin is in [`plugin/roomtalk/`](plugin/roomtalk/). Its [README](plugin/roomtalk/README.md) covers install, what it sends where, and limits.
- **Claude Code:** send each line as its own message:

  ```
  /plugin marketplace add mvkozyrev-star/claude-messenger
  ```

  ```
  /plugin install roomtalk@roomtalk
  ```

  ```
  set up RoomTalk
  ```

  Claude publishes a private copy in your Claude account and gives you the link. Open it, press **Invite**, and share it with your team as **Can interact**.

Each copy is separate and private until you share it.

## What's new in version 57

- **Talk to Claude by voice.** Press **🎙 Talk to Claude** in a chat that has Claude (or in your own Claude chat), speak, and Claude answers aloud. Each turn is kept in the chat as ordinary messages. This runs inside RoomTalk, so it works in the Claude desktop app, where calls open in your browser and can't reach Claude by themselves.
- **Claude joins every call page** when the chat has Claude, also for people who joined from the desktop app.
- **Ask Claude through a teammate.** If your call page was opened from the desktop app, you can still ask Claude once someone in the call joined from RoomTalk in Chrome or Edge: your question goes through their RoomTalk and uses their Claude usage. They see a notice and can turn it off.
- **Ask by voice** in a call: press 🎙 in the Ask Claude box and say your question.

## What's new in version 56

- **Claude speaks only when asked.** Add Claude to a chat and it stays quiet. Press **✨ Ask Claude** beside Send (or type @Claude), and Claude answers with one message, like anyone else in the chat. Each answer uses the asker's Claude usage.
- **Delivered and read marks** on your own messages: 🕓 sending, ✓ sent, ✓✓ delivered, blue ✓✓ read. In a group, hover the mark to see who has read it.
- **Live transcript in calls.** **📝 Transcript** on the call page writes down what everyone says (each browser writes down its own person's voice; Chrome or Edge), with captions and a notice for everyone.
- **Claude in calls.** Claude has its own tile and says nothing until someone presses **✨ Ask Claude**. Adding Claude to a call turns on the transcript, and Claude gets the whole transcript of the call when asked; everyone sees the answer and it can be read aloud.
- **Recording.** **⏺ Record** records the call as video or sound only, saved on your computer or shared in the chat (stored in Claude), with its transcript and, if you like, a summary from Claude. Everyone in the call sees that it is recording. Claude can't listen to a recording itself: it works from the transcript.

## What's new in versions 49 to 55

Versions 49 and 50 change how RoomTalk stores and secures data. It uses only free features of Claude artifacts: no paid servers.

- **Messages never get lost when no writer is online.** Only an Owner or Editor page can write to the artifact's database. Everyone else's messages are now signed with the sender's device key and carried by any member's open RoomTalk (kept up to 7 days). When an Owner or Editor opens RoomTalk, the carried messages are checked against the sender's key and saved. The bar at the top says how many messages are waiting.
- **Files go to artifact assets** (up to 20 MiB each) instead of the database, which only keeps the file's id. Claude may not serve assets to people outside your organization, so by default chats with outside guests still keep files in the database. An admin can change this under Admin, File storage.
- **Group chats are encrypted.** Each group has a key, sent to every member's device with the same encryption as direct messages. When someone leaves or is removed, the next message makes a new key that they don't get. Someone added later gets the current key, so they can read messages from when that key was made, but not older ones.
- **Calls in the installed app.** In the RoomTalk desktop app, if its window allows the camera and microphone, a call opens right in the window. In a browser, or when the window doesn't allow it, the call page opens as before. Both kinds of call work together. The Calls setting in the Notifications dialog turns this off.
- **Desktop notifications** for new messages: the desktop app's own notifications, or the browser's when RoomTalk runs in a browser tab.
- **Keeping a room saving (version 50).** Claude lets only the owner and Editors write to an artifact's database. The database's `{self}` rules let a person write their own records only at the Contributor level ("Can interact") inside the owner's organization; people on personal accounts or from another organization get read-only access, and Claude never lets read-only access write. So the one free way to keep a room saving while you're away is to share RoomTalk as **Can edit** with one or two people you trust. An Editor can also change or delete the app and publish a new version of it. The Invite dialog says so.
- **Call page as an installed app (version 50).** The call page has a web app manifest and a service worker. This is optional: calls work in a browser tab with nothing to set up. To use it, press **Open calls in their own window** on the call page (Chrome or Edge), then turn on **Open supported links** in the app's settings (`chrome://apps`, right-click RoomTalk call, App settings). Call links then open in their own window with no tabs or address bar. Chrome may still open a tab for links from inside claude.ai or from the Claude desktop app; then Chrome's Use app button in the address bar moves the call into the app window without reloading it, and the call page shows a line saying so. Such a window has no link back to RoomTalk, so the call setup goes through the public relays, which are now on (see below).
- **TURN relays with automatic switching (version 50).** The call page takes up to 8 TURN relays, from `call-config` and from its own server (see Call limits). It tests each one when it opens and uses the fastest. Every 4 seconds it checks each connection; if the round trip stays above 0.4 s or packet loss above 8%, it moves that connection to a relay only, then to the next relay, and after the last one back to STUN only. A connection that fails starts again on the next route.
- **Bigger calls (version 50).** Calls take up to 12 people. Video quality drops as the call grows (1.2 Mbit/s at 2 people, 600 kbit/s up to 4, 300 kbit/s at lower resolution up to 6), and less again when the connection reports little bandwidth. With more than 6 people, everyone's camera pauses and sound goes on; cameras come back at 6 or fewer. A note at the top of the call says what happened and why.

### Call limits

Calls go directly between people's devices (WebRTC). They use public STUN servers only, so:

- On strict networks (some offices, hotels, mobile carriers) people may not connect without a TURN relay. The call page gets relays from its own small server, `call/api/turn.js` on Vercel (project `parasite-call`). The Metered and Xirsys account keys are kept only in that project's **Settings, Environment Variables**, which only you can see. The server uses them to get relay passwords and gives the call page only those (Xirsys passwords expire within hours; on Metered's free plan the one relay password does not expire, but it is for relaying only and you can delete it on Metered at any time). The account keys are never in RoomTalk, in the artifact, in a call link or in the page. Anyone who can open the call page can get the relay passwords, so use free plans with no card on file; the worst case is that the free monthly amount runs out.

  To set them, open https://vercel.com, project **parasite-call**, **Settings**, **Environment Variables**, and add these (each for Production):

  | Name | Where to find the value |
  | --- | --- |
  | `METERED_DOMAIN` | Metered dashboard, **Developers**: the Metered domain, for example `myapp.metered.live` |
  | `METERED_API_KEY` | Free plan: Metered dashboard, **TURN Server**, **Credentials**, make one credential (no expiry), then copy its **API key** |
  | `METERED_SECRET_KEY` | Paid plans only, instead of `METERED_API_KEY`: **Developers**, **Secret key**. Then passwords are made every 3 hours and last 6. The free plan refuses this ("not available with the Free Tier") |
  | `XIRSYS_IDENT` | Xirsys dashboard, **Connect**, **Channel Credentials** card, **Dynamic** tab: `ident` |
  | `XIRSYS_SECRET` | Same place: `secret` |
  | `XIRSYS_CHANNEL` | Same place: `channel` (make one in the **Channel** card with the plus button if there is none) |

  Then redeploy once (**Deployments**, the latest one, **...**, **Redeploy**), because new values only reach new deployments. Either provider can be left out. To check, open https://parasite-call.vercel.app/api/turn in a browser: `set` shows which providers are filled in, `relays` lists the short-lived passwords and `problems` says what failed. Free tiers found on 2026-11-30: Metered 20 GB a month on TURN Free (overage comes from any top-up balance), Xirsys 500 MB a month (no card).
- The public relays that carry call setup (a WebTorrent tracker and three MQTT brokers) are on. They see a hashed call id, each browser's network address and encrypted setup, never the call itself.
- Every person sends their video to every other person. Above 6 people cameras pause; a bigger call with video for everyone needs a media server (an SFU such as LiveKit or mediasoup), which costs money to host.

## What's in this repository

| Folder | What it is |
| --- | --- |
| `src/` | The app (Preact + TypeScript) |
| `call/` | The static call page (WebRTC), hosted on Vercel |
| `plugin/roomtalk/` | The Claude plugin, with the built app in `app/` |
| `tests/` | Unit tests (Vitest) |
| `tools/` | Optional extras: a "share to RoomTalk" skill and a Claude Code mod |
| `SPEC.md`, `SPIKES.md`, `CHANGELOG.md` | Design, platform tests and history (45 versions in two days) |

## Develop

```
npm install
npm run dev
```

Open two tabs: `http://localhost:5173/?as=alice` (owner) and `http://localhost:5173/?as=bob&level=interact` (member). Other made-up members: carol, dan, erin. Levels: view, interact, admin, owner. A local shim keeps data in the browser and syncs tabs.

## Test and build

```
npm test
npm run build          # minified build in dist/
npm run build:plugin   # readable build copied into plugin/roomtalk/app/
```

`node scripts/kit.mjs` (after a build) writes a zip-able kit for setting up a copy with Claude Code; see `kit/SETUP.md`. The call page runs locally with `node call/server.mjs`.

## Privacy and security

See [PRIVACY.md](plugin/roomtalk/PRIVACY.md) and [SECURITY.md](plugin/roomtalk/SECURITY.md).

## License

MIT. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](plugin/roomtalk/THIRD-PARTY-NOTICES.md).
