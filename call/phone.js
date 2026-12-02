// Small fixes for phones on the call page.
"use strict";
(() => {
  // Phones and tablets can't share their screen from a browser: hide that button
  // instead of showing an error after a tap.
  const md = navigator.mediaDevices;
  const screen = document.getElementById("screen");
  if (screen && !(md && typeof md.getDisplayMedia === "function")) screen.hidden = true;
})();
