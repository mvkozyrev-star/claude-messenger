import { Bn as a, ur as Q } from "./app-core-BB8VP-R_.js";
import { t as App } from "./app-ui-ByQ00vHr.js";
import { t as SpikeApp } from "./spike-BMJ6KIke.js";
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
