// Clic sur l'icône ou raccourci (_execute_action) : on prévient l'onglet, sans erreur hors YouTube.
chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, 'toggle').catch(() => {});
});

// À l'installation, Chrome n'ajoute rien aux onglets YouTube déjà ouverts : sans ça, il faudrait les recharger.
// Firefox le fait lui-même, son paquet n'a donc pas `scripting`.
chrome.runtime.onInstalled.addListener(async () => {
  if (!chrome.scripting) return;
  for (const tab of await chrome.tabs.query({ url: 'https://www.youtube.com/*' }))
    for (const { js, world } of chrome.runtime.getManifest().content_scripts)
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js, world }).catch(() => {}); // onglet en veille ou fermé
});
