chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || message !== "etat") return false;
  chrome.runtime.sendNativeMessage("local.sylas.etat", { status: true }, (result) => {
    respond(chrome.runtime.lastError ? "Agent indisponible" : result?.state);
  });
  return true;
});
