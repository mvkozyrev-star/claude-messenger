// Short-lived TURN relay passwords for the call page.
//
// The Metered and Xirsys account keys live only in this Vercel project's
// Environment Variables (Settings, Environment Variables). This function uses
// them to get relay passwords that expire within hours and returns only those,
// so no account key ever reaches a browser, RoomTalk or a call link.
//
//   METERED_DOMAIN      the Metered domain from Developers, e.g. myapp.metered.live
//   METERED_API_KEY     the API key of one credential made under TURN Server, Credentials
//                       (works on the free plan; its relay password does not expire)
//   METERED_SECRET_KEY  or, on a paid plan only, the Secret key from Developers: then
//                       a new password is made every 3 hours and each lasts 6
//   XIRSYS_IDENT        from Connect, Channel Credentials, Dynamic: "ident"
//   XIRSYS_SECRET       from the same place: "secret"
//   XIRSYS_CHANNEL      from the same place: "channel"
//
// Either provider can be left out. With neither, calls use STUN only.

const HOUR = 3600;
const BUCKET = 3 * HOUR; // a new Metered password every 3 hours...
const LIFE = 6 * HOUR; // ...that works for 6, so one handed out has at least 3 left
const TIMEOUT = 3500;
const turnUrl = (u) => typeof u === "string" && /^turns?:[^\s]+$/.test(u);

async function getJson(url, init) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) {
    // Pass on the provider's own short reason (a fixed message, never a key).
    const why = await r.json().then((j) => (j && (j.message || j.error || j.v)) || "", () => "");
    const u = new URL(url);
    throw new Error(`${u.host}${u.pathname} answered ${r.status}${why ? `: ${String(why).slice(0, 100)}` : ""}`);
  }
  return r.json();
}

/** Turn a list of ICE servers into one relay entry for the call page. */
function relayOf(name, servers) {
  const list = Array.isArray(servers) ? servers : [servers];
  const first = list.find((s) => s && typeof s.username === "string" && typeof s.credential === "string");
  if (!first) return null;
  const urls = list
    .filter((s) => s && s.username === first.username && s.credential === first.credential)
    .flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]))
    .filter(turnUrl)
    .slice(0, 8);
  return urls.length ? { name, urls, username: first.username, credential: first.credential } : null;
}

function meteredBase(domain) {
  const host = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const base = `https://${host.includes(".") ? host : `${host}.metered.live`}`;
  if (!/^https:\/\/[a-z0-9-]{1,63}\.metered\.live$/.test(base)) throw new Error("METERED_DOMAIN should look like myapp.metered.live");
  return base;
}

/** Free plan: one credential made in the dashboard, looked up by its API key. */
async function meteredByKey(domain, apiKey) {
  const base = meteredBase(domain);
  const servers = await getJson(`${base}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey.trim())}`);
  const r = relayOf("Metered", servers);
  return r ? [r] : [];
}

/** Paid plans: passwords that expire, made with the account Secret key. */
async function metered(domain, secret) {
  const base = meteredBase(domain);
  const key = encodeURIComponent(secret.trim());
  const now = Math.floor(Date.now() / 1000 / BUCKET);
  const label = (b) => `roomtalk-call-${b}`;
  const find = async (b) => {
    const j = await getJson(`${base}/api/v2/turn/credentials?secretKey=${key}&label=${encodeURIComponent(label(b))}`);
    return ((j && j.data) || []).find((c) => c && c.label === label(b) && !c.expired && c.apiKey) || null;
  };
  const make = (b) =>
    getJson(`${base}/api/v1/turn/credential?secretKey=${key}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expiryInSeconds: LIFE, label: label(b) }),
    });
  const [cur, prev] = await Promise.all([find(now), find(now - 1)]);
  const current = cur || (await make(now));
  // A new password can take a couple of minutes to work, so make the next one early.
  const left = BUCKET - ((Date.now() / 1000) % BUCKET);
  if (left < 20 * 60) await find(now + 1).then((n) => n || make(now + 1)).catch(() => {});
  const out = [];
  for (const [name, c] of [["Metered", current], ["Metered (backup)", prev]]) {
    if (!c || !c.apiKey) continue;
    const servers = await getJson(`${base}/api/v1/turn/credentials?apiKey=${encodeURIComponent(c.apiKey)}`);
    const r = relayOf(name, servers);
    if (r) out.push(r);
  }
  return out;
}

async function xirsys(ident, secret, channel) {
  const auth = Buffer.from(`${ident.trim()}:${secret.trim()}`).toString("base64");
  const j = await getJson(`https://global.xirsys.net/_turn/${encodeURIComponent(channel.trim())}?webrtc=1&expire=${LIFE}`, {
    method: "PUT",
    headers: { authorization: `Basic ${auth}` },
  });
  if (!j || j.s !== "ok" || !j.v) throw new Error(`Xirsys said ${(j && j.v) || "no"}`);
  const r = relayOf("Xirsys", j.v.iceServers);
  return r ? [r] : [];
}

export async function GET(request) {
  // Only the call page itself, or the address typed in (to check it). (A script elsewhere can still ask;
  // what it gets is a password that expires, and the free plans have no card.)
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return new Response("Not here", { status: 403 });
  const env = process.env;
  const jobs = [];
  if (env.METERED_DOMAIN && env.METERED_API_KEY) jobs.push(meteredByKey(env.METERED_DOMAIN, env.METERED_API_KEY));
  else if (env.METERED_DOMAIN && env.METERED_SECRET_KEY) jobs.push(metered(env.METERED_DOMAIN, env.METERED_SECRET_KEY));
  if (env.XIRSYS_IDENT && env.XIRSYS_SECRET && env.XIRSYS_CHANNEL) jobs.push(xirsys(env.XIRSYS_IDENT, env.XIRSYS_SECRET, env.XIRSYS_CHANNEL));
  const results = await Promise.allSettled(jobs);
  const relays = [];
  const problems = [];
  for (const r of results) {
    if (r.status === "fulfilled") relays.push(...r.value);
    else {
      const m = String((r.reason && r.reason.message) || r.reason).slice(0, 160);
      problems.push(/Free Tier|free plan/i.test(m) ? `${m} Add METERED_API_KEY instead (see README).` : m);
    }
  }
  if (problems.length) console.warn("relays", problems);
  return Response.json(
    { relays: relays.slice(0, 8), set: { metered: !!env.METERED_DOMAIN, xirsys: !!env.XIRSYS_IDENT }, problems },
    { headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } },
  );
}
