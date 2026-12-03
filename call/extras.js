// Call extras: a live transcript and recording.
//
// Transcript. Anyone can turn it on for the call. Each person's browser then
// writes down their own voice (the browser's speech recognition: Chrome and Edge
// send the sound to their speech service for this) and passes each finished line
// to everyone over the call's data channels. Everyone sees a notice while it is
// on and can stop writing down their own voice. Nothing is stored unless a
// recording is shared in the chat.
//
// Recording. The person who starts it picks video (this call's tab, as they see
// it) or sound only, and where it goes: saved on their computer, or shared in the
// chat through their RoomTalk tab, where it is stored in Claude like any shared
// file (in parts when it outgrows one file). Everyone in the call sees that it is
// recording and who started it.
//
// Claude is not in calls (taken out in version 58). The one thing Claude still
// does for a call is optional and happens afterwards, in the chat: a summary of a
// recording's transcript.
//
// Uses call.js's own state (me, peers, toMessenger, keys, $, notice), as the two
// files share one page, and hooks into it by wrapping a few of its top-level
// functions, so call.js itself stays as it is.
"use strict";

/** Hooks into call.js. direct(id, p, data) returns true when it took a data channel message. */
const hooks = { direct: [], open: [], track: [], leave: [], messenger: [], join: [] };
const runHooks = (name, ...args) => {
  for (const h of hooks[name]) {
    try {
      if (h(...args) === true) return true;
    } catch (err) {
      console.warn(name, err);
    }
  }
  return false;
};
(() => {
  // call.js's top-level functions are global bindings, and its call sites look them up each time.
  const origDirect = onDirect;
  onDirect = function (id, p, data) {
    if (data && typeof data === "object" && runHooks("direct", id, p, data)) return Promise.resolve();
    return origDirect(id, p, data);
  };
  const origAdopt = adopt;
  adopt = function (id, pc, dc) {
    origAdopt(id, pc, dc);
    pc.addEventListener("track", (e) => {
      const p = peers.get(id);
      if (p && p.pc === pc) runHooks("track", p, e.track);
    });
  };
  const origAttach = attachChannel;
  attachChannel = function (id, pc, dc) {
    origAttach(id, pc, dc);
    const fire = () =>
      setTimeout(() => {
        const p = peers.get(id);
        if (p && p.dc === dc && p.open) runHooks("open", id, p);
      });
    if (dc.readyState === "open") fire();
    else dc.addEventListener("open", fire);
  };
  const origLeave = leaveCall;
  leaveCall = function (quiet, why) {
    runHooks("leave", quiet);
    return origLeave(quiet, why);
  };
  const origJoin = $("join").onclick;
  $("join").onclick = async function (e) {
    await origJoin.call(this, e);
    if (me.joined) runHooks("join");
  };
  window.addEventListener("message", (e) => {
    if (e.source !== messenger || !e.data || typeof e.data !== "object") return;
    runHooks("messenger", e.data);
  });
})();

(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  /** What this page's RoomTalk tab can do for the call, from its "ready" (ask: it can have a summary written). */
  const link = { ask: false, store: 0, ready: false };
  /** The call's transcript: {who, text, t}. */
  const lines = [];
  const MAX_LINES = 20000;

  /** A note at the top of the call that goes away by itself. */
  const say = (text) => {
    notice(text);
    setTimeout(() => $("notice").textContent === text && notice(""), 9000);
  };
  const broadcast = (data) => {
    for (const p of peers.values()) if (p.open) p.send(data);
  };
  const linked = () => link.ready && !!messenger && !messenger.closed;
  const tagNow = async () => (keys ? (await keys).tag : "");
  let seq = 0;
  const nextId = () => `${me.id.slice(0, 6)}-${++seq}`;

  // ---- page parts ------------------------------------------------------------------

  const flags = $("flags");
  const caps = $("captions");
  function showFlags() {
    const parts = [];
    if (recBy) parts.push(`<span class="dot"></span> Recording, started by ${esc(recBy)}`);
    if (txBy)
      parts.push(
        `📝 Transcript on, started by ${esc(txBy)}. ${txMine ? "Your words are written down for everyone in the call." : txOptOut ? "Your own voice isn't written down." : SR ? (micOn() ? "" : "Your microphone is off, so nothing of yours is written down.") : "This browser can't write down your voice (Chrome or Edge can); you still see the others'."}`,
      );
    flags.innerHTML = parts.map((p) => `<span>${p}</span>`).join("");
    const txSpan = txBy ? flags.children[recBy ? 1 : 0] : null;
    if (txBy && txMine) {
      const b = document.createElement("button");
      b.className = "link";
      b.textContent = "Stop writing down my voice";
      b.onclick = () => {
        txOptOut = true;
        stopMine();
        showFlags();
      };
      txSpan.append(" ", b);
    } else if (txBy && txOptOut && SR) {
      const b = document.createElement("button");
      b.className = "link";
      b.textContent = "Write down my voice again";
      b.onclick = () => {
        txOptOut = false;
        startMine();
        showFlags();
      };
      txSpan.append(" ", b);
    }
    flags.hidden = parts.length === 0;
    $("tx").textContent = txBy ? "📝 Stop transcript" : "📝 Transcript";
    $("tx").setAttribute("aria-pressed", String(!!txBy));
    $("rec").textContent = recording ? "⏹ Stop recording" : "⏺ Record";
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  }
  let interim = "";
  function showCaptions() {
    if (!txBy) {
      caps.hidden = true;
      return;
    }
    const last = lines.slice(-2);
    caps.textContent = "";
    for (const l of last) {
      const p = document.createElement("p");
      const b = document.createElement("strong");
      b.textContent = `${l.who}: `;
      p.append(b, l.text);
      caps.append(p);
    }
    if (interim) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = `${me.name}: ${interim}`;
      caps.append(p);
    }
    caps.hidden = caps.childElementCount === 0;
  }
  function addLine(who, text, t) {
    text = String(text).trim().slice(0, 500);
    if (!text) return;
    lines.push({ who: String(who).slice(0, 40) || "Guest", text, t: t || Date.now() });
    if (lines.length > MAX_LINES) lines.shift();
    showCaptions();
  }

  // ---- transcript --------------------------------------------------------------------

  let txBy = ""; // who turned the call's transcript on ("" when off)
  let txMine = false; // this browser is writing down my voice
  let txOptOut = false;
  let rec = null;
  const micOn = () => !!(me.stream && me.stream.getAudioTracks().some((t) => t.enabled && t.readyState === "live"));

  function startMine() {
    if (!SR || txMine || txOptOut || !me.joined || !txBy || !micOn()) return;
    try {
      rec = new SR();
    } catch {
      return;
    }
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    rec.onresult = (e) => {
      if (!micOn()) {
        interim = "";
        return showCaptions();
      }
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = (r[0] && r[0].transcript ? r[0].transcript : "").trim();
        if (!text) continue;
        if (r.isFinal) {
          const t = Date.now();
          addLine(me.name, text, t);
          broadcast({ cap: { text: text.slice(0, 500), t } });
        } else partial += ` ${text}`;
      }
      interim = partial.trim().slice(0, 200);
      showCaptions();
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        txMine = false;
        txOptOut = true;
        say("This browser didn't allow writing down your voice. You still see the others' words.");
        showFlags();
      }
    };
    rec.onend = () => {
      // Speech recognition stops by itself now and then; keep it going while the transcript is on.
      if (txMine && me.joined && txBy) setTimeout(() => txMine && rec && tryStart(), 300);
    };
    txMine = true;
    tryStart();
    showFlags();
  }
  function tryStart() {
    try {
      rec.start();
    } catch {}
  }
  function stopMine() {
    txMine = false;
    interim = "";
    if (rec) {
      try {
        rec.abort();
      } catch {}
    }
    rec = null;
    showCaptions();
  }
  // Mute stops it; unmute starts it again.
  setInterval(() => {
    if (!txBy || !me.joined) return;
    if (txMine && !micOn()) stopMine();
    else if (!txMine && micOn()) startMine();
  }, 1500);

  function setTranscript(on, by, tell) {
    txBy = on ? by || "someone" : "";
    if (on) startMine();
    else stopMine();
    if (tell) broadcast({ tx: { on, by: on ? txBy : me.name } });
    showFlags();
    showCaptions();
  }

  $("tx").onclick = () => {
    if (txBy) setTranscript(false, "", true);
    else {
      txOptOut = false;
      setTranscript(true, me.name, true);
      if (!SR) say("Transcript is on for the others. This browser can't write down your own voice: Chrome or Edge can.");
    }
  };

  // ---- recording ----------------------------------------------------------------------

  let recBy = ""; // who is recording ("" when nobody)
  let recording = null; // this page's own recording
  const STAMP = () => {
    const d = new Date();
    const two = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}`;
  };

  function pickType(kind) {
    const list = kind === "video" ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"] : ["audio/webm;codecs=opus", "audio/webm"];
    return list.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
  }

  $("rec").onclick = () => {
    if (recording) return void stopRecording();
    const f = $("recForm");
    f.hidden = !f.hidden;
    const chatOk = linked() && link.store > 0;
    $("recChat").disabled = !chatOk;
    if (!chatOk && $("recChat").checked) $("recLocal").checked = true;
    $("recChatNote").textContent = chatOk
      ? `Shared in the chat and stored in Claude, in files of up to ${Math.floor(link.store / 1048576)} MB (about ${Math.max(1, Math.floor(link.store / 1048576 / 4))} minutes of video or ${Math.floor(link.store / 1048576 / 0.25)} minutes of sound each).`
      : linked()
        ? "Your RoomTalk access can't share files in this chat."
        : "Needs the call opened from RoomTalk in this browser.";
    $("recSum").disabled = !(chatOk && link.ask);
    if ($("recSum").disabled) $("recSum").checked = false;
    if (!window.MediaRecorder) $("recNote").textContent = "This browser can't record.";
    if (!navigator.mediaDevices.getDisplayMedia) {
      $("recAudio").checked = true;
      $("recVideo").disabled = true;
    }
  };
  $("recCancel").onclick = () => ($("recForm").hidden = true);
  $("recForm").onsubmit = (e) => {
    e.preventDefault();
    void startRecording({
      kind: $("recVideo").checked ? "video" : "audio",
      where: $("recChat").checked && !$("recChat").disabled ? "chat" : "local",
      transcript: $("recTx").checked,
      summary: $("recSum").checked && !$("recSum").disabled,
    });
  };

  async function startRecording(opts) {
    if (!window.MediaRecorder) return void ($("recNote").textContent = "This browser can't record.");
    const type = pickType(opts.kind);
    if (!type) return void ($("recNote").textContent = "This browser can't record this kind of file.");
    let display = null;
    if (opts.kind === "video") {
      try {
        // The person picks what to record; this call's own tab is offered first.
        display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" });
      } catch {
        $("recNote").textContent = "Recording didn't start: no window or tab was picked.";
        return;
      }
    }
    // Everyone's sound in one track: my microphone and each person's audio.
    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    const wired = new Set();
    const wire = (track) => {
      if (!track || track.kind !== "audio" || wired.has(track.id)) return;
      wired.add(track.id);
      try {
        ctx.createMediaStreamSource(new MediaStream([track])).connect(dest);
      } catch {}
    };
    if (me.stream) me.stream.getAudioTracks().forEach(wire);
    for (const p of peers.values()) if (p.remote) p.remote.getAudioTracks().forEach(wire);
    const stream = new MediaStream([...(display ? display.getVideoTracks() : []), ...dest.stream.getAudioTracks()]);
    const r = {
      opts,
      type,
      ctx,
      wire,
      display,
      stream,
      part: 0,
      parts: 0,
      startedAt: Date.now(),
      limit: opts.where === "chat" ? Math.floor(link.store * 0.92) : Infinity,
      title: `RoomTalk call ${STAMP()}`,
      ending: false,
      mr: null,
    };
    recording = r;
    if (display) display.getVideoTracks()[0].onended = () => recording === r && stopRecording();
    if (opts.transcript && !txBy) setTranscript(true, me.name, true);
    $("recForm").hidden = true;
    $("recNote").textContent = "";
    recBy = me.name;
    broadcast({ rec: { on: true, by: me.name } });
    showFlags();
    nextPart(r);
  }

  /** One recorder per file: a chat recording starts a new file before it outgrows what the chat takes. */
  function nextPart(r) {
    const mr = new MediaRecorder(r.stream, {
      mimeType: r.type,
      audioBitsPerSecond: 48_000,
      ...(r.opts.kind === "video" ? { videoBitsPerSecond: r.opts.where === "chat" ? 550_000 : 2_000_000 } : {}),
    });
    const chunks = [];
    let size = 0;
    const n = ++r.part;
    mr.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      chunks.push(e.data);
      size += e.data.size;
      if (size > r.limit && mr.state === "recording" && !r.ending) {
        mr.stop();
        nextPart(r);
      }
    };
    mr.onstop = () => void finishPart(r, n, new Blob(chunks, { type: r.type.split(";")[0] }));
    mr.start(1000);
    r.mr = mr;
  }

  function stopRecording() {
    const r = recording;
    if (!r) return;
    r.ending = true;
    recording = null;
    if (r.mr && r.mr.state !== "inactive") r.mr.stop();
    else void finishPart(r, r.part, null);
    if (r.display) r.display.getTracks().forEach((t) => t.stop());
    setTimeout(() => r.ctx.close().catch(() => {}), 3000);
    recBy = "";
    broadcast({ rec: { on: false, by: me.name } });
    showFlags();
  }

  function saveHere(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function finishPart(r, n, blob) {
    const last = r.ending && n === r.part;
    const many = r.part > 1 || !last;
    const name = `${r.title}${many ? ` part ${n}` : ""}.webm`;
    if (blob && blob.size > 0) {
      r.parts++;
      if (r.opts.where === "chat" && linked()) {
        toMessenger({ mc: "rec", tag: await tagNow(), id: nextId(), name, blob });
        say(`Sharing ${name} in the chat…`);
      } else {
        if (r.opts.where === "chat") say("RoomTalk isn't reachable any more, so the recording is saved on this computer instead.");
        saveHere(name, blob);
      }
    }
    if (!last) return;
    const said = lines.filter((l) => l.t >= r.startedAt && l.who !== "RoomTalk");
    if (!said.length) return;
    if (r.opts.where === "chat" && linked()) {
      const tag = await tagNow();
      toMessenger({ mc: "rec", tag, id: nextId(), name: `${r.title} transcript.txt`, title: `${r.title}, transcript`, lines: said });
      if (r.opts.summary) toMessenger({ mc: "sum", tag, id: nextId(), lines: said });
    } else {
      const text = [`${r.title}, transcript`, "", ...said.map((l) => `[${new Date(l.t).toTimeString().slice(0, 8)}] ${l.who}: ${l.text}`)].join("\n") + "\n";
      saveHere(`${r.title} transcript.txt`, new Blob([text], { type: "text/plain" }));
    }
  }

  // ---- talking to the others and to RoomTalk ------------------------------------------

  hooks.direct.push((id, p, data) => {
    if (data.cap && typeof data.cap.text === "string") {
      if (txBy) addLine(p.name, data.cap.text, Date.now());
      return true;
    }
    if (data.tx && typeof data.tx === "object") {
      const by = String(data.tx.by || p.name).slice(0, 40);
      if (data.tx.on && !txBy) {
        txOptOut = false;
        setTranscript(true, by, false);
        say(`${by} turned on the transcript: what you say is written down for everyone in the call.`);
      } else if (!data.tx.on && txBy) {
        setTranscript(false, "", false);
        say(`${by} turned the transcript off.`);
      }
      return true;
    }
    if (data.rec && typeof data.rec === "object") {
      const by = String(data.rec.by || p.name).slice(0, 40);
      if (data.rec.on) {
        if (!recBy) say(`${by} started recording this call.`);
        recBy = recording ? me.name : by;
      } else if (!recording) recBy = "";
      showFlags();
      return true;
    }
    return false;
  });

  // Someone new: tell them what is on.
  hooks.open.push((id, p) => {
    if (txBy) p.send({ tx: { on: true, by: txBy } });
    if (recording) p.send({ rec: { on: true, by: me.name } });
    showFlags();
  });

  // A new person's sound joins a recording in progress.
  hooks.track.push((p, t) => {
    if (recording && t.kind === "audio") recording.wire(t);
  });

  hooks.join.push(() => {
    if (txBy) startMine();
  });

  hooks.leave.push(() => {
    if (recording) stopRecording();
    stopMine();
    txBy = recBy = "";
    showFlags();
    showCaptions();
  });

  hooks.messenger.push((m) => {
    if (m.mc === "ready") {
      link.ready = true;
      link.ask = m.ask === true;
      link.store = typeof m.store === "number" && m.store > 0 ? Math.min(m.store, 20 * 1048576) : 0;
    } else if (m.mc === "stored") {
      if (m.err) say(String(m.err).slice(0, 300));
      else if (m.what === "summary") say(m.ok ? "Claude's summary of the call is in the chat." : "Claude couldn't write a summary of the call.");
      else if (m.ok && typeof m.name === "string") say(`${m.name.slice(0, 120)} is shared in the chat.`);
    }
  });

  showFlags();

  // For automated tests only.
  window.__callExtras = {
    lines: () => lines.slice(),
    state: () => ({ tx: txBy, mine: txMine, rec: recBy, recording: !!recording, link: { ...link } }),
    hear: (text) => {
      const t = Date.now();
      addLine(me.name, text, t);
      broadcast({ cap: { text, t } });
    },
  };
})();
