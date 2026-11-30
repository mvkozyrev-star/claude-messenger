import { Ln as a, or as Q } from "./app-core-qlBDSIJJ.js";
import { t as App } from "./app-ui-Bw3W5SQ4.js";
import { t as SpikeApp } from "./spike-9dV-ceGv.js";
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
