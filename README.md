# RoomTalk

**A messenger for Claude.**

Your own team chat inside Claude: group chats, encrypted direct messages, threads, files, search, @Claude in any conversation, and voice and video calls for up to 6 people. It runs as one Claude artifact in your own account. There is no RoomTalk server. Free and open source (MIT).

RoomTalk is an independent project. It is not made, endorsed or supported by Anthropic. "Claude" is a trademark of Anthropic and is used here only to say what RoomTalk runs on.

## Demo video

[Watch the 1-minute demo](docs/demo/roomtalk-demo.mp4) (MP4, 62 seconds). It shows group chat, Claude posting an artifact into a chat and opening it in Claude, Claude reading a chat to update that artifact, @Claude, Catch me up, Google Calendar and starting a call. These scenes are real screenshots of RoomTalk v48 inside Claude, from a demo copy with one test account. The last three scenes, with several people chatting and in a video call, are a local run of the same code with invented test users and test camera feeds, and are marked "Simulation" on screen.

[Watch the installation video](docs/demo/roomtalk-install.mp4) (MP4, 44 seconds): adding the marketplace, installing the plugin, setting up your own copy, inviting your team and installing RoomTalk as a desktop app. The terminal steps are real output from a clean Claude Code setup; asking Claude to set it up and pressing "Install as a desktop app" are shown as title cards.

## Get your own RoomTalk

- **Claude plugin:** the ready-to-install plugin is in [`plugin/roomtalk/`](plugin/roomtalk/). Its [README](plugin/roomtalk/README.md) covers install, what it sends where, and limits.
- **Claude Code:** send each line as its own message:

  ```
  /plugin marketplace add mvkozyrev-star/ParasiteMessenger
  ```

  ```
  /plugin install roomtalk@parasitemessenger
  ```

  ```
  set up RoomTalk
  ```

  Claude publishes a private copy in your Claude account and gives you the link. Open it, press **Invite**, and share it with your team as **Can interact**.

Each copy is separate and private until you share it.

## What's new in this fork (version 49)

This fork (ParasiteMessenger) changes how RoomTalk stores and secures data. It uses only free features of Claude artifacts: no paid servers.

- **Messages never get lost when no writer is online.** Only an Owner or Editor page can write to the artifact's database. Everyone else's messages are now signed with the sender's device key and carried by any member's open RoomTalk (kept up to 7 days). When an Owner or Editor opens RoomTalk, the carried messages are checked against the sender's key and saved. The bar at the top says how many messages are waiting.
- **Files go to artifact assets** (up to 20 MiB each) instead of the database, which only keeps the file's id. Claude may not serve assets to people outside your organization, so by default chats with outside guests still keep files in the database. An admin can change this under Admin, File storage.
- **Group chats are encrypted.** Each group has a key, sent to every member's device with the same encryption as direct messages. When someone leaves or is removed, the next message makes a new key that they don't get. Someone added later gets the current key, so they can read messages from when that key was made, but not older ones.
- **Calls in the installed app.** In the RoomTalk desktop app, if its window allows the camera and microphone, a call opens right in the window. In a browser, or when the window doesn't allow it, the call page opens as before. Both kinds of call work together. The Calls setting in the Notifications dialog turns this off.
- **Desktop notifications** for new messages: the desktop app's own notifications, or the browser's when RoomTalk runs in a browser tab.

### Call limits

Calls go directly between people's devices (WebRTC). They use public STUN servers only, so:

- On strict networks (some offices, hotels, mobile carriers) people may not connect. That needs a relay (TURN) server, which this fork doesn't include because good ones cost money. A free option is to run your own coturn server.
- Every person sends their video to every other person, so calls work for about 6 people at most. Bigger calls need a media server (an SFU such as LiveKit or mediasoup), which also costs money to host.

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
