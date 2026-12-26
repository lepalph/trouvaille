// Avant l'affichage, pour que la page arrive directement avec le bon système.
const OS = /Mac/.test(navigator.userAgent) ? 'mac' : /Linux|X11|CrOS/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent) ? 'linux' : 'windows';
document.documentElement.dataset.os = OS;
