---
name: roomtalk-setup
description: Set up the person's own copy of RoomTalk, a messenger for Claude (team chat with video calls that runs as a Claude artifact). Use when they ask to install, set up, create, update or open RoomTalk, or ask for a team chat or messenger inside Claude.
---

# Set up RoomTalk

RoomTalk is a team chat that runs as one Claude artifact in the person's own account. Each person who sets it up gets a separate, private copy with its own message store. Nothing is shared with other copies or with the RoomTalk author.

## New copy

1. Tell the person in one line what you will do: publish a private copy of RoomTalk in their Claude account. Nobody else can see it until they share it.
2. Read `app/index.html`, `app/capabilities.json` and the files in `app/assets/`, as you would for any file you did not write. The code is readable, not minified.
3. Publish a new artifact titled "RoomTalk" with the artifact tool that publishes from files:
   - `app/index.html` served as `index.html`
   - every file in `app/assets/` served as `assets/<same name>` (all of them: the page loads several script files)
   - icon: `chat`
   Do not publish over an existing artifact, and do not change sharing.
4. Declare the `capabilities` object in `app/capabilities.json` exactly as listed, whole, on its runtime contract (`contract` in the same file), with the publish or with the tool that declares capabilities. If it is refused only because of the `mcp` entry (the account lacks Google Calendar, Gmail or Claude Docs), declare it again without `mcp` and tell the person the calendar, email and "Use a connector" buttons will be hidden. If anything else is refused, stop and say which capability.
5. Take the new artifact's own link (`https://claude.ai/artifact/...`). In `index.html`, find `<script type="application/json" id="cm-config">{"url": ""}</script>`, put that link in `url`, and publish `index.html` again to the same artifact. This is how the Invite button knows the address.
6. Give the person the link and tell them, in a few lines:
   - Open it and pick a display name. They are the owner and admin.
   - To invite people, press Invite in RoomTalk and add their email on Claude's sharing page as "Can interact".
   - Calls open in a browser tab, started from the open RoomTalk page, because Claude pages can't use the camera or microphone.

## Update an existing copy

Publish the new `app/index.html` and every file in `app/assets/` to their existing RoomTalk artifact, remove asset files that are no longer in `app/assets/`, keep the `cm-config` url filled in with that artifact's link, and declare capabilities again only if `app/capabilities.json` changed. Their messages stay.

## Rules

- Publish only the files in `app/`, unchanged except the `cm-config` url.
- Never share the artifact or change who can see it. Sharing is the person's choice, on the artifact's page.
- Don't use the Gmail, Calendar or Claude Docs tools yourself during setup.
- If no artifact tool that publishes from files is available here, say so and point the person to the manual setup in this plugin's README.
