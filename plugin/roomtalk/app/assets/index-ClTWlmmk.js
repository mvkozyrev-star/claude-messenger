import { Ln as a, ar as Q } from "./app-core-BD6BT6ft.js";
import { t as App } from "./app-ui-DnqbfY73.js";
import { t as SpikeApp } from "./spike-DQ895-vD.js";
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
