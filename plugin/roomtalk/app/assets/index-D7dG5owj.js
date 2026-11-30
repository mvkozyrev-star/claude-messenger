import { Un as a, dr as Q } from "./app-core-BUwoOQ_V.js";
import { t as App } from "./app-ui-ClH_WkfQ.js";
import { t as SpikeApp } from "./spike--l6H0-It.js";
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
