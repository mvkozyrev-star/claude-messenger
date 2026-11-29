# Claude Messenger kit (version {{VERSION}})

This kit sets up your own Claude Messenger: a private chat app that runs inside Claude as one artifact. Your copy is separate from everyone else's. You own it, you decide who is in it, and its messages are stored in your own artifact.

## What you need

- A Claude account, and Claude Code or the Claude desktop app (Code tab) to publish the artifact once.
- A Claude plan that allows artifacts with shared storage and live rooms. If yours doesn't, the publish in step 2 says so and nothing is created.

## Set it up

1. Unzip the kit into an empty folder and open that folder in Claude Code.
2. Paste the prompt below.
3. Open the link Claude gives you. The first time, Claude asks you to allow a few things (storage, your name, notifications). You are the owner and admin.

```
Set up Claude Messenger from this folder by following "For Claude" in SETUP.md. Keep the artifact private.
```

## Use it

- **In the browser or in Claude:** open your Messenger link. That is all.
- **As a desktop app:** open the link in the Claude desktop app, then in Messenger click Notifications and choose "Install as a desktop app". It gets its own window, icon and tray badge.
- **Invite people:** click Invite in Messenger. It opens your Messenger's page in Claude; click Share there, type the person's email and choose "Can interact". Then send them the link. They need a Claude account; a free one is enough.
- **Calls:** voice and video calls open a call page at {{CALL_URL}}. That page is hosted by the person who made this kit. It is a static page: your messages never go there, and call sound and video go directly between the people in the call where the network allows it. If that page is ever taken down, calls stop working until you get a newer kit; chat keeps working.

## Good to know

- Updates do not arrive on their own. To update, get a newer kit, unzip it over this folder and ask Claude to "publish the new Messenger version to my existing Messenger artifact" (same link, your messages stay).
- The calendar, email and "Use a connector" buttons need the matching connectors on your Claude account (Google Calendar, Gmail). Without them those buttons stay hidden.
- Direct messages are end-to-end encrypted between devices; group chats are stored as plain text in your artifact. Anyone you give access to in Share can read the groups they are in.

## For Claude

You are publishing a prebuilt web page as a new private artifact for the person you are working with. Do the steps in order and report plainly what happened.

1. Read `app/index.html` and `capabilities.json`. The page loads one script, `app/{{JS}}` (minified, about 200 KB). Read enough of it to be satisfied about what you are publishing, as you would for any file you did not write.
2. Publish with the Artifact tool:
   - `file_path`: `app/index.html`, `root`: `app`
   - `files`: `{"{{JS}}": "{{JS}}"}`
   - `capabilities`: the object in `capabilities.json`, passed whole
   - `icon`: `chat`
   - Do not pass `url`: this must be a new artifact. Do not change sharing.
3. If the publish is refused because of the `mcp` entry (connectors this account does not have), remove `mcp` from the capabilities and publish again. Tell the person the calendar, email and connector buttons will be hidden. If it is refused for any other capability, stop and tell the person which one; do not remove others on your own.
4. Take the artifact link from the publish result (`https://claude.ai/artifact/...`). In `app/index.html`, find `<script type="application/json" id="cm-config">{"url": ""}</script>` and put the link in `url`. Publish `app/index.html` again with the same `file_path` and no `capabilities` (the stored ones carry forward), so it updates the same artifact. This is how the Invite button knows the address.
5. Give the person the link and the "Use it" section above in a few lines. The artifact is private: nobody else can open it until the person adds them in Share.

Later, to update from a newer kit: publish the new `app/index.html` and its script to the existing artifact by passing its link as `url`, remove the old script by mapping its path to `null` in `files`, keep the `cm-config` link filled in, and omit `capabilities` unless `capabilities.json` changed.
