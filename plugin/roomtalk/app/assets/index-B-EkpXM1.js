import { Vn as a, ur as Q } from "./app-core-kYpIOM35.js";
import { t as App } from "./app-ui-Ds4ydp10.js";
import { t as SpikeApp } from "./spike-BtFa2EQ2.js";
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
