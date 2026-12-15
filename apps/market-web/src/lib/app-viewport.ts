/**
 * Decided 2026-12-15: the phone shell is the visible viewport, not 100vh / 100dvh.
 * On an iPhone home-screen app those units came out taller than the screen (the shell
 * then ran off the bottom and the tab labels sat under the home indicator). The head
 * script measures visualViewport before paint; this module repeats it after hydration.
 *
 * The client app keeps an identical copy of this file (safe-area.test.ts checks they match).
 */

/** Used only when iOS standalone reports no env() bottom inset. A real inset replaces it. */
export const STANDALONE_BOTTOM_FLOOR_PX = 20;

export interface ViewportRead {
  innerHeight: number;
  /** null when visualViewport is missing. */
  visualHeight: number | null;
  offsetTop: number;
}

/** visualViewport.height, or innerHeight when the visual viewport is missing. */
export function measureViewport(read: ViewportRead): { height: number; top: number } {
  const inner = read.innerHeight > 0 ? read.innerHeight : 0;
  const visual = read.visualHeight != null && read.visualHeight > 0 ? read.visualHeight : inner;
  const top = read.offsetTop > 0 ? read.offsetTop : 0;
  return { height: Math.round(visual), top: Math.round(top) };
}

/** iPhone, iPod, iPad, and iPadOS which reports itself as a Mac with a touch screen. */
export function isIosDevice(ua: string, platform: string, maxTouchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

/**
 * The ios-standalone class is iOS only. Android's home-screen app matches
 * @media (display-mode: standalone) and does not need the class. On iOS either
 * navigator.standalone or the display-mode media query is enough: some versions
 * set only one of them.
 */
export function shouldMarkIosStandalone(input: {
  ua: string;
  platform: string;
  maxTouchPoints: number;
  navigatorStandalone: boolean;
  displayModeStandalone: boolean;
}): boolean {
  if (!isIosDevice(input.ua, input.platform, input.maxTouchPoints)) return false;
  return input.navigatorStandalone || input.displayModeStandalone;
}

type StandaloneNavigator = Navigator & { standalone?: boolean };

export function applyAppViewport(win: Window = window): void {
  const vv = win.visualViewport;
  const measured = measureViewport({
    innerHeight: win.innerHeight,
    visualHeight: vv ? vv.height : null,
    offsetTop: vv ? vv.offsetTop : 0,
  });
  const root = win.document.documentElement;
  root.style.setProperty('--app-height', `${measured.height}px`);
  root.style.setProperty('--app-top', `${measured.top}px`);
  root.classList.add('has-app-height');
  const nav = win.navigator as StandaloneNavigator;
  if (
    shouldMarkIosStandalone({
      ua: nav.userAgent,
      platform: nav.platform,
      maxTouchPoints: nav.maxTouchPoints,
      navigatorStandalone: nav.standalone === true,
      displayModeStandalone: win.matchMedia?.('(display-mode: standalone)').matches === true,
    })
  )
    root.classList.add('ios-standalone');
}

/**
 * Listeners for resize, orientationchange and visualViewport resize/scroll.
 * The head script sets window.__haydarAppViewport, so this does not add a second set.
 * It always re-measures, in case hydration dropped the classes the script added.
 */
export function bindAppViewport(win: Window = window): () => void {
  applyAppViewport(win);
  const flagged = win as Window & { __haydarAppViewport?: number };
  if (flagged.__haydarAppViewport) return () => {};
  flagged.__haydarAppViewport = 1;
  const on = () => applyAppViewport(win);
  win.addEventListener('resize', on);
  win.addEventListener('orientationchange', on);
  win.visualViewport?.addEventListener('resize', on);
  win.visualViewport?.addEventListener('scroll', on);
  return () => {
    flagged.__haydarAppViewport = 0;
    win.removeEventListener('resize', on);
    win.removeEventListener('orientationchange', on);
    win.visualViewport?.removeEventListener('resize', on);
    win.visualViewport?.removeEventListener('scroll', on);
  };
}

/**
 * Runs in <head> before first paint. Plain ES5: it runs before any bundle.
 * Keep the measurement and the iOS check in step with measureViewport and
 * shouldMarkIosStandalone (app-viewport.test.ts runs this script).
 */
export const APP_VIEWPORT_BOOT = `(function(){try{
var root=document.documentElement;
function apply(){
var vv=window.visualViewport;
var inner=window.innerHeight||0;
var visual=vv&&vv.height>0?vv.height:inner;
var top=vv&&vv.offsetTop>0?vv.offsetTop:0;
root.style.setProperty('--app-height',Math.round(visual)+'px');
root.style.setProperty('--app-top',Math.round(top)+'px');
root.classList.add('has-app-height');
var ua=navigator.userAgent||'';
var ios=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
var stand=navigator.standalone===true||(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches===true);
if(ios&&stand)root.classList.add('ios-standalone');
}
apply();
window.addEventListener('resize',apply);
window.addEventListener('orientationchange',apply);
if(window.visualViewport){
window.visualViewport.addEventListener('resize',apply);
window.visualViewport.addEventListener('scroll',apply);
}
window.__haydarAppViewport=1;
}catch(e){}})();`;
