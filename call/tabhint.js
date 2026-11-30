// A call link clicked in RoomTalk opens a browser tab unless Chrome's "Open supported
// links" is on for the installed app, and links from the Claude desktop app or from
// inside claude.ai may open a tab even then. Chrome's "Open in app" icon in the address
// bar moves this page into the app window without reloading it, so say where it is.
(() => {
  const mark = () => { try { localStorage.setItem("call.installed", "1"); } catch {} };
  window.addEventListener("appinstalled", mark);
  if (!matchMedia("(display-mode: browser)").matches) return mark();
  try {
    if (localStorage.getItem("call.installed") === "1") document.getElementById("tabNote").hidden = false;
  } catch {}
})();
