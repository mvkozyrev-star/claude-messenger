import { Bn as a, lr as Q } from "./app-core-BFrS30rA.js";
import { t as App } from "./app-ui-i9zi_PAD.js";
import { t as SpikeApp } from "./spike-3hzcS99M.js";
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
