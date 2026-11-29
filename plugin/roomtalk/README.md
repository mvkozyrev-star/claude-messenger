# RoomTalk

**A messenger for Claude.**

Your own team chat inside Claude. Group chats, encrypted direct messages, threads, files, search, @Claude in any conversation, and voice and video calls for up to 6 people. Free and open source (MIT).

RoomTalk is an independent project. It is not made, endorsed or supported by Anthropic. "Claude" is a trademark of Anthropic and is used here only to say what RoomTalk runs on.

## What it does

- **Chat:** group chats and one-to-one messages, formatting, edits, drafts, voice dictation, reactions, threads, @mentions, file sharing (up to 20 MB), link cards, full search.
- **People:** contacts, Admin / Member / Read-only levels, Online / Away / Busy status, per-chat notifications and quiet hours.
- **Claude in the chat:** ask about one message, file or link, type @Claude for a reply, or press "Catch me up" for a private summary. Claude reads nothing unless someone asks, and each request uses the asking person's own Claude allowance.
- **Calls:** voice and video with screen share, up to 6 people, browser to browser.
- **Gmail, Calendar and Claude Docs:** turn a message into a calendar event, an email draft or a sent email, or run one of the listed connector actions from the "Use a connector" button. Each action runs only when you fill it in and press its button, through your own connectors.
- **Admin:** storage use, export, automatic deletion of old messages, and a log of admin actions.

## Install" section of plugin/roomtalk/README.md (and the repo README if it has one). -->
## Install

**In Claude Code.** Send each line as its own message:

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

**Manual setup:** publish `app/index.html` and every file in `app/assets/` as a new artifact in your Claude account, declare the capabilities in `app/capabilities.json`, and set the `url` in the `cm-config` script of `index.html` to your artifact's own link.

Every copy is separate. Your messages stay in your own artifact's database.

## How it works

- The whole chat is one Claude artifact with a live database. There is no RoomTalk server.
- Calls need the camera and microphone, which Claude pages can't use. So calls open in a browser tab on a small static page hosted on Vercel (its source is in the `call/` folder of this repository). Audio and video go directly between browsers over WebRTC. The call setup is encrypted with a key from the call link and passed through your open RoomTalk page. Public STUN servers (Google, Cloudflare) help browsers find each other; they see network addresses only.

## What it sends and where

| What | Where it goes |
| --- | --- |
| Messages, files, settings | Your artifact's database in your Claude account |
| Text you ask Claude about | Claude, under your account |
| Gmail, Calendar and Claude Docs actions you press | Your own connectors |
| Page fonts (IBM Plex) | Google Fonts, when the page loads |
| Loading the call screen | Vercel (static page, stores nothing) |
| Network address lookup for calls | Public STUN servers (Google, Cloudflare) |
| Audio, video, screen share | Directly to the other people in the call |

Full details: [PRIVACY.md](PRIVACY.md).

## Known limits

- People outside your Claude account can chat, but their messages are saved by the owner's open RoomTalk page.
- Calls open in a browser tab and connect only when started from an open RoomTalk page in the same browser.
- Up to 6 people per call. Files up to 20 MB (5 MB for outside guests).
- Encryption covers direct-message text only.

## License

MIT. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Security reports: [SECURITY.md](SECURITY.md).
