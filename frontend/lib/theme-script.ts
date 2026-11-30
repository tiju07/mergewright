/**
 * Inline script that applies the saved theme before first paint. Same code and storage key as the
 * design system's `themeInitScript`, which a server component cannot read because it lives in a
 * "use client" module (logged in docs/DESIGN_SYSTEM_REQUESTS.md).
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem("foundry-theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t)}}catch(e){}})();`;
