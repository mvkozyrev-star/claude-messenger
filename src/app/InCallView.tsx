// The call running in this window (installed app only; see incall.ts).

import { useEffect, useRef, useState } from "preact/hooks";
import * as S from "./store";
import { askInThisCall, live, leave, toggle } from "./incall";
import { joinLink, toBrowser } from "./call";
import { Phone } from "./Phone";

function Video({ stream, muted, mirror }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    void v.play().catch(() => {});
  });
  return <video ref={ref} autoplay playsInline muted={muted} class={mirror ? "mirror" : ""} />;
}

export function InCall() {
  const l = live.value;
  const [asking, setAsking] = useState(false);
  const [q, setQ] = useState("");
  if (!l) return null;
  const c = S.convs.value[l.conv];
  const title = c ? S.convTitle(c) : "Call";
  const me = S.me.value ? S.nameOf(S.me.value.uid) : "You";
  const n = l.tiles.length;
  return (
    <div class="incall" role="dialog" aria-label={`Call in ${title}`}>
      <div class="incall-head">
        <strong><Phone /> {title}</strong>
        <span class="small">{n === 0 ? "Waiting for the others to join…" : `${n + 1} in the call`}</span>
      </div>
      {(l.recBy || l.txBy) && (
        <div class="incall-flags" role="status">
          {l.recBy && <span><span class="rec-dot" /> Recording, started by {l.recBy}</span>}
          {l.txBy && <span>📝 Transcript on, started by {l.txBy}. This window can't write down your own voice; open the call in Chrome or Edge for that.</span>}
        </div>
      )}
      <div class={`incall-grid n${Math.min(n + 1 + (l.claude ? 1 : 0), 6)}`}>
        <div class="incall-tile me">
          {l.local?.getVideoTracks().length && l.cam ? <Video stream={l.local} muted mirror /> : <div class="incall-face">{me.slice(0, 1).toUpperCase()}</div>}
          <span class="incall-name">{me} (you){l.mic ? "" : " · muted"}</span>
        </div>
        {l.tiles.map((t) => (
          <div class="incall-tile" key={t.id}>
            <Video stream={t.stream} />
            {!t.video && <div class="incall-face">{t.name.slice(0, 1).toUpperCase()}</div>}
            <span class="incall-name">
              {t.name}
              {t.state === "connecting" ? " · connecting…" : t.state === "failed" ? " · couldn't connect" : ""}
            </span>
          </div>
        ))}
        {l.claude && (
          <div class={`incall-tile claude ${l.claude.thinking ? "thinking" : ""}`}>
            <div class="incall-claude" aria-live="polite">
              <span class="incall-claude-face" aria-hidden="true">✨</span>
              {l.claude.q && <p class="small muted">{l.claude.by} asked: {l.claude.q}</p>}
              <p>{l.claude.thinking ? "Thinking…" : l.claude.a}</p>
            </div>
            <span class="incall-name">Claude · speaks only when asked</span>
          </div>
        )}
      </div>
      {l.note && <p class="incall-note small">{l.note}</p>}
      {asking && (
        <form
          class="incall-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (!q.trim()) return;
            void askInThisCall(q);
            setQ("");
            setAsking(false);
          }}
        >
          <input autoFocus maxLength={300} value={q} placeholder="Ask Claude about the call…" onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
          <button class="primary">Ask</button>
          <button type="button" onClick={() => setAsking(false)}>
            Cancel
          </button>
          <span class="small muted">{l.txBy ? "Claude reads the transcript so far." : "No transcript is on, so Claude only gets your question."} It uses your Claude usage.</span>
        </form>
      )}
      <div class="incall-bar">
        <button onClick={() => toggle("audio")} disabled={!l.local?.getAudioTracks().length} aria-pressed={!l.mic}>
          {l.mic ? "🎙 Mute" : "🔇 Unmute"}
        </button>
        <button onClick={() => toggle("video")} disabled={!l.local?.getVideoTracks().length} aria-pressed={!l.cam}>
          {l.cam ? "📷 Camera off" : "📷 Camera on"}
        </button>
        {S.canAsk() && (
          <button onClick={() => setAsking(!asking)} title="Ask Claude about the call. Everyone in the call sees the answer.">
            ✨ Ask Claude
          </button>
        )}
        <a
          class="btn"
          href={joinLink(l.secret, l.pair)}
          target="_blank"
          rel="noopener"
          title="Leave here and open the call in your browser, where you can also record it and turn on the transcript"
          onClick={() => toBrowser(l.secret)}
        >
          Open in browser
        </a>
        <button class="danger" onClick={() => leave(l.pair, true)} title={l.pair ? "Ends the call for both of you" : "Takes you out; the call carries on for the others"}>
          {l.pair ? "End call" : "Leave"}
        </button>
      </div>
    </div>
  );
}
