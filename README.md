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
