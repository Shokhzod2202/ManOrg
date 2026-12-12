/**
 * A plain module (not a client one), so the root layout can put the script in the page head.
 * See src/lib/install.ts for the Install button.
 */

/** Fired on window when the install event arrives, is used, or the app is installed. */
export const INSTALL_EVENT = 'haydar:install';

/**
 * Runs in the page head before the app loads: keeps the install event (and stops Chrome's own
 * mini bar, since the app shows its own button) and registers the service worker.
 */
export function installHeadScript(base: string): string {
  return `(function(){try{
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__haydarInstall=e;window.dispatchEvent(new Event('${INSTALL_EVENT}'));});
window.addEventListener('appinstalled',function(){window.__haydarInstall=null;window.__haydarInstalled=true;window.dispatchEvent(new Event('${INSTALL_EVENT}'));});
if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register(${JSON.stringify(`${base}/sw.js`)},{scope:${JSON.stringify(`${base}/`)}}).catch(function(){});});}
}catch(_){}})();`;
}
