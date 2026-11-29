window.__renderError = null;
window.addEventListener('error', function (e) { window.__renderError = (e.message || '') + ' ' + (e.filename || '') + ':' + (e.lineno || 0); });
window.addEventListener('unhandledrejection', function (e) { window.__renderError = 'rejection: ' + ((e.reason && e.reason.message) || e.reason); });
window.__probe = async function () {
document.documentElement.style.background = '#d8dde3';
const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
const nodes = Array.from(document.querySelectorAll('.time-node')).map((n) => {
    const r = n.getBoundingClientRect();
    const t = n.querySelector('.time');
    const nm = n.querySelector('.name');
    const tr = t.getBoundingClientRect();
    const nr = nm.getBoundingClientRect();
    return {
        cls: n.className, x: Math.round(r.x), right: Math.round(r.right), w: Math.round(r.width),
        time: t.textContent, name: nm.textContent,
        timeRect: [Math.round(tr.x), Math.round(tr.right)],
        nameRect: [Math.round(nr.x), Math.round(nr.right)],
        nameScroll: nm.scrollWidth, nameClient: nm.clientWidth
    };
});
return {
    viewport: [window.innerWidth, window.innerHeight],
    renderError: window.__renderError || null,
    main: rect('#view-main'),
    content: rect('.widget-content'),
    timeline: rect('#timeline'),
    weather: rect('#weather'),
    controls: rect('.window-controls'),
    icons: Array.from(document.querySelectorAll('.window-controls .icon-btn')).map((b) => { const r = b.getBoundingClientRect(); return [b.id, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }),
    refreshHint: rect('.refresh-hint'),
    settingsPanelHidden: document.getElementById('settings-panel')?.hidden,
    nodes
};

};