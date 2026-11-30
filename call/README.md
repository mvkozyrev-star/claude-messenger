# Messenger calls

Voice and video calls can't run inside Claude's artifact frame. It has no `RTCPeerConnection`, and its frame policy blocks the camera and microphone. A probe in Chrome on 2026-11-28 showed this (a private test artifact). Publishing with `camera` or `microphone` is refused on contract 0.2.99.

So a call runs on a separate static page that Messenger opens in a new tab. There is no call server: Messenger itself carries the setup.

## How it works

- **Starting a call.** Every way into a call (📞 in a chat's header, 📞 beside a person, **Join** on an incoming call) is a real link, `<a href="CALL_URL#r=<secret>" target=_blank rel=opener>`. The person's own click opens the call page; the click handler only posts a short call event to the chat. Opening the page from script (`window.open`) is refused for outside guests in the artifact frame, so it isn't used. The buttons appear only when the build sets `VITE_CALL_URL`.
- **Call events.** A call leaves short messages `📞call:start|ring|join|end <link>` (encrypted like any message in a direct chat). Messenger never shows them as messages: each call is one line at its first event, such as "Missed call from <name>", "Call in progress" or "Call · 12 min". They don't count as unread. `end` is posted when the call page says goodbye or its tab closes, when Messenger can tell.
- **The opener link.** Because the link has `rel=opener`, the call page can `postMessage` its opener, the Messenger tab. Messenger only accepts messages from `CALL_ORIGIN`, and only from a window it opened.
- **Setup over the chat's room.** The call page seals each setup message (hello, here, offer, answer) with AES-GCM, using a key derived from the secret, and hands it to Messenger. Messenger broadcasts it on the live room as `{call:{tag,data}}`. The tag is a hash of the secret. The other people's Messenger tabs pass it to their call page when they hold that tag. Messenger and the room only ever see the tag and ciphertext. Nothing is stored in the database.
- **The mesh.** Every participant connects directly to every other one with WebRTC, up to 12 people. Setup is non-trickle, so one message per offer or answer fits under the room's 4 KiB limit. Later renegotiation (screen share, camera on/off) goes over the data channel.
- **Forwarding.** A sealed setup message is also sent to the peers you already have, and each of them passes it on once. So someone who joins late still reaches a person whose Messenger tab is closed, as long as one connected person still has Messenger open.

- **Relays are on in this fork.** `relays` and `mqtt` in `call-config` list one public WebTorrent tracker and three public MQTT brokers, so a page opened with no RoomTalk tab behind it (the desktop app, or the installed call app) still connects. Empty them to allow only calls opened from an open RoomTalk tab.
- **TURN relays.** `turn` in `call-config` takes up to 8 relays, each with fixed credentials or a `credentialsUrl` that returns a list of ICE servers. The page probes each at start (time to a relay candidate), uses STUN plus the fastest, and moves a poor connection (round trip over 0.4 s or loss over 8%, three checks in a row, 4 s apart) to a relay only, then the next relay, then STUN only. The page also asks its own server (`api/turn`) for relays at start; that server keeps the provider keys and returns only passwords that expire. See the fork's README.
- **Call size and video.** Up to 12 people. Video bitrate, frame rate and resolution drop as the call grows, and cameras pause above 6 people, with a note on screen. Each page tells the others how many people it sees, so all pause at the same size.
- **Installed app.** `manifest.webmanifest`, `sw.js` and two icons make the page installable. The service worker only caches the page's own files and asks the network first.
- **The public relay.** When the page has no opener, it uses a public WebTorrent tracker for the same sealed setup. The Claude desktop app opens links in the default browser, which cuts the opener, so this is the route there. The tracker is `relays` in `call-config`, currently `wss://tracker.openwebtorrent.com`. Both routes run side by side, so a page opened from Messenger and one opened elsewhere find each other. The tracker sees a 20-character id (a hash of the secret), each browser's network address and ciphertext. It gives each offer in an announce to one browser on its list, so a broadcast carries one copy per possible person, and a message to one person goes as an "answer" to their tracker id, learnt from their sealed messages. Of the public trackers tried on 2026-11-28, only openwebtorrent passed messages on. tracker.webtorrent.dev connected but didn't relay, and three others didn't connect.
- **Backup relays.** The same sealed setup also goes to three public MQTT brokers over WebSocket (`mqtt` in `call-config`: broker.emqx.io:8084, broker.hivemq.com:8884, test.mosquitto.org:8081). The page subscribes to the topic `messenger-call/<tag>` and publishes each message there; everyone on the topic gets it and copies are dropped. The client is about 150 lines in `call.js` (MQTT 3.1.1, QoS 0). Any one working route is enough. The page says how many relays it reached, and if none, that a firewall, VPN, antivirus or browser extension may be blocking them.
- **Messenger's note.** If the call page doesn't answer Messenger within 6 seconds, the Join row says so and gives an "open the call" link.
- **One call per chat.** A call counts as running while someone is in it (or while it rings, 90 seconds), for at most 2 hours. The chat's Call link then reads **Join call** and joins it instead of starting another. Each person and each direct message in the sidebar has a 📞 link that opens the direct message and calls (or joins) there.
- **Incoming calls.** When someone else starts a call, Messenger shows "<name> is calling" with **Join** and **Dismiss** for 90 seconds and plays the ringtone, unless the chat is muted (quiet hours show the banner without sound). The ringtone is built in (made with Web Audio in `src/app/ringtone.ts`), a sound file the person picked (kept only in that browser), or off. Browsers play sound only after the page has been clicked; the banner says so when that blocked it. In the desktop app Messenger also shows a system notification when the window isn't focused, and puts "Join <name>'s call" on the tray icon's menu.

The page has mute, camera on/off, screen share and leave.

## Run locally

    node call/server.mjs                       # static page on http://localhost:5300
    VITE_CALL_URL=http://localhost:5300/ npx vite --port 5199

Open `http://localhost:5199/?as=alice`, `?as=bob` and `?as=carol` (the local shim). Tested in Chrome on 2026-11-28:

- three people connected through the chat with one press each, no copy and paste;
- MQTT only (tracker unreachable): two pages connected in 0.6 s; with every relay unreachable the page says so and keeps retrying;
- Alice pressed 📞 beside Bob: Bob's Messenger showed "Alice is calling", Join opened the same call, and both pages, opened with no opener, connected in 0.6 s;
- with no opener at all (the desktop-app path), through the public relay: two pages connected in 0.9 s with audio and video, a late third joined both in 0.9 s, and leaving and rejoining took 1.2 s;
- mixed: a page opened from Messenger in Chrome connected to three relay-only pages in another browser;
- video decoded at 320x180, and a person with no media showed "Camera off";
- rejoining connected to both others in about 0.2 s;
- with Bob's Messenger tab closed, Carol still joined and connected to both Alice and Bob (Bob's setup went through Alice).

In the real claude.ai frame, a probe confirmed that a window opened by the artifact keeps its opener and two-way `postMessage` works.

## Can the page live inside Messenger?

It was tested on 2026-11-28, and the answer is not in a way worth building on:

- **Blob URL tab.** It has WebRTC and can ask for the microphone. But it opens with no opener, so it can't reach Messenger, and `window.open` of a blob returns null.
- **Blank window written by Messenger.** `window.open("")` gets a same-origin window with WebRTC, and the microphone prompt works. This would work today, but it gets around a block that Claude's frame sets on purpose, so it could stop working at any time.
- **Data URL.** Chrome blocks top-level `data:` navigation.
- **Saved file opened locally.** A local file has no opener, so setup can't travel through Messenger. This was not tested, to avoid writing a file to disk.

So the call page needs its own HTTPS address.

## Hosting

In this fork the page is at https://parasite-call.vercel.app/ (Vercel project `parasite-call`, created 2026-11-30): the page's files plus one server function, `api/turn.js` (fetched at start by `relays.js`), which hands out short-lived TURN passwords from the Metered and Xirsys keys in the project's environment variables (see the fork's README, Call limits). `server.mjs` and this README are not deployed.

Before that, since 2026-11-28, the original's page is a static Vercel site, https://messenger-call-eight.vercel.app/ (project `messenger-call`, the three files only, no build). `.env.production` points Messenger's build at it. Tested there with two Messenger tabs in the real claude.ai artifact (version 22): the call page got its name from Messenger and the two connected host-to-host. Version 23 and the relay version of the page went live the same day; two pages opened with no opener connected through the relay there.

## What hosting needs

1. **The page, over HTTPS.** It is a few static files (`index.html`, `call.js`, `call.css`, `manifest.webmanifest`, `sw.js`, two icons) on any static host. Browsers allow the camera and microphone only on https or localhost. Build Messenger with `VITE_CALL_URL` set to that address.
2. **STUN**, to connect across the internet rather than only on one network. It is set in `call-config` in `index.html` and currently uses public Google and Cloudflare STUN servers. A STUN server sees only IP addresses. You can point it at your own instead (coturn includes STUN).
3. **TURN**, for networks that block direct connections, such as strict corporate firewalls and some mobile carriers. Without it, those people get "Couldn't connect directly". With TURN, their media goes through your relay. TURN needs a server with a public IP (coturn) or a paid TURN service. Short-lived TURN credentials would need something to issue them. That is the one piece this design can't do without a server.

Limits:

- The relays are third parties' free services and could go away or be blocked on some networks. Calls then work only when opened from Messenger in a browser, at "Can interact" access or above (Commenters can't send on the room).
- A mesh sends your video to each person separately, so above about 4 to 6 people a media server (SFU) is needed. That would no longer be direct.
