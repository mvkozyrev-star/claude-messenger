import { Yn as a, _r as Q } from "./app-core-DmVw-Zu8.js";
import { t as App } from "./app-ui-B8noIBkd.js";
import { t as SpikeApp } from "./spike-CtK5P-jX.js";
// src/main.tsx
function mount() {
	const spike = location.hash === "#spike";
	document.documentElement.classList.toggle("is-app", !spike);
	Q(spike ? /* @__PURE__ */ a(SpikeApp, {}) : /* @__PURE__ */ a(App, {}), document.getElementById("app"));
}
mount();
window.addEventListener("hashchange", () => {
	const el = document.getElementById("app");
	Q(null, el);
	mount();
});
