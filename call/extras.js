// Call extras: a live transcript and recording.
//
// Transcript. Anyone can turn it on for the call. Each person's browser then
// writes down their own voice (the browser's speech recognition: Chrome and Edge
// send the sound to their speech service for this) and passes each finished line
// to everyone over the call's data channels. Everyone sees a notice while it is
// on and can stop writing down their own voice. Nothing is stored unless a
// recording keeps the transcript.
//
// Recording. The person who starts it picks video or sound only. Video is drawn
// from everyone's camera (or shared screen) into one 1280x720 picture with names,
// without the page's buttons and notices, at 30 frames a second; nothing has to be
// picked. Sound is everyone's voice mixed into one track. The file, and the
// transcript if one was kept, are saved on their computer, with its length written
// in so players can show it and jump around. Everyone in the call sees that it is
// recording and who started it.
//
// Both work the same wherever the call page was opened from (RoomTalk in a
// browser, or the Claude desktop app): nothing here needs RoomTalk behind the
// page, and Claude has no part in calls.
//
// Uses call.js's own state (me, peers, $, notice), as the two
// files share one page, and hooks into it by wrapping a few of its top-level
// functions, so call.js itself stays as it is.
"use strict";

/** Hooks into call.js. direct(id, p, data) returns true when it took a data channel message. */
const hooks = { direct: [], open: [], track: [], mine: [], leave: [], join: [] };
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
  const origGot = gotMyTrack;
  gotMyTrack = function (track) {
    origGot(track);
    runHooks("mine", track);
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
})();

(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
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
    if (!window.MediaRecorder) $("recNote").textContent = "This browser can't record.";
    if (!HTMLCanvasElement.prototype.captureStream) {
      $("recAudio").checked = true;
      $("recVideo").disabled = true;
    }
  };
  $("recCancel").onclick = () => ($("recForm").hidden = true);
  $("recForm").onsubmit = (e) => {
    e.preventDefault();
    void startRecording({
      kind: $("recVideo").checked ? "video" : "audio",
      transcript: $("recTx").checked,
    });
  };

  async function startRecording(opts) {
    if (!window.MediaRecorder) return void ($("recNote").textContent = "This browser can't record.");
    const type = pickType(opts.kind);
    if (!type) return void ($("recNote").textContent = "This browser can't record this kind of file.");
    let display = null;
    if (opts.kind === "video") {
      try {
        display = composer();
      } catch (err) {
        console.warn("recording video", err);
        $("recNote").textContent = "This browser can't record video of the call; try Sound only.";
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
      startedAt: Date.now(),
      title: `RoomTalk call ${STAMP()}`,
      mr: null,
    };
    recording = r;
    if (opts.transcript && !txBy) setTranscript(true, me.name, true);
    $("recForm").hidden = true;
    $("recNote").textContent = "";
    recBy = me.name;
    broadcast({ rec: { on: true, by: me.name } });
    showFlags();
    record(r);
  }

  function record(r) {
    const mr = new MediaRecorder(r.stream, {
      mimeType: r.type,
      audioBitsPerSecond: 128_000,
      ...(r.opts.kind === "video" ? { videoBitsPerSecond: 4_000_000 } : {}),
    });
    const chunks = [];
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    mr.onstop = async () => {
      const blob = new Blob(chunks, { type: r.type.split(";")[0] });
      finish(r, await webmWithDuration(blob, (r.stoppedAt || Date.now()) - r.recStart).catch(() => blob));
    };
    mr.start(1000);
    r.recStart = Date.now();
    r.mr = mr;
  }

  function stopRecording() {
    const r = recording;
    if (!r) return;
    recording = null;
    r.stoppedAt = Date.now();
    if (r.mr && r.mr.state !== "inactive") r.mr.stop();
    if (r.display) setTimeout(() => r.display.stop(), 500); // after the recorder has its last frames
    setTimeout(() => r.ctx.close().catch(() => {}), 3000);
    recBy = "";
    broadcast({ rec: { on: false, by: me.name } });
    showFlags();
  }

  // ---- the picture of the call ---------------------------------------------------------

  const REC_W = 1280;
  const REC_H = 720;
  const REC_FPS = 30;

  /**
   * Draws everyone's tile into one picture, REC_FPS times a second, for the recording.
   * Returns { getVideoTracks(), stop() }. A worker's timer drives it, because a page's
   * own timers slow down to once a second when its tab is in the background.
   */
  function composer() {
    const canvas = document.createElement("canvas");
    canvas.width = REC_W;
    canvas.height = REC_H;
    const g = canvas.getContext("2d", { alpha: false });
    const stream = canvas.captureStream(REC_FPS);
    let worker = null;
    let timer = null;
    const tick = () => {
      try {
        draw(g);
      } catch (err) {
        console.warn("recording frame", err);
      }
    };
    try {
      const src = `const t = setInterval(() => postMessage(0), ${Math.round(1000 / REC_FPS)}); onmessage = () => clearInterval(t);`;
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = tick;
    } catch {
      timer = setInterval(tick, Math.round(1000 / REC_FPS));
    }
    tick();
    return {
      getVideoTracks: () => stream.getVideoTracks(),
      stop() {
        if (worker) worker.terminate();
        if (timer) clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
      },
    };
  }

  /** Columns and rows for n tiles that make the biggest 16:9 tiles in the picture. */
  function gridFor(n, W, H, gap) {
    let best = { cols: 1, rows: 1, w: 0, h: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      let w = (W - gap * (cols + 1)) / cols;
      let h = (H - gap * (rows + 1)) / rows;
      if (w / h > 16 / 9) w = (h * 16) / 9;
      else h = (w * 9) / 16;
      if (w * h > best.w * best.h) best = { cols, rows, w, h };
    }
    return best;
  }

  function picReady(el) {
    const img = el.querySelector("img.pic");
    return !!(img && !img.hidden && img.complete && img.naturalWidth);
  }

  function hasPicture(el, v) {
    if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return false;
    if (el.classList.contains("me")) {
      if (me.screen) return true;
      return !!(me.stream && me.stream.getVideoTracks().some((t) => t.enabled && t.readyState === "live"));
    }
    const st = el.querySelector(".state");
    return !(st && st.textContent.trim());
  }

  function draw(g) {
    const W = REC_W;
    const H = REC_H;
    const gap = 8;
    g.fillStyle = "#0b1114";
    g.fillRect(0, 0, W, H);
    const tiles = [...document.querySelectorAll("#tiles .tile")];
    if (!tiles.length) return;
    const { cols, rows, w, h } = gridFor(tiles.length, W, H, gap);
    const top = (H - rows * h - (rows - 1) * gap) / 2;
    tiles.forEach((el, i) => {
      const row = Math.floor(i / cols);
      // The last row, if shorter, is centred.
      const inRow = row === rows - 1 ? tiles.length - row * cols : cols;
      const left = (W - inRow * w - (inRow - 1) * gap) / 2;
      const x = left + (i % cols) * (w + gap);
      const y = top + row * (h + gap);
      const v = el.querySelector("video");
      const name = ((el.querySelector(".label") || {}).textContent || "").replace(/ \(you\)$/, "");
      g.save();
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, h, 10);
      else g.rect(x, y, w, h);
      g.clip();
      g.fillStyle = "#1b2428";
      g.fillRect(x, y, w, h);
      if (hasPicture(el, v)) {
        const vr = v.videoWidth / v.videoHeight;
        const tr = w / h;
        // A camera fills its tile; a shared screen or an upright phone is shown whole.
        const cover = Math.abs(Math.log(vr / tr)) < 0.25;
        let dw = w;
        let dh = h;
        if (cover ? vr > tr : vr < tr) dw = h * vr;
        else dh = w / vr;
        g.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      } else if (picReady(el)) {
        // Their profile picture, as on screen.
        const r = Math.min(w, h) * 0.18;
        g.save();
        g.beginPath();
        g.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
        g.clip();
        g.drawImage(el.querySelector("img.pic"), x + w / 2 - r, y + h / 2 - r, r * 2, r * 2);
        g.restore();
      } else {
        const r = Math.min(w, h) * 0.16;
        g.fillStyle = "#1f6a8a";
        g.beginPath();
        g.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#fff";
        g.font = `600 ${Math.round(r * 0.8)}px system-ui, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join("") || "?";
        g.fillText(initials, x + w / 2, y + h / 2);
      }
      if (name) {
        const fs = Math.max(13, Math.round(h * 0.055));
        g.font = `${fs}px system-ui, sans-serif`;
        g.textAlign = "left";
        g.textBaseline = "middle";
        const tw = g.measureText(name).width;
        g.fillStyle = "rgba(0,0,0,.55)";
        g.fillRect(x + 8, y + h - fs * 1.6 - 8, tw + fs, fs * 1.6);
        g.fillStyle = "#fff";
        g.fillText(name, x + 8 + fs / 2, y + h - fs * 0.8 - 8);
      }
      g.restore();
    });
  }

  /**
   * A browser's recorder doesn't write the file's length, so players show no length
   * and can't jump around. This writes it into the file's Info part.
   */
  async function webmWithDuration(blob, ms) {
    if (!(ms > 0)) return blob;
    const head = new Uint8Array(await blob.slice(0, 8192).arrayBuffer());
    const vint = (p) => {
      const b = head[p];
      let len = 1;
      while (len <= 8 && !(b & (0x80 >> (len - 1)))) len++;
      if (len > 8 || p + len > head.length) return null;
      let value = b & ((0x80 >> (len - 1)) - 1);
      let all = value === (0x80 >> (len - 1)) - 1;
      for (let i = 1; i < len; i++) {
        value = value * 256 + head[p + i];
        if (head[p + i] !== 0xff) all = false;
      }
      return { value, len, unknown: all };
    };
    const idLen = (p) => {
      const b = head[p];
      return b & 0x80 ? 1 : b & 0x40 ? 2 : b & 0x20 ? 3 : b & 0x10 ? 4 : 0;
    };
    let at = -1;
    for (let i = 0; i + 4 < head.length; i++)
      if (head[i] === 0x15 && head[i + 1] === 0x49 && head[i + 2] === 0xa9 && head[i + 3] === 0x66) {
        at = i;
        break;
      }
    if (at < 0) return blob;
    const size = vint(at + 4);
    if (!size || size.unknown) return blob;
    const start = at + 4 + size.len;
    const end = start + size.value;
    if (end > head.length) return blob;
    let scale = 1_000_000;
    for (let p = start; p < end; ) {
      const il = idLen(p);
      if (!il) return blob;
      const id = head.slice(p, p + il).reduce((a, b) => a * 256 + b, 0);
      const s = vint(p + il);
      if (!s) return blob;
      const body = p + il + s.len;
      if (id === 0x4489) return blob; // it already has one
      if (id === 0x2ad7b1) scale = head.slice(body, body + s.value).reduce((a, b) => a * 256 + b, 0) || scale;
      p = body + s.value;
    }
    const dur = new Uint8Array(11);
    dur.set([0x44, 0x89, 0x88]);
    new DataView(dur.buffer).setFloat64(3, (ms * 1_000_000) / scale);
    const newSize = size.value + dur.length;
    const sizeBytes = new Uint8Array(8);
    sizeBytes[0] = 0x01;
    for (let i = 7, v = newSize; i > 0; i--, v = Math.floor(v / 256)) sizeBytes[i] = v % 256;
    return new Blob([head.slice(0, at + 4), sizeBytes, head.slice(start, end), dur, blob.slice(end)], { type: blob.type });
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

  /** The recording, and its transcript if one was kept, saved on this computer. */
  function finish(r, blob) {
    if (blob.size > 0) saveHere(`${r.title}.webm`, blob);
    const said = r.opts.transcript ? lines.filter((l) => l.t >= r.startedAt) : [];
    if (!said.length) return;
    const text = [`${r.title}, transcript`, "", ...said.map((l) => `[${new Date(l.t).toTimeString().slice(0, 8)}] ${l.who}: ${l.text}`)].join("\n") + "\n";
    saveHere(`${r.title} transcript.txt`, new Blob([text], { type: "text/plain" }));
  }

  // ---- talking to the others -----------------------------------------------------------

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

  // My microphone, turned on after the recording started, joins it too.
  hooks.mine.push((t) => {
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

  showFlags();

  // For automated tests only.
  window.__callExtras = {
    lines: () => lines.slice(),
    state: () => ({ tx: txBy, mine: txMine, rec: recBy, recording: !!recording }),
    webmWithDuration,
    gridFor,
    hear: (text) => {
      const t = Date.now();
      addLine(me.name, text, t);
      broadcast({ cap: { text, t } });
    },
  };
})();
