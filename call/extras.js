// Call extras: a live transcript, Claude as a quiet participant, and recording.
//
// Transcript. Anyone can turn it on for the call. Each person's browser then
// writes down their own voice (the browser's speech recognition: Chrome and Edge
// send the sound to their speech service for this) and passes each finished line
// to everyone over the call's data channels. Everyone sees a notice while it is
// on and can stop writing down their own voice. Nothing is stored unless a
// recording is shared in the chat.
//
// Claude. Claude only knows the call through its transcript and says nothing
// until someone presses Ask Claude. The question goes to that person's RoomTalk
// tab (the one that opened this call), which asks Claude with their own Claude
// usage and hands the answer back. The answer shows on Claude's tile for
// everyone in the call and can be read aloud.
//
// A call page opened from the Claude desktop app has no RoomTalk tab behind it
// (the app opens links in the default browser). Claude still joins there when
// the call link says the chat has Claude ("&c=1"), and its person can ask
// through someone in the call whose page does have RoomTalk behind it: the
// question travels over the data channel, that person's RoomTalk asks Claude
// with that person's Claude usage, and the answer goes to everyone. Whoever
// lends their RoomTalk this way sees a notice and can turn it off.
//
// Recording. The person who starts it picks video (this call's tab, as they see
// it) or sound only, and where it goes: saved on their computer, or shared in the
// chat through their RoomTalk tab, where it is stored in Claude like any shared
// file (in parts when it outgrows one file). Everyone in the call sees that it is
// recording and who started it.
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
  /** What this page's RoomTalk tab can do for the call, from its "ready". */
  const link = { ask: false, store: 0, claude: false, ready: false };
  /** The call's transcript: {who, text, t}. Claude's answers are in it too. */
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
  const others = () => [...peers.values()].filter((p) => p.open).map((p) => p.name || "Guest");
  const linked = () => link.ready && !!messenger && !messenger.closed;
  /** The call link says the chat has Claude. */
  const claudeFlag = /(?:^#|&)c=1(?:&|$)/.test(location.hash);
  /** I can ask Claude myself, through my own RoomTalk. */
  const canAskSelf = () => linked() && link.ask;
  /** Others may ask through my RoomTalk (my Claude usage); mine to turn off. */
  let lend = true;
  const hosting = () => canAskSelf() && lend && !!claudeTile;
  /** Someone in the call who lends their RoomTalk for questions, if any. */
  const hostPeer = () => [...peers.entries()].find(([, p]) => p.open && p.claudeHost) || null;
  let saidHost = null;
  /** Tell the others whether questions can go through me, when that changes. */
  function tellHost() {
    const h = hosting();
    if (h !== saidHost) {
      saidHost = h;
      broadcast({ claude: { host: h } });
    }
    showFlags();
  }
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
        `📝 Transcript on, ${txBy === "Claude" ? "because Claude is in the call" : `started by ${esc(txBy)}`}. ${txMine ? "Your words are written down for everyone in the call." : txOptOut ? "Your own voice isn't written down." : SR ? (micOn() ? "" : "Your microphone is off, so nothing of yours is written down.") : "This browser can't write down your voice (Chrome or Edge can); you still see the others'."}`,
      );
    const lending = claudeTile && canAskSelf() && peers.size > 0;
    if (lending) parts.push(lend ? "✨ Others in the call can ask Claude through your RoomTalk; their questions use your Claude usage." : "✨ Only your own questions go to Claude through your RoomTalk.");
    flags.innerHTML = parts.map((p) => `<span>${p}</span>`).join("");
    if (lending) {
      const b = document.createElement("button");
      b.className = "link";
      b.textContent = lend ? "Only my questions" : "Let the others ask too";
      b.onclick = () => {
        lend = !lend;
        tellHost();
      };
      flags.lastElementChild.append(" ", b);
    }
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
    const last = lines.filter((l) => l.who !== "Claude").slice(-2);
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
  let speaking = false; // Claude is being read aloud here: don't write that down as my words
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
      if (!micOn() || speaking) {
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
          if (voiceAsk) {
            // Said after pressing the microphone in Ask Claude: this is the question.
            setVoiceAsk(false);
            ask(text);
            continue;
          }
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

  // ---- Claude's tile ------------------------------------------------------------------

  let claudeTile = null;
  let readAloud = (() => {
    try {
      return localStorage.getItem("call.claudeAloud") !== "0";
    } catch {
      return true;
    }
  })();
  function showClaude() {
    if (claudeTile) return claudeTile;
    const el = document.createElement("div");
    el.className = "tile claude";
    el.innerHTML = `<div class="claude-face" aria-hidden="true">✨</div><div class="claude-say" aria-live="polite"></div><span class="label">Claude · speaks only when asked</span>`;
    const b = document.createElement("button");
    b.className = "claude-aloud";
    const showAloud = () => {
      b.textContent = readAloud ? "🔊" : "🔈";
      b.title = readAloud ? "Claude's answers are read aloud here. Click to only show them." : "Claude's answers only show here. Click to have them read aloud.";
    };
    showAloud();
    b.onclick = () => {
      readAloud = !readAloud;
      try {
        localStorage.setItem("call.claudeAloud", readAloud ? "1" : "0");
      } catch {}
      if (!readAloud && window.speechSynthesis) speechSynthesis.cancel();
      showAloud();
    };
    el.append(b);
    $("tiles").append(el);
    claudeTile = { el, say: el.querySelector(".claude-say") };
    // Claude follows the call through its transcript, so Claude joining turns it on for everyone.
    if (!txBy && me.joined) {
      txOptOut = false;
      setTranscript(true, "Claude", true);
      say("Claude joined the call, so the transcript is on: what everyone says is written down, and Claude reads it when asked.");
    }
    $("askBtn").textContent = "✨ Ask Claude";
    setTimeout(() => (tellHost(), refreshAsk()));
    return claudeTile;
  }
  function claudeSays(text, sub) {
    const t = showClaude();
    t.say.textContent = "";
    if (sub) {
      const q = document.createElement("p");
      q.className = "claude-q";
      q.textContent = sub;
      t.say.append(q);
    }
    const a = document.createElement("p");
    a.textContent = text;
    t.say.append(a);
    t.el.classList.remove("thinking");
  }
  function speak(text) {
    if (!readAloud || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function") return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.slice(0, 1500));
    u.rate = 1.05;
    speaking = true;
    claudeTile && claudeTile.el.classList.add("speaking");
    u.onend = u.onerror = () => {
      speaking = false;
      claudeTile && claudeTile.el.classList.remove("speaking");
    };
    speechSynthesis.speak(u);
  }
  function answered(q, a, by) {
    addLine(by, `(to Claude) ${q}`);
    addLine("Claude", a);
    claudeSays(a, `${by} asked: ${q}`);
    speak(a);
  }

  // ---- Ask Claude ---------------------------------------------------------------------

  const asks = new Map(); // id -> {q, by, peer}: questions waiting for an answer (peer: who to tell when it fails)
  let voiceAsk = false;
  function setVoiceAsk(on) {
    voiceAsk = on;
    $("askVoice").setAttribute("aria-pressed", String(on));
    $("askVoice").textContent = on ? "🎙 Listening: say your question" : "🎙 Ask by voice";
  }
  function refreshAsk() {
    const host = hostPeer();
    const ok = canAskSelf() || !!host;
    $("askBtn").disabled = !ok;
    $("askBtn").title = canAskSelf()
      ? "Ask Claude about the call. Claude knows it only from the transcript, and uses your Claude usage. Everyone in the call sees the answer."
      : host
        ? `Ask Claude about the call. Your question goes through ${host[1].name}'s RoomTalk and uses their Claude usage. Everyone in the call sees the answer.`
        : linked()
          ? "Claude isn't available in your RoomTalk view (it may need permission in the page's Permissions menu)."
          : "This call page has no RoomTalk behind it (it was opened from the Claude desktop app, or outside RoomTalk), so it can't reach Claude. Once someone joins from RoomTalk open in Chrome or Edge, everyone can ask Claude through them. To talk to Claude yourself, use Talk to Claude in RoomTalk.";
    $("rec").title = "Record this call. Everyone in the call sees that it's recording.";
  }
  setInterval(() => me.joined && (tellHost(), refreshAsk()), 3000);
  $("askBtn").onclick = () => {
    if ($("askBtn").disabled) return;
    if (!claudeTile) {
      // First press: Claude joins the call (and the transcript starts); it still says nothing until asked.
      showClaude();
      broadcast({ claude: { here: true } });
    }
    $("recForm").hidden = true;
    $("askForm").hidden = !$("askForm").hidden;
    $("askNote").textContent = txBy ? "Claude gets the whole transcript of the call so far, and your question." : "The transcript was turned off, so Claude gets only what was written down before. Turn 📝 Transcript back on so Claude can follow the call.";
    $("askVoice").hidden = !txMine;
    setVoiceAsk(false);
    if (!$("askForm").hidden) $("askQ").focus();
  };
  $("askCancel").onclick = () => {
    setVoiceAsk(false);
    $("askForm").hidden = true;
  };
  $("askVoice").onclick = () => setVoiceAsk(!voiceAsk);
  $("askForm").onsubmit = (e) => {
    e.preventDefault();
    ask($("askQ").value);
  };

  /** Send Claude through my own RoomTalk: my question, or one passed on from someone in the call. */
  async function askRoomTalk(id, q, by, peer) {
    asks.set(id, { q, by, peer });
    const sent = toMessenger({ mc: "ask", tag: await tagNow(), id, q, ...(peer ? { asker: by } : {}), people: [me.name, ...others()], lines: lines.filter((l) => l.who !== "RoomTalk") });
    if (!sent) asks.delete(id);
    return sent;
  }

  async function ask(text) {
    const q = String(text).trim().slice(0, 300);
    if (!q) return;
    $("askQ").value = "";
    $("askForm").hidden = true;
    setVoiceAsk(false);
    const t = showClaude();
    t.el.classList.add("thinking");
    t.say.textContent = `${me.name} asked: ${q}\nThinking…`;
    broadcast({ claude: { thinking: true, q, by: me.name } });
    if (canAskSelf()) {
      if (!(await askRoomTalk(nextId(), q, me.name, null))) {
        claudeSays("I can't be asked from here: the RoomTalk tab that opened this call is closed.");
        broadcast({ claude: { cancel: true } });
      }
      return;
    }
    const host = hostPeer();
    if (!host) {
      claudeSays("Nobody in the call can reach me right now: it takes someone who joined from RoomTalk in Chrome or Edge.");
      return void broadcast({ claude: { cancel: true } });
    }
    // Through someone else's RoomTalk; the answer comes back to everyone the usual way.
    host[1].send({ claude: { ask: { id: nextId(), q } } });
    setTimeout(() => claudeTile && claudeTile.el.classList.contains("thinking") && claudeSays("No answer came back. Try again."), 60_000);
  }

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
    $("askForm").hidden = true;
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
    if (data.claude && typeof data.claude === "object") {
      const c = data.claude;
      const by = String(c.by || p.name).slice(0, 40);
      if (typeof c.host === "boolean") {
        p.claudeHost = c.host;
        refreshAsk();
      } else if (c.ask && typeof c.ask === "object" && typeof c.ask.q === "string") {
        // Someone whose page has no RoomTalk behind it asks through mine.
        const q = c.ask.q.trim().slice(0, 300);
        const busy = [...asks.values()].filter((a) => a.peer).length >= 2;
        if (!q || !hosting() || busy) p.send({ claude: { failed: busy ? "Claude is busy with other questions. Try again in a moment." : "That person's RoomTalk can't ask Claude for others right now." } });
        else
          void askRoomTalk(nextId(), q, p.name, id).then((sent) => {
            if (!sent) p.send({ claude: { failed: "That person's RoomTalk isn't reachable any more." } });
          });
      } else if (typeof c.failed === "string") claudeSays(`Couldn't answer: ${c.failed.slice(0, 300)}`);
      else if (c.here) showClaude();
      else if (c.thinking && typeof c.q === "string") {
        const t = showClaude();
        t.el.classList.add("thinking");
        t.say.textContent = `${by} asked: ${c.q.slice(0, 300)}\nThinking…`;
      } else if (c.cancel) claudeTile && claudeTile.el.classList.remove("thinking");
      else if (typeof c.q === "string" && typeof c.a === "string") answered(c.q.slice(0, 300), c.a.slice(0, 2000), by);
      return true;
    }
    return false;
  });

  // Someone new: tell them what is on.
  hooks.open.push((id, p) => {
    if (txBy) p.send({ tx: { on: true, by: txBy } });
    if (recording) p.send({ rec: { on: true, by: me.name } });
    if (claudeTile) p.send({ claude: { here: true } });
    if (hosting()) p.send({ claude: { host: true } });
    showFlags();
  });

  // A new person's sound joins a recording in progress.
  hooks.track.push((p, t) => {
    if (recording && t.kind === "audio") recording.wire(t);
  });

  hooks.join.push(() => {
    refreshAsk();
    if (txBy) startMine();
    if (link.claude || claudeFlag) {
      showClaude();
      broadcast({ claude: { here: true } });
    }
  });

  hooks.leave.push(() => {
    if (recording) stopRecording();
    stopMine();
    txBy = recBy = "";
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (claudeTile) claudeTile.el.remove();
    claudeTile = null;
    saidHost = null;
    asks.clear();
    setVoiceAsk(false);
    $("askForm").hidden = true;
    $("askBtn").textContent = "✨ Add Claude";
    showFlags();
    showCaptions();
  });

  hooks.messenger.push((m) => {
    if (m.mc === "ready") {
      link.ready = true;
      link.ask = m.ask === true;
      link.claude = m.claude === true;
      link.store = typeof m.store === "number" && m.store > 0 ? Math.min(m.store, 20 * 1048576) : 0;
      if (link.claude && me.joined && !claudeTile) {
        showClaude();
        broadcast({ claude: { here: true } });
      }
      refreshAsk();
      tellHost();
    } else if (m.mc === "answer" && typeof m.id === "string" && asks.has(m.id)) {
      const { q, by, peer } = asks.get(m.id);
      asks.delete(m.id);
      if (typeof m.text === "string" && m.text.trim()) {
        const a = m.text.trim().slice(0, 2000);
        answered(q, a, by);
        broadcast({ claude: { q, a, by } });
      } else {
        const why = String(m.err || "no answer").slice(0, 300);
        const asker = peer && peers.get(peer);
        if (asker) asker.send({ claude: { failed: why } });
        else if (!peer) claudeSays(`Couldn't answer: ${why}`);
        broadcast({ claude: { cancel: true } });
      }
    } else if (m.mc === "stored") {
      if (m.err) say(String(m.err).slice(0, 300));
      else if (m.what === "summary") say(m.ok ? "Claude's summary of the call is in the chat." : "Claude couldn't write a summary of the call.");
      else if (m.ok && typeof m.name === "string") say(`${m.name.slice(0, 120)} is shared in the chat.`);
    }
  });

  refreshAsk();
  showFlags();

  // For automated tests only.
  window.__callExtras = {
    lines: () => lines.slice(),
    state: () => ({ tx: txBy, mine: txMine, rec: recBy, recording: !!recording, claude: !!claudeTile, link: { ...link }, hosting: hosting(), host: (hostPeer() || [])[0] || null }),
    ask: (q) => ask(q),
    hear: (text) => {
      const t = Date.now();
      addLine(me.name, text, t);
      broadcast({ cap: { text, t } });
    },
  };
})();
