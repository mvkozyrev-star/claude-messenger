# RoomTalk privacy policy

Last updated: 2026-11-29

RoomTalk is free, open-source software. The author runs no server that stores your data and collects no analytics.

## Where your data lives

- **Messages, files, contacts and settings** are stored in the database of your own RoomTalk artifact, inside your Claude account, and are subject to Anthropic's privacy policy. Each copy of RoomTalk has its own store. The author cannot read it.
- **Direct messages** are encrypted on your device before they are saved. Files, reactions, and who talked to whom are not encrypted.
- **Asking Claude** about a message, "@Claude" or "Catch me up" sends the text you choose to Claude, under your own Claude account.
- **Gmail, Google Calendar and Claude Docs buttons** use the connectors in your own Claude account, only when you fill in an action and press its button. They can create calendar events, save or send emails, and run the other listed connector actions. RoomTalk keeps no copy of emails or addresses.
- **Fonts:** the RoomTalk page loads its fonts from Google Fonts, so Google sees normal web request data (your IP address and browser) when the page opens. See Google's privacy policy.

## Calls

- Calls open on a small web page hosted on Vercel at `messenger-call-eight.vercel.app`, run by the author. The page is static: it serves the call screen and stores nothing.
- Vercel, as host, sees normal web request data (your IP address and browser) when the page loads. See Vercel's privacy policy.
- Audio and video go directly between the browsers in the call (WebRTC). They do not pass through the author's page.
- To find a direct route, browsers ask public STUN servers (Google and Cloudflare) for their own public address. STUN servers see network addresses, never audio, video or messages.
- Call setup messages are encrypted with a key from the call link and passed through your RoomTalk artifact.

## Retention

Your data stays in your artifact until you or an admin deletes it. Admins can set automatic deletion of old messages (at least 7 days). Deleting the artifact deletes its data.

## Children

RoomTalk is not intended for people under 18.

## Contact

Questions or requests: open an issue at https://github.com/mvkozyrev-star/claude-messenger/issues.
