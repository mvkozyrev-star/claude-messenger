import { Wn as Q, xn as a } from "./app-core-KqkWDh31.js";
import { t as App } from "./app-ui-B-slHU4j.js";
import { t as SpikeApp } from "./spike-Djxb-v5L.js";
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
