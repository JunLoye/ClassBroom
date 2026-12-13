const Dialog = (() => {
    const state = {
        mask: null,
        resolveCurrent: null,
        dismissible: true
    };

    function ensure() {
        if (state.mask) return state.mask;
        state.mask = document.getElementById('app-dialog');
        return state.mask;
    }

    function iconSvg(type) {
        const icons = {
            info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>',
            warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
            danger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/></svg>'
        };
        return icons[type] || icons.info;
    }

    function show({ title = '提示', message = '', html = '', type = 'info', wide = false, buttons = [{ text: '知道了', value: true, primary: true }], dismissible = true } = {}) {
        const mask = ensure();
        if (!mask) return Promise.resolve(null);
        state.dismissible = dismissible !== false;
        if (state.resolveCurrent) {
            state.resolveCurrent(null);
            state.resolveCurrent = null;
        }
        const titleEl = document.getElementById('app-dialog-title');
        const bodyEl = document.getElementById('app-dialog-body');
        const iconEl = document.getElementById('app-dialog-icon');
        const footerEl = document.getElementById('app-dialog-footer');
        const boxEl = mask.querySelector('.app-dialog');
        if (boxEl) boxEl.classList.toggle('is-wide', Boolean(wide));
        if (titleEl) titleEl.textContent = title;
        if (bodyEl) {
            if (html) bodyEl.innerHTML = html;
            else bodyEl.textContent = message;
        }
        if (iconEl) {
            iconEl.innerHTML = iconSvg(type);
            iconEl.className = `app-dialog-icon${type === 'warning' ? ' warning' : type === 'danger' ? ' danger' : ''}`;
        }
        if (footerEl) {
            footerEl.innerHTML = '';
            buttons.forEach((button) => {
                const el = document.createElement('button');
                el.type = 'button';
                el.className = `btn ${button.primary ? 'btn-primary' : 'btn-secondary'}`;
                el.textContent = button.text;
                el.addEventListener('click', () => close(button.value));
                footerEl.appendChild(el);
            });
        }
        mask.classList.add('active');
        mask.setAttribute('aria-hidden', 'false');
        mask.classList.toggle('is-compact', window.innerHeight < 260);
        if (bodyEl) bodyEl.scrollTop = 0;
        const primary = footerEl?.querySelector('.btn-primary') || footerEl?.querySelector('.btn');
        primary?.focus({ preventScroll: true });
        return new Promise((resolve) => {
            state.resolveCurrent = resolve;
        });
    }

    function close(value = null) {
        const mask = ensure();
        if (mask) {
            mask.classList.remove('active');
            mask.setAttribute('aria-hidden', 'true');
        }
        state.dismissible = true;
        if (state.resolveCurrent) {
            state.resolveCurrent(value);
            state.resolveCurrent = null;
        }
    }

    function bindKeys() {
        document.addEventListener('keydown', (event) => {
            if (!state.mask?.classList.contains('active')) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                if (state.dismissible === false) return;
                close(null);
            } else if (event.key === 'Enter') {
                event.preventDefault();
                const primary = document.querySelector('#app-dialog-footer .btn-primary');
                primary?.click();
            }
        }, true);
    }

    function alert(message, title = '提示', type = 'info') {
        return show({ title, message, type });
    }

    function confirm(message, { title = '请确认', confirmText = '确定', cancelText = '取消', type = 'warning' } = {}) {
        return show({
            title,
            message,
            type,
            buttons: [
                { text: cancelText, value: false },
                { text: confirmText, value: true, primary: true }
            ]
        }).then((value) => value === true);
    }

    return { ensure, iconSvg, show, close, bindKeys, alert, confirm };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Dialog;
if (typeof globalThis !== 'undefined') globalThis.Dialog = Dialog;
