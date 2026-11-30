// Relays from this page's own server (api/turn). That server keeps the Metered
// and Xirsys account keys in its settings and hands out only short-lived relay
// passwords, so no account key is ever in this page, in RoomTalk or in a link.
// (call.js still reads relays from a link's "&t=" and from Messenger's answer;
// this fork's RoomTalk no longer sends any there.)
"use strict";
(() => {
  if (location.protocol !== "https:" || typeof addRelays !== "function") return;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  const got = fetch("api/turn", { signal: ctl.signal, cache: "no-store", credentials: "omit" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j && Array.isArray(j.relays)) addRelays(j.relays);
    })
    .catch(() => {})
    .finally(() => clearTimeout(timer));
  // The first connection waits for these too (call.js waits at most 2.5 s in all).
  turnReady = Promise.all([turnReady, got]).then(() => {});
})();
