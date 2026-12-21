// Monde isolé → monde de la page : seul ce script reçoit les messages de l'extension.
// Un onglet qui charge pendant l'installation le reçoit deux fois : un second relais refermerait la barre aussitôt ouverte.
// Après une mise à jour, l'ancien relais n'a plus d'`id` et ne répond plus : le nouveau prend sa place.
if (!globalThis.trouvailleRuntime?.id) {
  globalThis.trouvailleRuntime = chrome.runtime;
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg === 'toggle') dispatchEvent(new CustomEvent('trouvaille:toggle'));
  });
}
