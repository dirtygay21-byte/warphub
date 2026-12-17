// Only the APK has this local document. Browser installs keep their service worker.
export const androidShell = typeof location !== 'undefined' && location.pathname === '/offline/android.html';
