// Se inyecta en cada correo mostrado: pinta sus etiquetas de Gmail en una
// franja sobre el cuerpo del mensaje.
(() => {
  const BAR_ID = "thunder-tags-bar";

  async function render() {
    let res;
    try {
      res = await browser.runtime.sendMessage({ cmd: "displayedLabels" });
    } catch {
      return;
    }
    document.getElementById(BAR_ID)?.remove();
    const labels = res?.labels || [];
    if (!labels.length || !document.body) return;

    const bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.setAttribute("style", [
      "all: initial",
      "display: flex",
      "flex-wrap: wrap",
      "gap: 6px",
      "margin: 0 0 12px",
      "font: 12px/1.5 system-ui, sans-serif",
    ].join(";"));
    for (const label of labels) {
      const chip = document.createElement("span");
      chip.textContent = label.name;
      chip.setAttribute("style", [
        "padding: 1px 9px",
        "border-radius: 10px",
        "white-space: nowrap",
        `background: ${label.color?.backgroundColor || "#e3e5ea"}`,
        `color: ${label.color?.textColor || "#2b2d33"}`,
      ].join(";"));
      bar.append(chip);
    }
    const style = document.createElement("style");
    style.textContent = `@media print { #${BAR_ID} { display: none !important; } }`;
    bar.append(style);
    document.body.prepend(bar);
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.cmd === "labelsChanged") render();
  });
  render();
})();
