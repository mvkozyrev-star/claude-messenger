import { Un as a, dr as Q } from "./app-core-1JSASVOQ.js";
import { t as App } from "./app-ui--3avQfJr.js";
import { t as SpikeApp } from "./spike-B9SPd2si.js";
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
