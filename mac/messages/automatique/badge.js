(() => {
  const box = document.createElement("aside");
  const shadow = box.attachShadow({ mode: "closed" });
  const button = document.createElement("button");
  button.title = "Réduire ou déployer l’état de la relève locale";
  button.style.cssText =
    "position:fixed;bottom:14px;right:14px;z-index:2147483646;border:1px solid #c6d6d4;border-radius:22px;min-height:44px;min-width:44px;background:white;color:#183532;box-shadow:0 3px 16px #13293622;padding:0 15px;font:600 13px system-ui;cursor:pointer";
  shadow.append(button);
  document.body.append(box);
  let small = false,
    state = "Vérification…";
  function show() {
    const match = state.match(/^(\d+)\/(\d+) comptes/);
    const good = match && match[1] === match[2] && Number(match[1]) > 0;
    button.style.color = good ? "#096449" : "#834809";
    button.textContent = small ? (good ? "✓" : "?") : "Beeper · " + state;
    button.setAttribute("aria-label", "Beeper · " + state + " · Réduire ou déployer");
  }
  button.onclick = () => {
    small = !small;
    show();
  };
  async function poll() {
    if (document.hidden) return;
    try {
      state = (await chrome.runtime.sendMessage("etat")) || "Indisponible";
    } catch {
      state = "Actualiser la page";
    }
    show();
  }
  document.addEventListener("visibilitychange", poll);
  show();
  poll();
  setInterval(poll, 60000);
})();
