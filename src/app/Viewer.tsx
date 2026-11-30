// A picture from the chat shown large, right in the page: arrows step through
// the chat's pictures, Download saves it, Esc / × / a click outside closes it.

import { signal } from "@preact/signals";
import { useEffect, useState } from "preact/hooks";
import type { FileRef } from "./model";
import * as S from "./store";
import * as F from "./files";

export const viewing = signal<{ list: FileRef[]; i: number } | null>(null);

/** Open a picture, with the chat's other pictures one arrow away. */
export function openPicture(f: FileRef) {
  const conv = S.current.value;
  const list = conv ? S.messagesOf(conv).flatMap((m) => (m.file && !m.del && F.isPreviewable(m.file) ? [m.file] : [])) : [];
  const i = list.findIndex((x) => x.id === f.id);
  viewing.value = i < 0 ? { list: [f], i: 0 } : { list, i };
}

export function Viewer() {
  const v = viewing.value;
  const [src, setSrc] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const f = v?.list[v.i];
  const close = () => (viewing.value = null);
  const step = (d: number) => {
    const cur = viewing.value;
    if (!cur || cur.list.length < 2) return;
    viewing.value = { ...cur, i: (cur.i + d + cur.list.length) % cur.list.length };
  };
  useEffect(() => {
    if (!f) return;
    let url: string | null = null;
    let live = true;
    setSrc(null);
    setMsg("");
    F.loadFile(f).then(
      (b) => {
        if (!live) return;
        url = URL.createObjectURL(b);
        setSrc(url);
      },
      () => live && setMsg("Couldn't load the picture."),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [f?.id]);
  useEffect(() => {
    if (!v) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [!!v]);
  if (!v || !f) return null;
  const save = async () => {
    setBusy(true);
    try {
      setMsg(await F.download(f));
    } catch {
      setMsg("Couldn't load the file.");
    }
    setBusy(false);
  };
  const many = v.list.length > 1;
  return (
    <div class="viewer" role="dialog" aria-modal="true" aria-label={f.name} onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="viewer-bar">
        <span class="viewer-name" title={f.name}>
          {f.name}
          {many && <span class="viewer-count"> · {v.i + 1} of {v.list.length}</span>}
        </span>
        <button onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Download"}
        </button>
        <button class="icon viewer-x" onClick={close} aria-label="Close" title="Close (Esc)">
          ×
        </button>
      </div>
      {many && (
        <button class="viewer-nav prev" onClick={() => step(-1)} aria-label="Previous picture" title="Previous (←)">
          ‹
        </button>
      )}
      {src ? <img class="viewer-img" src={src} alt={f.name} /> : <p class="viewer-wait">{msg || "Loading…"}</p>}
      {many && (
        <button class="viewer-nav next" onClick={() => step(1)} aria-label="Next picture" title="Next (→)">
          ›
        </button>
      )}
      {src && msg && <p class="viewer-msg">{msg}</p>}
    </div>
  );
}
