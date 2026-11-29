import { render } from "preact";
import { App } from "./app/App";
import { SpikeApp } from "./spike/SpikeApp";
import "./styles.css";
import "./app/app.css";

// The M0 test bench stays reachable at #spike; everything else is the messenger.
function mount() {
  const spike = location.hash === "#spike";
  document.documentElement.classList.toggle("is-app", !spike);
  render(spike ? <SpikeApp /> : <App />, document.getElementById("app")!);
}

mount();
window.addEventListener("hashchange", () => {
  const el = document.getElementById("app")!;
  render(null, el);
  mount();
});
