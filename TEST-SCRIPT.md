# M0 test script

Artifact: your own private test copy

Every result saves itself to the artifact's database. When you're done, tell Claude "M0 tests done", and Claude will read the results back into SPIKES.md. Use only made-up text. No passwords or network addresses, test messages included.

## Part A: you alone (about 5 minutes)

1. Open the link in your browser, signed in to Claude. Check that the header says **Runtime: Claude artifact** and **Your level: owner**. If a capability chip is crossed out, note which one.
2. Press **Run all automatic checks**. Accept any permission prompt. Every row should turn **Pass**, apart from Desktop, Ask Claude and Save a file, which wait for a click.
3. Press **Run** on **Ask Claude (sample)** and accept the consent prompt.
4. Press **Run** on **Save a file (downloads)** and confirm the save. You can delete the downloaded JSON file afterwards.
5. **Frame blocks outside network** must show **Pass** ("blocked").
6. In **Claude link patterns**, paste one per line: a shared chat link, an artifact link and a Claude Doc link from your account. Then press **Record these results**. Only the shape of each link is saved, with the ids masked.
7. In **Database size probe**, type `FILL` and press **Run the size probe**. It writes test documents until the platform refuses one, then deletes them, which takes about 2 minutes. Don't close the page while it runs.
8. In a normal claude.ai chat (not Claude Code), paste the artifact link and ask: *"Write a document to this artifact's database: collection `inbox`, id `i_chat_test`, data `{"via":"claude","text":"hello from a claude.ai chat"}`."* Then check whether a card appears under **Posts written by Claude from elsewhere**. If the chat says it can't, that is the result.
9. Optional, if you use the Claude desktop app: open the artifact there and press **Install as desktop app**. Open the installed app and press **Run** on the Desktop row. A notification and a badge should appear.

## Part B: you and a second person (about 10 minutes)

Before you start, the second person must be a **Contributor** (Share menu, "Can interact" / Contributor). That works only if the artifact is owned in your company's Claude Team or Enterprise organization. On a personal account they would be a read-only guest: stop and tell Claude. Use a colleague's account or your own second account in the same organization.

1. The second person opens the link and presses **Run all automatic checks**. Their header must say **Your level: interact**.
2. **Write into someone else's message bucket** must show **Pass** ("expected refused, observed refused").
3. **Own-subtree rules**: every line must show ✓, and `channels/` and `ws/` must be refused.
4. Both of you keep the page open. Under **People here now**, each sees the other. When one types in the box, the other sees "typing…" within 2 seconds.
5. Each presses **Ping everyone through the room**, then **Ping everyone through the database**. Under **Heard**, the other side shows a "room ping" line and a "database ping" line.
6. Both run **DM encryption in the frame** again, the second time after both have run it once. Under **Encrypted test DMs from others**, each sees "decrypted" for the other.
7. The second person presses **Run** on **Upload files**. You must see their files under **Files from others**, and they must open.
8. Optional: with the desktop app installed and minimised on your side, the second person presses **Ping everyone through the room**. A notification must appear on your computer.

When finished, either of you can press **Remove my test data…** to clear your own test rows. Membership and DM keys stay.
