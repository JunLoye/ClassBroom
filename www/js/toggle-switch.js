const ToggleSwitch = (() => {
    const registry = new Map();

    function bindAll(root = document) {
        root.querySelectorAll('.switch-row').forEach((label) => {
            const input = label.getAttribute('for')
                ? document.getElementById(label.getAttribute('for'))
                : label.querySelector('input[type="checkbox"]');
            if (!input || input.type !== 'checkbox' || input.dataset.toggleBound === '1') return;
            input.dataset.toggleBound = '1';
            input.classList.add('toggle-source');
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'toggle-switch';
            button.setAttribute('role', 'switch');
            const labelText = Array.from(label.childNodes)
                .filter((node) => node.nodeType === 3)
                .map((node) => node.textContent)
                .join('')
                .replace(/\s+/g, ' ')
                .trim();
            button.setAttribute('aria-label', labelText || '开关');
            const knob = document.createElement('span');
            knob.className = 'toggle-switch-knob';
            button.appendChild(knob);
            label.appendChild(button);
            label.classList.add('toggle-row');
            const sync = () => {
                const on = input.checked === true;
                button.classList.toggle('is-on', on);
                button.setAttribute('aria-checked', on ? 'true' : 'false');
            };
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (input.disabled) return;
                input.checked = !input.checked;
                sync();
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            registry.set(input.id || labelText, { input, button, sync });
            sync();
        });
    }

    function syncAll() {
        registry.forEach((entry) => entry.sync());
    }

    return { registry, bindAll, syncAll };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ToggleSwitch;
if (typeof globalThis !== 'undefined') globalThis.ToggleSwitch = ToggleSwitch;
