import { Un as a, dr as Q } from "./app-core-BjiZ7YaH.js";
import { t as App } from "./app-ui-BFMgvq3J.js";
import { t as SpikeApp } from "./spike-CyzJKm3C.js";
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
