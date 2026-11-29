import { Wn as Q, xn as a } from "./app-core-DlUHTXZX.js";
import { t as App } from "./app-ui-BPJZVBdM.js";
import { t as SpikeApp } from "./spike-qK6b8Ygg.js";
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
