Neutralino.init();

const BOOT_STARTED_AT = Date.now();
const writeBootLog = async (message, error = null, context = {}) => {
    try {
        const dataPath = typeof window.NL_DATAPATH === 'string' ? window.NL_DATAPATH : '';
        if (!dataPath) return;
        const logPath = await Neutralino.filesystem.getJoinedPath(dataPath, 'classbroom.log');
        const record = {
            timestamp: new Date().toISOString(),
            level: error ? 'ERROR' : 'INFO',
            message,
            module: 'lifecycle',
            action: 'bootstrap',
            context: {
                os: window.NL_OS || null,
                appVersion: window.NL_APPVERSION || null,
                dataPath,
                elapsedMs: Date.now() - BOOT_STARTED_AT,
                ...context
            },
            error: error ? {
                name: error.name || 'Error',
                message: error.message || String(error),
                stack: error.stack || null
            } : null
        };
        await Neutralino.filesystem.appendFile(logPath, `${JSON.stringify(record)}\n`);
    } catch (logError) {
        console.error('启动探针日志写入失败:', logError);
    }
};

window.addEventListener('error', (event) => {
    void writeBootLog('启动阶段捕获页面错误', event.error || new Error(event.message), {
        filename: event.filename,
        line: event.lineno,
        column: event.colno
    });
});
window.addEventListener('unhandledrejection', (event) => {
    const error = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
    void writeBootLog('启动阶段捕获未处理异常', error);
});
void writeBootLog('主脚本已加载', null, {
    href: window.location.href,
    windowMode: new URLSearchParams(window.location.search).get('window') || 'main'
});

let bootLogRetryCount = 0;
const bootLogRetry = setInterval(() => {
    bootLogRetryCount += 1;
    void writeBootLog('启动探针重试', null, { attempt: bootLogRetryCount });
    if (bootLogRetryCount >= 10) clearInterval(bootLogRetry);
}, 500);

setTimeout(() => {
    if (!document.documentElement.classList.contains('ui-booting')) return;
    document.documentElement.classList.remove('ui-booting');
    void writeBootLog('启动兜底：解除启动隐藏状态');
    void Neutralino.window.show().catch((error) => {
        void writeBootLog('启动兜底：窗口显示失败', error);
    });
}, 5000);

window.addEventListener('contextmenu', e => e.preventDefault());

const WINDOW_PARAMS = new URLSearchParams(window.location.search);
const WINDOW_MODE = WINDOW_PARAMS.get('window') || 'main';
const areUiScaleShortcutsEnabled = () => {
    const settingsOpen = document.getElementById('view-main')?.classList.contains('settings-open') === true;
    return DisplaySettings.areUiScaleShortcutsEnabled(settingsOpen ? EditData : AppData);
};

const AutoFillGuard = {
    skipTypes: /^(checkbox|radio|button|submit|reset|hidden|color|range|file)$/i,
    apply(element) {
        if (!element || !(element instanceof HTMLElement)) return;
        const tag = element.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
        const type = (element.getAttribute('type') || 'text').toLowerCase();
        if (this.skipTypes.test(type)) return;
        if (element.hasAttribute('name')) element.removeAttribute('name');
        if (tag === 'INPUT' && (type === 'password' || type === 'email')) {
            if (type !== 'password' || !element.hasAttribute('data-secret')) element.setAttribute('type', 'text');
        }
        const isTextLike = tag === 'TEXTAREA' || /^(text|search|url|tel|)$/i.test(type);
        const wanted = element.hasAttribute('list') ? 'off' : isTextLike ? 'new-password' : 'off';
        if (element.getAttribute('autocomplete') !== wanted) {
            element.setAttribute('autocomplete', wanted);
        }
        if (element.getAttribute('autocorrect') !== 'off') element.setAttribute('autocorrect', 'off');
        if (element.getAttribute('autocapitalize') !== 'off') element.setAttribute('autocapitalize', 'off');
        if (element.getAttribute('spellcheck') !== 'false') element.setAttribute('spellcheck', 'false');
    },
    applyAll(root = document) {
        root.querySelectorAll('input, textarea').forEach((element) => this.apply(element));
    },
    stripForms() {
        document.querySelectorAll('form').forEach((form) => {
            const fragment = document.createDocumentFragment();
            while (form.firstChild) fragment.appendChild(form.firstChild);
            form.replaceWith(fragment);
        });
    },
    init() {
        this.stripForms();
        this.applyAll();
        const observer = new MutationObserver((records) => {
            records.forEach((record) => {
                record.addedNodes.forEach((node) => {
                    if (!(node instanceof HTMLElement)) return;
                    if (node.matches?.('form')) this.stripForms();
                    if (node.matches?.('input, textarea')) this.apply(node);
                    node.querySelectorAll?.('input, textarea').forEach((element) => this.apply(element));
                });
            });
        });
        observer.observe(document.body, { childList: true, subtree: true });
        document.addEventListener('submit', (event) => event.preventDefault(), true);
        document.addEventListener('focusin', (event) => this.apply(event.target), true);
        document.addEventListener('input', (event) => this.apply(event.target), true);
        document.addEventListener('change', (event) => this.apply(event.target), true);
        document.addEventListener('blur', (event) => this.apply(event.target), true);
    }
};

window.addEventListener('keydown', (e) => {
    if (areUiScaleShortcutsEnabled() && e.ctrlKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0')) {
        e.preventDefault();
        if (e.key === '0') void UI.resetUiScale();
        else void UI.adjustUiScale(e.key === '-' || e.key === '_' ? -5 : 5);
        return false;
    }
    if (e.key === 'F5') {
        e.preventDefault();
        void UI.handleRefresh();
        return false;
    }
    if (e.key === 'F12') {
        e.preventDefault();
        return false;
    }
    if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'J' || e.key === 'C')) {
        e.preventDefault();
        return false;
    }
    if (e.ctrlKey && (e.key === 'U')) {
        e.preventDefault();
        return false;
    }
}, true);

window.addEventListener('wheel', (event) => {
    if (!event.ctrlKey || !areUiScaleShortcutsEnabled()) return;
    event.preventDefault();
    void UI.adjustUiScale(event.deltaY < 0 ? 5 : -5);
}, { capture: true, passive: false });

const DEFAULT_MAIN_WINDOW_WIDTH = 560;
const VIEW_INSET = 4;
const DEFAULT_BLOCK_ORDER = [
    'timeline',
    'clock',
    'date',
    'weather',
    'network',
    'volume',
    'bottom',
    'controls'
];
const BLOCK_ORDER_LABELS = {
    timeline: '课表', 
    clock: '时钟',
    date: '日期',
    weather: '天气',
    network: '网络',
    volume: '音量',
    bottom: '自定义信息',
    controls: '控制按钮'
};
const BLOCK_ORDER_TOGGLE_INPUTS = {
    timeline: 'inputProfileShowTimeline',
    clock: 'inputProfileShowClock',
    date: 'inputProfileShowDate',
    weather: 'inputProfileShowWeather',
    network: 'inputProfileShowNetwork',
    volume: 'inputProfileShowVolume',
    bottom: 'inputProfileShowBottom'
};

const getWindowPixelRatio = () => {
    const ratio = Number(window.devicePixelRatio);
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
};

const DEFAULT_MAIN_HEIGHT_PERCENT = 7;
const DEFAULT_CLASS_PROGRESS_HEIGHT = 20;
const normalizeClassProgressHeight = (value) => {
    const height = Number(value);
    if (!Number.isFinite(height)) return DEFAULT_CLASS_PROGRESS_HEIGHT;
    return Math.max(12, Math.min(80, Math.round(height)));
};
let mainWindowHeightPercent = DEFAULT_MAIN_HEIGHT_PERCENT;
const normalizeMainHeightPercent = (value) => {
    const percent = Number(value);
    if (!Number.isFinite(percent)) return DEFAULT_MAIN_HEIGHT_PERCENT;
    return Math.max(4, Math.min(15, Math.round(percent)));
};
const DEFAULT_WINDOW_OPACITY = 100;
const normalizeWindowOpacity = (value) => {
    const opacity = Number(value);
    if (!Number.isFinite(opacity)) return DEFAULT_WINDOW_OPACITY;
    return Math.max(50, Math.min(100, Math.round(opacity / 5) * 5));
};
const getScreenCssSize = () => {
    const ratio = getWindowPixelRatio();
    const screen = window.screen || {};
    const toCss = (value, fallbackCss) => {
        const num = Number(value);
        return (Number.isFinite(num) && num > 0 ? num : fallbackCss * ratio) / ratio;
    };
    return {
        width: toCss(screen.width, window.innerWidth),
        height: toCss(screen.height, window.innerHeight),
        availWidth: toCss(screen.availWidth ?? screen.width, window.innerWidth),
        availHeight: toCss(screen.availHeight ?? screen.height, window.innerHeight)
    };
};
const computeMainWindowHeight = () => {
    const screenHeight = Number(window.screen?.height) || 0;
    if (!Number.isFinite(screenHeight) || screenHeight <= 0) return 65;
    return Math.max(1, Math.round(screenHeight * (mainWindowHeightPercent / 100) / getWindowPixelRatio()));
};
const APP_CONFIG = {
    windowSize: { width: DEFAULT_MAIN_WINDOW_WIDTH, height: computeMainWindowHeight() },
    maxWindowWidth: 4096,
    topOffset: 20,
    documentRoot: '/www/',
    excludeDrag: ["btn-refresh", "btn-settings"],
    elevatedFlag: '--neu-elevated',
    releasesApi: 'https://classbroom-releases.loyejun.workers.dev/releases',
    releasesPage: 'https://github.com/JunLoye/ClassBroom/releases/latest',
    weatherProviders: {
        qweather: {
            label: '和风天气',
            url: 'https://console.qweather.com/'
        },
        openMeteo: {
            label: 'Open-Meteo',
            url: 'https://open-meteo.com/en/docs'
        },
        weatherApi: {
            label: 'WeatherAPI.com',
            url: 'https://www.weatherapi.com/my/'
        },
        openWeatherMap: {
            label: 'OpenWeatherMap',
            url: 'https://home.openweathermap.org/api_keys'
        }
    },
    updateCheckIntervalMs: 24 * 60 * 60 * 1000
};

const ICONS = {
    weather: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`,
    warn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`
};

const DAY_MAP = { 'mon': '周一', 'tue': '周二', 'wed': '周三', 'thu': '周四', 'fri': '周五', 'sat': '周六', 'sun': '周日' };
const Base64Util = {
    encode(str) { return btoa(encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (m, p1) => String.fromCharCode('0x' + p1))); },
    decode(str) { return decodeURIComponent(Array.prototype.map.call(atob(str), (c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')); }
};

const REG_PATH = 'HKCU\\Software\\ClassBroom';
const REG_KEY = 'ConfigData';
const escapePowerShellSingleQuoted = (value) => String(value).replace(/'/g, "''");

function windSpeedText(value, unit) {
    const speed = Number(value);
    if (value === null || value === undefined || value === '' || !Number.isFinite(speed)) return '';
    const metersPerSecond = unit === 'km/h' ? speed / 3.6 : speed;
    return `${Math.round(metersPerSecond)}m/s`;
}

const FORMAT_VERSION = 2;
const SENSITIVE_WEATHER_FIELDS = ['apiHost', 'location', 'apiKey'];
const SENSITIVE_JWT_FIELDS = ['privateKey'];

let AppData = { weather: {}, courses: {} };
let EditData = {}; 
let CurrentEditDay = 'mon';
let CurrentEditCourseIndex = null;
let CurrentEditWeek = 1;
let CurrentOverrideDate = '';

const SecretVault = {
    WRAP_KEY_NAME: 'cb.vault.wrap',
    BACKEND_NAMES: { Windows: ['classbroom-crypto.exe'] },
    masterKey: null,
    backendPath: null,
    secrets: new Map(),

    toBase64(buffer) {
        let binary = '';
        for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
        return btoa(binary);
    },

    fromBase64(text) {
        const binary = atob(text);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return bytes;
    },

    async getKey() {
        if (this.masterKey) return this.masterKey;
        this.masterKey = await this.unwrapSessionKey() || await this.createSessionKey();
        return this.masterKey;
    },

    async createSessionKey() {
        const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        const wrapKey = crypto.getRandomValues(new Uint8Array(32));
        const kek = await crypto.subtle.importKey('raw', wrapKey, 'AES-GCM', false, ['wrapKey', 'unwrapKey']);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const wrapped = await crypto.subtle.wrapKey('raw', key, kek, { name: 'AES-GCM', iv });
        const payload = { dt: this.toBase64(wrapKey), iv: this.toBase64(iv), dk: this.toBase64(wrapped) };
        const payloadCipher = await this.aesEncrypt(wrapKey, JSON.stringify(payload), crypto.getRandomValues(new Uint8Array(12)));
        const stored = await this.callBackend('encrypt', JSON.stringify(payloadCipher));
        if (stored) {
            try { sessionStorage.setItem(this.WRAP_KEY_NAME, JSON.stringify({ dpapi: stored })); } catch (error) { }
        }
        return key;
    },

    async unwrapSessionKey() {
        let record;
        try {
            const stored = sessionStorage.getItem(this.WRAP_KEY_NAME);
            if (!stored) return null;
            record = JSON.parse(stored);
        } catch (error) {
            return null;
        }
        try {
            if (typeof record.dpapi !== 'string' || !record.dpapi) return null;
            const inner = await this.callBackend('decrypt', record.dpapi);
            if (!inner) return null;
            const payload = JSON.parse(inner);
            const kek = await crypto.subtle.importKey('raw', this.fromBase64(payload.dt), 'AES-GCM', false, ['unwrapKey']);
            return await crypto.subtle.unwrapKey('raw', this.fromBase64(payload.dk), kek, { name: 'AES-GCM', iv: this.fromBase64(payload.iv) }, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        } catch (error) {
            try { sessionStorage.removeItem(this.WRAP_KEY_NAME); } catch (ignored) { }
            return null;
        }
    },

    async aesEncrypt(key, plain, iv) {
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain));
        return { alg: 'AES-GCM', iv: this.toBase64(iv), data: this.toBase64(cipher) };
    },

    resolveBackendPath() {
        if (this.backendPath) return this.backendPath;
        const candidates = [];
        const cwd = typeof window.NL_CWD === 'string' ? window.NL_CWD : '';
        const resources = typeof window.NL_PATH === 'string' ? window.NL_PATH : '';
        const documentRoot = String(APP_CONFIG?.documentRoot || '/www/').replace(/^\/+|\/+$/g, '');
        const names = this.BACKEND_NAMES[window.NL_OS] || [];
        const bases = [resources, cwd].filter(Boolean);
        for (const base of bases) {
            for (const name of names) {
                const separator = base.includes('\\') ? '\\' : '/';
                candidates.push(`${base.replace(/[\\/]+$/, '')}${separator}${name}`);
            }
        }
        for (const base of bases) {
            for (const name of names) {
                const separator = base.includes('\\') ? '\\' : '/';
                candidates.push(`${base.replace(/[\\/]+$/, '')}${separator}backend${separator}${name}`);
                candidates.push(`${base.replace(/[\\/]+$/, '')}${separator}${documentRoot}${separator}backend${separator}${name}`);
            }
        }
        this.backendPath = candidates.find((candidate) => typeof candidate === 'string' && candidate.length > 0) || null;
        return this.backendPath;
    },

    async callBackend(mode, payload) {
        const path = this.resolveBackendPath();
        if (!path) return null;
        try {
            const exists = await Neutralino.filesystem.getStats(path);
            if (!exists?.isFile) return null;
        } catch (error) {
            return null;
        }
        try {
            const command = `"${path.replace(/"/g, '""')}" ${mode}`;
            const result = await Neutralino.os.execCommand(command, { stdIn: String(payload) });
            if (result.exitCode !== 0) return null;
            const parsed = JSON.parse(String(result.stdOut || '').trim() || '{}');
            return typeof parsed.data === 'string' ? parsed.data : null;
        } catch (error) {
            return null;
        }
    },

    async relaunchElevated() {
        const path = this.resolveBackendPath();
        if (!path) return false;
        try {
            const exists = await Neutralino.filesystem.getStats(path);
            if (!exists?.isFile) return false;
            const command = `"${path.replace(/"/g, '""')}" elevate`;
            const result = await Neutralino.os.execCommand(command);
            return result.exitCode === 0;
        } catch (error) {
            return false;
        }
    },

    async sealRecord(plain) {
        const protectedPlain = await this.callBackend('encrypt', plain);
        if (typeof protectedPlain === 'string' && protectedPlain.length) {
            return { alg: 'DPAPI', dpapi: protectedPlain };
        }
        const key = await this.getKey();
        const record = await this.aesEncrypt(key, plain, crypto.getRandomValues(new Uint8Array(12)));
        const wrapped = await this.callBackend('encrypt', JSON.stringify(record));
        if (typeof wrapped === 'string' && wrapped.length) record.dpapi = wrapped;
        return record;
    },

    async openRecord(record) {
        if (record?.alg === 'DPAPI' && typeof record.dpapi === 'string' && record.dpapi.length) {
            return await this.callBackend('decrypt', record.dpapi);
        }
        if (!record || typeof record.data !== 'string') return null;
        let source = record;
        if (typeof record.dpapi === 'string' && record.dpapi.length) {
            const inner = await this.callBackend('decrypt', record.dpapi);
            if (inner) {
                try { source = JSON.parse(inner); } catch (error) { source = record; }
            }
        }
        const key = await this.getKey();
        const plain = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: this.fromBase64(source.iv) },
            key,
            this.fromBase64(source.data)
        );
        return new TextDecoder().decode(plain);
    },

    async encryptText(text) {
        if (typeof text !== 'string' || !text) return null;
        try {
            return await this.sealRecord(text);
        } catch (error) {
            void Logger.warn('敏感字段加密失败', { module: 'vault', action: 'encrypt' }, error);
            return null;
        }
    },

    async decryptText(record) {
        if (!record || typeof record !== 'object') return '';
        try {
            return await this.openRecord(record) || '';
        } catch (error) {
            void Logger.warn('敏感字段解密失败', { module: 'vault', action: 'decrypt' }, error);
            return '';
        }
    },

    remember(kind, value) {
        if (typeof value !== 'string' || !value) {
            this.secrets.delete(kind);
            return;
        }
        this.secrets.set(kind, value);
    },

    recall(kind) {
        return this.secrets.get(kind) || '';
    },

    clearSecrets() {
        this.secrets.clear();
    },

    reset() {
        this.masterKey = null;
        this.secrets.clear();
        try { sessionStorage.removeItem(this.WRAP_KEY_NAME); } catch (error) { }
    },

    async sealConfig(config) {
        if (!config || typeof config !== 'object') return config;
        const clone = JSON.parse(JSON.stringify(config));
        clone.v = FORMAT_VERSION;
        const weather = clone.weather && typeof clone.weather === 'object' ? clone.weather : (clone.weather = {});
        const jwt = weather.jwtConfig && typeof weather.jwtConfig === 'object' ? weather.jwtConfig : (weather.jwtConfig = {});

        const sealField = async (target, field, kind) => {
            const value = target[field];
            if (typeof value === 'string' && value) {
                this.remember(kind, value);
            } else if (value && typeof value === 'object') {
                const plain = await this.decryptText(value);
                if (plain) this.remember(kind, plain);
            }
            const plain = this.recall(kind);
            if (!plain) return;
            const sealed = await this.encryptText(plain);
            if (sealed) target[field] = sealed;
        };

        for (const field of SENSITIVE_WEATHER_FIELDS) await sealField(weather, field, `weather:${field}`);
        for (const field of SENSITIVE_JWT_FIELDS) await sealField(jwt, field, `jwt:${field}`);
        for (const [provider, providerConfig] of Object.entries(weather.providers || {})) {
            if (!providerConfig || typeof providerConfig !== 'object') continue;
            await sealField(providerConfig, 'apiHost', `weather:${provider}:apiHost`);
            await sealField(providerConfig, 'apiKey', `weather:${provider}:apiKey`);
            if (!providerConfig.jwtConfig || typeof providerConfig.jwtConfig !== 'object') providerConfig.jwtConfig = {};
            await sealField(providerConfig.jwtConfig, 'privateKey', `jwt:${provider}:privateKey`);
        }
        return clone;
    },

    async unsealConfig(config) {
        if (!config || typeof config !== 'object') return config;
        const clone = JSON.parse(JSON.stringify(config));
        delete clone.v;
        const weather = clone.weather && typeof clone.weather === 'object' ? clone.weather : (clone.weather = {});
        const jwt = weather.jwtConfig && typeof weather.jwtConfig === 'object' ? weather.jwtConfig : (weather.jwtConfig = {});

        const restore = async (target, field, kind, redact = false) => {
            const value = target[field];
            if (value && typeof value === 'object') {
                const plain = await this.decryptText(value);
                if (plain) {
                    target[field] = redact ? '' : plain;
                    this.remember(kind, plain);
                    return;
                }
            }
            const plain = this.recall(kind);
            target[field] = redact ? '' : plain;
        };

        for (const field of SENSITIVE_WEATHER_FIELDS) await restore(weather, field, `weather:${field}`);
        for (const field of SENSITIVE_JWT_FIELDS) await restore(jwt, field, `jwt:${field}`);
        for (const [provider, providerConfig] of Object.entries(weather.providers || {})) {
            if (!providerConfig || typeof providerConfig !== 'object') continue;
            await restore(providerConfig, 'apiHost', `weather:${provider}:apiHost`, true);
            await restore(providerConfig, 'apiKey', `weather:${provider}:apiKey`, true);
            if (!providerConfig.jwtConfig || typeof providerConfig.jwtConfig !== 'object') providerConfig.jwtConfig = {};
            await restore(providerConfig.jwtConfig, 'privateKey', `jwt:${provider}:privateKey`, true);
        }
        return clone;
    }
};


const Logger = {
    logPath: null,
    archivePath: null,
    initialized: false,
    queue: Promise.resolve(),
    sessionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    maxLogBytes: 2 * 1024 * 1024,
    levels: { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40 },
    minLevel: 'WARN',
    setMinLevel(level) {
        const next = String(level || '').toUpperCase();
        if (this.levels[next]) this.minLevel = next;
    },
    shouldLog(level) {
        return (this.levels[level] || 0) >= (this.levels[this.minLevel] || 0);
    },
    async init() {
        if (this.initialized) return;
        try {
            this.logPath = await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, 'classbroom.log');
            this.archivePath = await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, 'classbroom.previous.log');
            await this.rotateIfNeeded();
            this.initialized = true;
            await this.startupInfo('应用启动', {
                module: 'lifecycle',
                action: 'startup-begin',
                context: {
                    os: window.NL_OS,
                    platform: navigator.platform,
                    appVersion: window.NL_APPVERSION,
                    resourcesPath: window.NL_PATH,
                    dataPath: window.NL_DATAPATH,
                    cwd: window.NL_CWD,
                    args: Array.isArray(window.NL_ARGS) ? window.NL_ARGS : [],
                    windowMode: WINDOW_MODE,
                    userAgent: navigator.userAgent
                }
            });
        } catch (error) {
            console.error('日志系统初始化失败:', error);
        }
    },
    async rotateIfNeeded() {
        if (!this.logPath) return;
        try {
            const stats = await Neutralino.filesystem.getStats(this.logPath);
            if (!stats.isFile || stats.size < this.maxLogBytes) return;
            try { await Neutralino.filesystem.remove(this.archivePath); } catch (error) { }
            await Neutralino.filesystem.move(this.logPath, this.archivePath);
        } catch (error) {
            if (!String(error.message || error).includes('does not exist')) {
                console.error('日志轮转失败:', error);
            }
        }
    },
    sanitize(value) {
        if (!value || typeof value !== 'object') return value;
        const sensitiveKeys = /private.?key|api.?key|pin.?verifier|password|token|secret|credential|apihost|location|^sub$|^iss$|^kid$/i;
        return JSON.parse(JSON.stringify(value, (key, item) => sensitiveKeys.test(key) ? '[REDACTED]' : item));
    },
    async write(level, message, context = {}, error = null, force = false) {
        if (!force && !this.shouldLog(level)) return;
        const timestamp = new Date().toISOString();
        const record = {
            timestamp,
            sessionId: this.sessionId,
            level,
            message: String(message),
            module: context.module || 'app',
            action: context.action || null,
            durationMs: context.durationMs ?? null,
            context: this.sanitize(context.context || {}),
            error: error ? {
                name: error.name || 'Error',
                message: error.message || String(error),
                stack: error.stack || null
            } : null
        };
        const line = `${JSON.stringify(record)}\n`;
        if (level === 'ERROR') console.error(record);
        else if (level === 'WARN') console.warn(record);
        else console.log(record);
        if (!this.logPath) return;
        this.queue = this.queue.catch(() => {}).then(async () => {
            await Neutralino.filesystem.appendFile(this.logPath, line);
        }).catch((writeError) => {
            console.error('日志写入失败:', writeError);
        });
        await this.queue;
    },
    async measure(action, operation, context = {}) {
        const startedAt = performance.now();
        try {
            const result = await operation();
            if (this.shouldLog('INFO')) {
                await this.info(`${action}完成`, { ...context, action, durationMs: Math.round(performance.now() - startedAt) });
            }
            return result;
        } catch (error) {
            await this.error(`${action}失败`, { ...context, action, durationMs: Math.round(performance.now() - startedAt) }, error);
            throw error;
        }
    },
    info(message, context = {}) { return this.write('INFO', message, context); },
    warn(message, context = {}, error = null) { return this.write('WARN', message, context, error); },
    error(message, context = {}, error = null) { return this.write('ERROR', message, context, error); },
    startupInfo(message, context = {}) { return this.write('INFO', message, context, null, true); },
    startupError(message, context = {}, error = null) { return this.write('ERROR', message, context, error, true); }
};

window.addEventListener('error', (event) => {
    void Logger.error('未捕获的页面错误', { module: 'runtime', context: { filename: event.filename, line: event.lineno, column: event.colno } }, event.error || new Error(event.message));
});
window.addEventListener('unhandledrejection', (event) => {
    void Logger.error('未处理的 Promise 异步异常', { module: 'runtime' }, event.reason instanceof Error ? event.reason : new Error(String(event.reason)));
});

const Store = {
    async init() {
        if (window.NL_OS === 'Windows') {
            try {
                const stored = await SecretVault.callBackend('registry-read', '');
                if (stored) {
                    const raw = JSON.parse(Base64Util.decode(stored));
                    AppData = await SecretVault.unsealConfig(raw);
                    await this.removeLegacyConfigFiles();
                    return;
                }
            } catch (error) { }

            try {
                const configPath = await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, 'config.json');
                const str = await Neutralino.filesystem.readFile(configPath);
                const raw = JSON.parse(str);
                AppData = await SecretVault.unsealConfig(raw);
                await this.saveToRegistry(AppData);
                await this.removeLegacyConfigFiles();
                return;
            } catch (error) { }

            AppData = { weather: { jwtConfig: {} }, courses: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } };
            return;
        }

        try {
            const str = localStorage.getItem('classbroom.config');
            if (str) AppData = await SecretVault.unsealConfig(JSON.parse(str));
            else AppData = { weather: { jwtConfig: {} }, courses: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } };
        } catch (error) {
            AppData = { weather: { jwtConfig: {} }, courses: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } };
        }
    },
    async removeLegacyConfigFiles() {
        const paths = ['config.json'];
        try { paths.push(await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, 'config.json')); } catch (error) { }
        for (const path of [...new Set(paths)]) {
            try { await Neutralino.filesystem.remove(path); } catch (error) { }
        }
    },
    async getDownloadDir() {
        const path = await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, 'downloads');
        try {
            await Neutralino.filesystem.createDirectory(path);
        } catch (error) { }
        return path;
    },
    async saveToRegistry(data) {
        const sealed = await SecretVault.sealConfig(data);
        const serialized = JSON.stringify(sealed, null, 2);
        if (window.NL_OS !== 'Windows') {
            localStorage.setItem('classbroom.config', serialized);
            return;
        }
        const b64Str = Base64Util.encode(serialized);
        const result = await SecretVault.callBackend('registry-write', b64Str);
        if (result !== 'ok') {
            throw new Error('写入注册表配置失败');
        }
        await this.removeLegacyConfigFiles();
    },
    async getConfigSignature() {
        if (window.NL_OS !== 'Windows') return localStorage.getItem('classbroom.config');
        try {
            return await SecretVault.callBackend('registry-read', '') || null;
        } catch (error) {
            return null;
        }
    },
    getWeatherConfig() { return AppData.weather || {}; },
    getTodayCourses() {
        return Schedule.resolveCourses(new Date(), AppData).courses;
    }
};


const TrayHost = {
    bound: false,
    async start() { return false; },
    stop() { this.bound = false; },
    scheduleUpdate() { }
};

const Startup = {
    async getExecutablePath() {
        const argv = Array.isArray(window.NL_ARGS) ? window.NL_ARGS : [];
        if (argv.length && typeof argv[0] === 'string' && argv[0]) {
            const arg0 = argv[0].replace(/^"|"$/g, '');
            try {
                if ((await Neutralino.filesystem.getStats(arg0)).isFile) return arg0;
            } catch (error) { }
        }
        const cwd = window.NL_CWD;
        const executableNames = {
            Windows: ['classbroom-win_x64.exe', 'classbroom.exe'],
            Darwin: ['classbroom-mac_universal', 'classbroom-mac_x64', 'classbroom-mac_arm64', 'classbroom'],
            Linux: ['classbroom-linux_x64', 'classbroom-linux_arm64', 'classbroom-linux_armhf', 'classbroom']
        }[window.NL_OS] || [];

        const bases = [cwd, window.NL_PATH].filter(Boolean);
        for (const base of bases) {
            for (const name of executableNames) {
                let path;
                try { path = await Neutralino.filesystem.getJoinedPath(base, name); } catch (error) { continue; }
                try {
                    if ((await Neutralino.filesystem.getStats(path)).isFile) return path;
                } catch (error) { }
            }
        }
        throw new Error('无法定位应用程序文件，请在安装后的应用中设置开机自启');
    },
    async getHomePath() {
        const home = await Neutralino.os.getEnv('HOME');
        if (!home) throw new Error('无法获取当前用户目录');
        return home;
    },
    async setEnabled(enabled) {
        if (window.NL_OS === 'Windows') return this.setWindows(enabled);
        if (window.NL_OS === 'Darwin') return this.setMacOS(enabled);
        if (window.NL_OS === 'Linux') return this.setLinux(enabled);
        throw new Error(`当前平台不支持开机自启: ${window.NL_OS}`);
    },
    async setWindows(enabled) {
        const runKey = 'Registry::HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
        if (!enabled) {
            const escapedKey = escapePowerShellSingleQuoted(runKey);
            const script = `$p = '${escapedKey}'; New-Item -Path $p -Force | Out-Null; Remove-ItemProperty -LiteralPath $p -Name 'ClassBroom' -ErrorAction SilentlyContinue`;
            const result = await Neutralino.os.execCommand(`powershell.exe -NoProfile -NonInteractive -Command "${script}"`);
            if (result.exitCode !== 0) throw new Error(result.stdErr || result.stdOut || '删除 Windows 启动项失败');
            return;
        }

        const executablePath = await this.getExecutablePath();
        await this.writeRegistryRunEntry(executablePath);
    },
    async writeRegistryRunEntry(executablePath) {
        const runKey = 'Registry::HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
        const escapedKey = escapePowerShellSingleQuoted(runKey);
        const escapedPath = escapePowerShellSingleQuoted(`"${executablePath}"`);
        const script = `$p = '${escapedKey}'; New-Item -Path $p -Force | Out-Null; Set-ItemProperty -LiteralPath $p -Name 'ClassBroom' -Value '${escapedPath}' -Type String`;
        const result = await Neutralino.os.execCommand(`powershell.exe -NoProfile -NonInteractive -Command "${script}"`);
        if (result.exitCode !== 0) {
            throw new Error(result.stdErr || result.stdOut || '写入 Windows 启动项失败');
        }
    },

    async setMacOS(enabled) {
        const home = await this.getHomePath();
        const agentDirectory = await Neutralino.filesystem.getJoinedPath(home, 'Library', 'LaunchAgents');
        const agentPath = await Neutralino.filesystem.getJoinedPath(agentDirectory, 'com.example.classbroom.plist');
        if (!enabled) {
            try { await Neutralino.filesystem.remove(agentPath); } catch (error) { }
            return;
        }
        const executablePath = await this.getExecutablePath();
        const escapedPath = executablePath.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>com.example.classbroom</string><key>ProgramArguments</key><array><string>${escapedPath}</string></array><key>RunAtLoad</key><true/></dict></plist>`;
        await Neutralino.filesystem.createDirectory(agentDirectory);
        await Neutralino.filesystem.writeFile(agentPath, plist);
    },
    async setLinux(enabled) {
        const home = await this.getHomePath();
        let configHome = '';
        try { configHome = await Neutralino.os.getEnv('XDG_CONFIG_HOME'); } catch (error) { }
        const autostartDirectory = configHome
            ? await Neutralino.filesystem.getJoinedPath(configHome, 'autostart')
            : await Neutralino.filesystem.getJoinedPath(home, '.config', 'autostart');
        const desktopPath = await Neutralino.filesystem.getJoinedPath(autostartDirectory, 'classbroom.desktop');
        if (!enabled) {
            try { await Neutralino.filesystem.remove(desktopPath); } catch (error) { }
            return;
        }
        const executablePath = await this.getExecutablePath();
        const escapedPath = executablePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%');
        const desktopEntry = `[Desktop Entry]\nType=Application\nName=ClassBroom\nExec="${escapedPath}"\nX-GNOME-Autostart-enabled=true\n`;
        await Neutralino.filesystem.createDirectory(autostartDirectory);
        await Neutralino.filesystem.writeFile(desktopPath, desktopEntry);
    }
};

const API = {
    base64url(source) {
        let encoded = btoa(String.fromCharCode.apply(null, new Uint8Array(source)));
        return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    async importPrivateKey(pem) {
        const cleanPem = pem.replace(/-----BEGIN PRIVATE KEY-----/g, '').replace(/-----END PRIVATE KEY-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
        const binaryDerString = atob(cleanPem);
        const binaryDer = new Uint8Array(binaryDerString.length);
        for (let i = 0; i < binaryDerString.length; i++) binaryDer[i] = binaryDerString.charCodeAt(i);
        return await window.crypto.subtle.importKey("pkcs8", binaryDer.buffer, { name: "Ed25519" }, false, ["sign"]);
    },
    async generateJWT(jwtConfig, privateKey = SecretVault.recall('jwt:privateKey')) {
        const header = { alg: "EdDSA", kid: jwtConfig.kid };
        const iat = Math.floor(Date.now() / 1000) - 30;
        const exp = iat + 900;
        const payload = { sub: jwtConfig.sub, iss: jwtConfig.iss, iat: iat, exp: exp };
        const encodedHeader = this.base64url(new TextEncoder().encode(JSON.stringify(header)));
        const encodedPayload = this.base64url(new TextEncoder().encode(JSON.stringify(payload)));
        const dataToSign = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
        if (!privateKey) throw new Error('私钥不可用');
        const cryptoKey = await this.importPrivateKey(privateKey);
        const signature = await window.crypto.subtle.sign({ name: "Ed25519" }, cryptoKey, dataToSign);
        return `${encodedHeader}.${encodedPayload}.${this.base64url(signature)}`;
    },
    getCoordinates(config) {
        const [longitude, latitude] = String(config.location || '').split(',').map((value) => Number(value.trim()));
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
            throw new Error('经纬度无效');
        }
        return { latitude, longitude };
    },
    compassFromDegrees(degrees) {
        if (degrees === null || degrees === undefined || degrees === '' || !Number.isFinite(Number(degrees))) return '';
        return ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round((Number(degrees) % 360) / 45) % 8];
    },
    async fetchJson(url, options = {}) {
        const response = await fetch(url, options);
        if (!response.ok) throw new Error(`天气服务请求失败（${response.status}）`);
        return response.json();
    },
    async searchLocations(query) {
        const params = new URLSearchParams({ name: query, count: '20', language: 'zh', format: 'json' });
        const data = await this.fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
        return Array.isArray(data.results) ? data.results : [];
    },
    async locateByIp() {
        const params = new URLSearchParams({ fields: 'success,message,city,region,country,latitude,longitude' });
        const data = await this.fetchJson(`https://ipwho.is/?${params}`);
        if (data.success === false) throw new Error(data.message || 'IP 定位不可用');
        return data;
    },
    async fetchQWeather(config) {
        if (!config.apiHost || !SecretVault.recall('jwt:privateKey')) return this.notConfigured();
        const { latitude, longitude } = this.getCoordinates(config);
        const baseUrl = `https://${config.apiHost}`;
        const token = await this.generateJWT(config.jwtConfig || {}, SecretVault.recall('jwt:qweather:privateKey') || SecretVault.recall('jwt:privateKey'));
        const headers = { Authorization: `Bearer ${token}` };
        const [weather, alerts] = await Promise.all([
            this.fetchJson(`${baseUrl}/weather/v1/current/${latitude}/${longitude}`, { headers }),
            fetch(`${baseUrl}/weatheralert/v1/current/${latitude}/${longitude}`, { headers })
        ]);
        const condition = weather.condition?.text || '未知';
        const speedValue = weather.wind?.speed?.value ?? weather.wind?.speed;
        const wind = windSpeedText(speedValue, 'km/h');
        let warning = null;
        if (alerts.ok) {
            const data = await alerts.json();
            const latest = (data.alerts || []).find(
                item => !UI.shouldIgnoreWarning(
                    item?.eventType?.name || item?.headline
                )
            );
            if (!data.metadata?.zeroResult && latest) {
                warning = { hasWarning: true, event: latest.eventType?.name || '预警', headline: latest.headline || '', severity: latest.severity || 'unknown', color: latest.color?.code || 'unknown' };
            }
        }
        const temperature = weather.temperature?.value;
        const temp = temperature !== undefined && temperature !== null && Number.isFinite(Number(temperature)) ? `${Math.round(Number(temperature))}°` : '--°';
        return { weather: { temp, desc: condition, wind }, warning };
    },
    async fetchOpenMeteo(config) {
        const { latitude, longitude } = this.getCoordinates(config);
        const params = new URLSearchParams({
            latitude: String(latitude), longitude: String(longitude),
            current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m',
            wind_speed_unit: 'kmh', timezone: 'auto'
        });
        const data = await this.fetchJson(`https://api.open-meteo.com/v1/forecast?${params}`);
        const current = data.current || {};
        const conditions = { 0: '晴', 1: '大致晴朗', 2: '局部多云', 3: '阴', 45: '雾', 48: '冻雾', 51: '小毛毛雨', 53: '毛毛雨', 55: '强毛毛雨', 61: '小雨', 63: '中雨', 65: '大雨', 71: '小雪', 73: '中雪', 75: '大雪', 80: '阵雨', 81: '强阵雨', 82: '暴雨', 95: '雷雨', 96: '雷雨伴冰雹', 99: '强雷雨伴冰雹' };
        const compass = this.compassFromDegrees(current.wind_direction_10m);
        const wind = windSpeedText(current.wind_speed_10m, 'km/h');
        const temperature = current.temperature_2m;
        const temp = temperature !== undefined && temperature !== null && Number.isFinite(Number(temperature)) ? `${Math.round(Number(temperature))}°` : '--°';
        return { weather: { temp, desc: conditions[current.weather_code] || '未知天气', wind }, warning: null };
    },
    async fetchWeatherApi(config) {
        const apiKey = SecretVault.recall('weather:weatherApi:apiKey') || SecretVault.recall('weather:apiKey');
        if (!apiKey) return this.notConfigured();
        const { latitude, longitude } = this.getCoordinates(config);
        const params = new URLSearchParams({ key: apiKey, q: `${latitude},${longitude}`, days: '1', alerts: 'yes' });
        const data = await this.fetchJson(`https://api.weatherapi.com/v1/forecast.json?${params}`);
        const current = data.current || {};
        const wind = windSpeedText(current.wind_kph, 'km/h');
        const alert = (data.alerts?.alert || []).find(
            item => !UI.shouldIgnoreWarning(
                item?.event || item?.headline
            )
        );
        const warning = alert ? { hasWarning: true, event: alert.event || alert.headline || '预警', headline: alert.headline || alert.desc || '', severity: alert.severity || 'unknown', color: 'unknown' } : null;
        return { weather: { temp: Number.isFinite(Number(current.temp_c)) ? `${Math.round(current.temp_c)}°` : '--°', desc: current.condition?.text || '未知', wind }, warning };
    },
    async fetchOpenWeatherMap(config) {
        const apiKey = SecretVault.recall('weather:openWeatherMap:apiKey') || SecretVault.recall('weather:apiKey');
        if (!apiKey) return this.notConfigured();
        const { latitude, longitude } = this.getCoordinates(config);
        const params = new URLSearchParams({ lat: String(latitude), lon: String(longitude), appid: apiKey, units: 'metric', lang: 'zh_cn' });
        const data = await this.fetchJson(`https://api.openweathermap.org/data/2.5/weather?${params}`);
        const current = data.main || {};
        const wind = windSpeedText(data.wind?.speed, 'm/s');
        return { weather: { temp: Number.isFinite(Number(current.temp)) ? `${Math.round(current.temp)}°` : '--°', desc: data.weather?.[0]?.description || '未知', wind }, warning: null };
    },
    notConfigured() {
        return { weather: { temp: '--°', desc: '未配置', wind: '' }, warning: null };
    },
    async fetchWeather(config = Store.getWeatherConfig()) {
        if (!config.location) return this.notConfigured();
        try {
            const provider = config.provider || 'qweather';
            if (provider === 'openMeteo') return await this.fetchOpenMeteo(config);
            if (provider === 'weatherApi') return await this.fetchWeatherApi(config);
            if (provider === 'openWeatherMap') return await this.fetchOpenWeatherMap(config);
            return await this.fetchQWeather(config);
        } catch (error) {
            void Logger.warn('天气服务请求失败', { module: 'weather', action: 'fetch', context: { provider: Store.getWeatherConfig().provider || 'qweather' } }, error);
            return { weather: { temp: 'ERR', desc: '天气获取失败', wind: '' }, warning: null };
        }
    }
};

const Dialog = {
    mask: null,
    resolveCurrent: null,
    dismissible: true,
    ensure() {
        if (this.mask) return this.mask;
        this.mask = document.getElementById('app-dialog');
        return this.mask;
    },
    iconSvg(type) {
        const icons = {
            info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>',
            warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
            danger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/></svg>'
        };
        return icons[type] || icons.info;
    },

    show({ title = '提示', message = '', html = '', type = 'info', wide = false, buttons = [{ text: '知道了', value: true, primary: true }], dismissible = true } = {}) {
        const mask = this.ensure();
        if (!mask) return Promise.resolve(null);
        this.dismissible = dismissible !== false;
        if (this.resolveCurrent) {
            this.resolveCurrent(null);
            this.resolveCurrent = null;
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
            iconEl.innerHTML = this.iconSvg(type);
            iconEl.className = `app-dialog-icon${type === 'warning' ? ' warning' : type === 'danger' ? ' danger' : ''}`;
        }
        if (footerEl) {
            footerEl.innerHTML = '';
            buttons.forEach((button) => {
                const el = document.createElement('button');
                el.type = 'button';
                el.className = `btn ${button.primary ? 'btn-primary' : 'btn-secondary'}`;
                el.textContent = button.text;
                el.addEventListener('click', () => this.close(button.value));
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
            this.resolveCurrent = resolve;
        });
    },
    close(value = null) {
        const mask = this.ensure();
        if (mask) {
            mask.classList.remove('active');
            mask.setAttribute('aria-hidden', 'true');
        }
        this.dismissible = true;
        if (this.resolveCurrent) {
            this.resolveCurrent(value);
            this.resolveCurrent = null;
        }
    },
    bindKeys() {
        document.addEventListener('keydown', (event) => {
            if (!this.mask?.classList.contains('active')) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                if (this.dismissible === false) return;
                this.close(null);
            } else if (event.key === 'Enter') {
                event.preventDefault();
                const primary = document.querySelector('#app-dialog-footer .btn-primary');
                primary?.click();
            }
        }, true);
    },
    alert(message, title = '提示', type = 'info') {
        return this.show({ title, message, type });
    },
    confirm(message, { title = '请确认', confirmText = '确定', cancelText = '取消', type = 'warning' } = {}) {
        return this.show({
            title,
            message,
            type,
            buttons: [
                { text: cancelText, value: false },
                { text: confirmText, value: true, primary: true }
            ]
        }).then((value) => value === true);
    }
};

const Onboarding = {
    dialogWindowSize: { width: 900, height: 620 },
    active: false,

    startStandalone({ returnTab = null } = {}) {
        this.active = true;
        document.body.classList.add('onboarding-window-mode');
        document.getElementById('onboarding-body')?.scrollTo(0, 0);
        const confirm = document.getElementById('onboarding-confirm');
        const primary = document.getElementById('btn-onboarding-weather');
        if (confirm && primary) {
            primary.disabled = !confirm.checked;
            confirm.addEventListener('change', () => {
                primary.disabled = !confirm.checked;
                if (confirm.checked) primary.focus({ preventScroll: true });
            });
        }
        document.getElementById('btn-onboarding-later')?.addEventListener('click', () => this.completeStandalone(returnTab, 'later'));
        primary?.addEventListener('click', () => this.completeStandalone(returnTab, 'weather'));
        this.bindOnboardingDrag();
    },

    async completeStandalone(returnTab, action) {
        AppData.onboardingCompleted = true;
        AppData.onboardingCompletedAt = new Date().toISOString();
        try {
            await Store.saveToRegistry(AppData);
        } catch (error) {
            void Logger.warn('保存引导完成状态失败', { module: 'onboarding', action: 'save' }, error);
        }
        const target = action === 'weather' ? 'weather' : returnTab;
        await WindowManager.broadcast('cb:config-updated');
        if (target) await WindowManager.broadcast('cb:open-settings', { tab: target });
        void Logger.info('完成首次使用引导', { module: 'onboarding', action: 'complete', context: { action, standalone: true } });
        await WindowManager.closeSelf();
    },

    bindOnboardingDrag() {
        const handle = document.getElementById('onboarding-drag-handle');
        const header = document.querySelector('.onboarding-header');
        if (!header || header.dataset.dragBound === '1') return;
        header.dataset.dragBound = '1';
        header.addEventListener('mousedown', (event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            void Neutralino.window.beginDrag(event.screenX, event.screenY).catch((error) => {
                void Logger.warn('窗口拖动失败', { module: 'onboarding', action: 'begin-drag' }, error);
            });
        });
        if (handle) handle.setAttribute('aria-hidden', 'true');
    },

    async openWindow({ returnTab = null } = {}) {
        if (WINDOW_MODE !== 'main') return;
        const params = new URLSearchParams({ window: 'onboarding' });
        if (returnTab) params.set('tab', returnTab);
        try {
            const ratio = getWindowPixelRatio();
            await Neutralino.window.create(`/index.html?${params.toString()}`, {
                title: 'ClassBroom 使用引导',
                icon: 'www/app.ico',
                width: Math.round(this.dialogWindowSize.width * ratio),
                height: Math.round(this.dialogWindowSize.height * ratio),
                minWidth: Math.round(640 * ratio),
                minHeight: Math.round(480 * ratio),
                resizable: true,
                borderless: true,
                transparent: true,
                center: true
            });
        } catch (error) {
            void Logger.warn('独立引导窗口创建失败', { module: 'onboarding', action: 'create-window' }, error);
        }
    }
};

const WindowManager = {
    async broadcast(event, data) {
        try {
            await Neutralino.events.broadcast(event, data);
        } catch (error) { }
    },
    async closeSelf() {
        await this.broadcast('cb:child-closed', { mode: WINDOW_MODE });
        try {
            await Neutralino.app.exit();
        } catch (error) {
            try {
                window.close();
            } catch (closeError) { }
        }
    },
    async openSettings({ tab = null } = {}) {
        if (WINDOW_MODE !== 'main') return;
        await UI.openSettingsPanel(tab);
    },
};

const ToggleSwitch = {
    registry: new Map(),
    bindAll(root = document) {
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
            this.registry.set(input.id || labelText, { input, button, sync });
            sync();
        });
    },
    syncAll() {
        this.registry.forEach((entry) => entry.sync());
    }
};

const SYSTEM_POLL_INTERVAL_MS = 30 * 1000;

const SYSTEM_ICONS = {
    wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><path d="M12 20h.01"/></svg>',
    wifiMedium: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><path d="M12 20h.01"/></svg>',
    wifiWeak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><path d="M12 20h.01"/></svg>',
    ethernet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="9" rx="2"/><path d="M7 16v4M17 16v4M7 11h10"/></svg>',
    offline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.55a10.94 10.94 0 0 1 3.5-2.4"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M12 20h.01"/></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
    volumeLow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
    mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>'
};

const SystemMonitor = {
    timer: null,
    inFlight: null,

    networkScript: String.raw`$ErrorActionPreference = 'SilentlyContinue'
$result = @{ connected = $false; name = ''; ssid = ''; type = ''; signal = 0; ipv4 = '' }
$wlan = netsh wlan show interfaces 2>$null
$ssidLine = $wlan | Select-String -Pattern '^\s*SSID\s*:\s*(.+)$' | Select-Object -First 1
$signalLine = $wlan | Select-String -Pattern '(\d{1,3})%\s*$' | Select-Object -First 1
if ($ssidLine) {
    $result.connected = $true
    $result.type = 'Wireless80211'
    $result.ssid = $ssidLine.Matches[0].Groups[1].Value.Trim()
    $result.name = 'WLAN'
    if ($signalLine) { $result.signal = [int]$signalLine.Matches[0].Groups[1].Value }
    $wifi = Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.PhysicalMediaType -match '802.11' } | Select-Object -First 1
    if ($wifi) {
        $result.name = [string]$wifi.Name
        $address = Get-NetIPAddress -InterfaceIndex $wifi.InterfaceIndex -AddressFamily IPv4 | Select-Object -First 1
        if ($address) { $result.ipv4 = [string]$address.IPAddress }
    }
} else {
    $ethernet = Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.PhysicalMediaType -notmatch '802.11' } | Select-Object -First 1
    if ($ethernet) {
        $result.connected = $true
        $result.type = 'Ethernet'
        $result.name = [string]$ethernet.Name
        $address = Get-NetIPAddress -InterfaceIndex $ethernet.InterfaceIndex -AddressFamily IPv4 | Select-Object -First 1
        if ($address) { $result.ipv4 = [string]$address.IPAddress }
    }
}
$result | ConvertTo-Json -Compress`,

    volumeInterop: String.raw`$interop = @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int NotImpl1();
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int NotImpl1();
    int NotImpl2();
    int GetChannelCount(out int count);
    int SetMasterVolumeLevel(float levelDb, Guid context);
    int SetMasterVolumeLevelScalar(float level, Guid context);
    int GetMasterVolumeLevel(out float levelDb);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float levelDb, Guid context);
    int SetChannelVolumeLevelScalar(uint channel, float level, Guid context);
    int GetChannelVolumeLevel(uint channel, out float levelDb);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

public static class SystemVolume {
    static IAudioEndpointVolume GetEndpoint() {
        var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
        IMMDevice device;
        enumerator.GetDefaultAudioEndpoint(0, 1, out device);
        var iid = typeof(IAudioEndpointVolume).GUID;
        object iface;
        device.Activate(ref iid, 23, IntPtr.Zero, out iface);
        return (IAudioEndpointVolume)iface;
    }

    public static int GetLevel() {
        float level;
        GetEndpoint().GetMasterVolumeLevelScalar(out level);
        return (int)Math.Round(level * 100);
    }

    public static bool IsMuted() {
        bool muted;
        GetEndpoint().GetMute(out muted);
        return muted;
    }

    public static void ToggleMute() {
        var endpoint = GetEndpoint();
        bool muted;
        endpoint.GetMute(out muted);
        endpoint.SetMute(!muted, Guid.Empty);
    }
}
'@
Add-Type -TypeDefinition $interop -ErrorAction Stop`,

    buildVolumeScript(toggle = false) {
        return [
            this.volumeInterop,
            toggle ? '[SystemVolume]::ToggleMute()' : '',
            '$level = [SystemVolume]::GetLevel()',
            '$muted = [SystemVolume]::IsMuted()',
            '@{ level = $level; muted = $muted } | ConvertTo-Json -Compress'
        ].filter((line) => line !== '').join('\n');
    },

    encodePowerShell(script) {
        let binary = '';
        for (let i = 0; i < script.length; i += 1) {
            const code = script.charCodeAt(i);
            binary += String.fromCharCode(code & 0xFF, code >> 8);
        }
        return btoa(binary);
    },

    async run(script) {
        const command = `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${this.encodePowerShell(script)}`;
        const result = await Neutralino.os.execCommand(command);
        if (result.exitCode !== 0) {
            throw new Error(String(result.stdErr || '').trim() || `PowerShell exited with ${result.exitCode}`);
        }
        return String(result.stdOut || '').trim().replace(/^\uFEFF/, '');
    },

    async readNetwork() {
        return JSON.parse(await this.run(this.networkScript));
    },

    async readVolume(toggle = false) {
        return JSON.parse(await this.run(this.buildVolumeScript(toggle)));
    },

    async refresh() {
        if (this.inFlight) return this.inFlight;
        const enabled = (key) => typeof UI !== 'undefined' && UI.isSystemBlockEnabled(key);
        this.inFlight = (async () => {
            const tasks = [];
            if (enabled('network')) {
                tasks.push(this.readNetwork()
                    .then((info) => { if (typeof UI !== 'undefined') UI.renderNetworkStatus(info); })
                    .catch((error) => {
                        void Logger.warn('网络状态获取失败', { module: 'system', action: 'network' }, error);
                        if (typeof UI !== 'undefined') UI.renderNetworkStatus(null);
                    }));
            }
            if (enabled('volume')) {
                tasks.push(this.readVolume()
                    .then((info) => { if (typeof UI !== 'undefined') UI.renderVolumeStatus(info); })
                    .catch((error) => {
                        void Logger.warn('音量获取失败', { module: 'system', action: 'volume' }, error);
                        if (typeof UI !== 'undefined') UI.renderVolumeStatus(null);
                    }));
            }
            if (tasks.length) await Promise.all(tasks);
        })();
        try {
            return await this.inFlight;
        } finally {
            this.inFlight = null;
        }
    },

    async toggleMute() {
        try {
            const info = await this.readVolume(true);
            if (typeof UI !== 'undefined') UI.renderVolumeStatus(info);
        } catch (error) {
            void Logger.warn('切换静音失败', { module: 'system', action: 'volume-toggle' }, error);
        }
    },

    start() {
        if (this.timer) return;
        void this.refresh();
        this.timer = setInterval(() => void this.refresh(), SYSTEM_POLL_INTERVAL_MS);
    },

    stop() {
        if (!this.timer) return;
        clearInterval(this.timer);
        this.timer = null;
    },

    sync() {
        if (typeof WINDOW_MODE !== 'undefined' && WINDOW_MODE !== 'main') return;
        const anyEnabled = typeof UI !== 'undefined' && ['network', 'volume'].some((key) => UI.isSystemBlockEnabled(key));
        if (anyEnabled) this.start();
        else this.stop();
    }
};

const Updater = {
    parseVersion(value) {
        const text = String(value || '').trim().replace(/^v/i, '');
        const match = text.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
        if (!match) return null;
        return [match[1], match[2], match[3]].map((part) => Number(part || 0));
    },

    compareVersions(latest, current) {
        const a = this.parseVersion(latest);
        const b = this.parseVersion(current);
        if (!a || !b) return 0;
        for (let i = 0; i < 3; i += 1) {
            if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
        }
        return 0;
    },

    async fetchRecentReleases(limit = 3) {
        const response = await fetch(APP_CONFIG.releasesApi, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        const releases = Array.isArray(payload) ? payload : payload?.releases;
        if (!Array.isArray(releases)) throw new Error('No releases');
        return releases
            .filter((release) => !release?.draft)
            .sort((a, b) => Date.parse(b.published_at || b.created_at || 0) - Date.parse(a.published_at || a.created_at || 0))
            .slice(0, limit);
    },

    async renderRecentReleases() {
        const container = UI.el.recentReleaseList;
        if (!container) return;
        try {
            const releases = await this.fetchRecentReleases();
            if (!releases.length) throw new Error('暂无发布记录');
            container.innerHTML = releases.map((release) => {
                const version = this.escapeHtml(String(release.tag_name || release.name || '未命名版本').trim());
                const name = this.escapeHtml(String(release.name || '').trim());
                const date = release.published_at ? new Date(release.published_at).toLocaleDateString('zh-CN') : '日期未知';
                const notes = String(release.body || '').trim();
                return `<div class="release-history-item" role="listitem"><div><b>${version}</b>${name && name !== release.tag_name ? `<span> · ${name}</span>` : ''}</div><div class="switch-hint"><time>${this.escapeHtml(date)}</time></div><button type="button" class="btn btn-secondary release-history-link" data-release-index="${releases.indexOf(release)}">查看详情</button></div>`;
            }).join('');
            container.querySelectorAll('[data-release-index]').forEach((button) => {
                button.addEventListener('click', () => {
                    const release = releases[Number(button.dataset.releaseIndex)];
                    if (!release) return;
                    const version = this.escapeHtml(String(release.tag_name || release.name || '未命名版本').trim());
                    const date = release.published_at ? new Date(release.published_at).toLocaleString('zh-CN') : '日期未知';
                    const body = String(release.body || '').trim();
                    const html = `<div class="release-detail-meta"><b>${version}</b><time>${this.escapeHtml(date)}</time></div><div class="update-notes release-detail-body">${body ? this.renderMarkdown(body) : '<p>该版本未提供发布说明。</p>'}</div>`;
                    void Dialog.show({ title: '发布详情', html, wide: true, type: 'info', buttons: [{ text: '关闭', value: true, primary: true }] });
                });
            });
        } catch (error) {
            container.innerHTML = `<div class="switch-hint is-error">${this.escapeHtml(error.message || '发布记录加载失败')}</div>`;
        }
    },

    async fetchLatest() {
        try {
            const response = await fetch(APP_CONFIG.releasesApi, {
                headers: { Accept: 'application/json' }
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const payload = await response.json();
            const releases = Array.isArray(payload) ? payload : payload?.releases;
            if (!Array.isArray(releases) || !releases.length) throw new Error('No releases');
            const latestVersion = Array.isArray(payload) ? '' : String(payload?.latest_version || '').trim();
            const data = (latestVersion && releases.find((release) =>
                !release?.draft && String(release?.tag_name || release?.name || '').trim() === latestVersion
            )) || ReleaseSelector.pickLatestRelease(releases);
            if (!data) throw new Error('No published releases');
            return {
                version: latestVersion || String(data.tag_name || data.name || '').trim(),
                name: String(data.name || '').trim(),
                notes: String(data.body || '').trim(),
                url: String(data.html_url || APP_CONFIG.releasesPage),
                publishedAt: data.published_at || null,
                prerelease: data.prerelease === true,
                assets: Array.isArray(data.assets) ? data.assets : []
            };
        } catch (error) {
            void Logger.warn('版本 API 获取失败，回退网页解析', { module: 'update', action: 'fetch-api' }, error);
            const response = await fetch(APP_CONFIG.releasesPage, { redirect: 'follow' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const finalUrl = response.url || '';
            const tagMatch = finalUrl.match(/\/tag\/([^/?#]+)/);
            if (!tagMatch) throw new Error('无法解析最新版本号');
            return {
                version: decodeURIComponent(tagMatch[1]),
                name: '',
                notes: '',
                url: finalUrl,
                publishedAt: null,
                assets: []
            };
        }
    },

    isInstallerAsset(asset) {
        if (!asset || !asset.name) return false;
        const lower = String(asset.name).toLowerCase();
        if (!lower.includes('setup') || !lower.endsWith('.exe')) return false;
        return !lower.includes('arm64') && !lower.includes('armhf');
    },

    pickInstaller(assets) {
        if (!Array.isArray(assets)) return null;
        const setups = assets.filter((asset) => this.isInstallerAsset(asset));
        if (!setups.length) return null;
        const os = String(window.NL_OS || '').toLowerCase();
        const arch = String(window.NL_ARCH || '').toLowerCase();
        const matched = setups.find((asset) => {
            const lower = asset.name.toLowerCase();
            const archHit = arch.includes('x64') ? lower.includes('x64') : arch.includes('arm') ? lower.includes('arm') : true;
            const osHit = os.includes('window') ? true : lower.includes(os);
            return archHit && osHit;
        });
        return matched || setups[0];
    },

    async downloadUpdate(installer, version) {
        const targetDir = await Store.getDownloadDir();
        const targetPath = await Neutralino.filesystem.getJoinedPath(targetDir, installer.name);
        const size = Number(installer.size) || 0;
        const sizeText = size ? `（${(size / 1024 / 1024).toFixed(1)} MB）` : '';
        this.setProgress(0, `正在下载 ClassBroom ${version} ${sizeText}`);
        try {
            const response = await fetch(installer.browser_download_url, { redirect: 'follow' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            let content = null;
            const total = Number(response.headers.get('content-length')) || size;
            if (response.body?.getReader) {
                const reader = response.body.getReader();
                const chunks = [];
                let received = 0;
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    received += value.byteLength;
                    const percent = total ? (received / total) * 100 : 0;
                    this.setProgress(percent, `正在下载 ${installer.name}${total ? ` ${percent.toFixed(0)}%` : ''}`);
                }
                content = new Uint8Array(received);
                let offset = 0;
                for (const chunk of chunks) {
                    content.set(chunk, offset);
                    offset += chunk.byteLength;
                }
            } else {
                content = new Uint8Array(await response.arrayBuffer());
                this.setProgress(100, `正在下载 ${installer.name} 100%`);
            }

            await Neutralino.filesystem.writeBinaryFile(targetPath, content.buffer);
        } finally {
            this.setProgress(null);
        }
        return targetPath;
    },

    setProgress(percent, text) {
        const bar = document.querySelector('#app-dialog-body .update-progress-bar');
        const label = document.querySelector('#app-dialog-body .update-progress-text');
        if (text && label) label.textContent = text;
        if (!bar) return;
        if (percent === null) {
            bar.classList.add('is-indeterminate');
            bar.style.width = '100%';
            return;
        }
        bar.classList.remove('is-indeterminate');
        bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    },
    
    async check({ silent = false } = {}) {
        const current = this.normalizeVersion(window.NL_APPVERSION);
        let failed = false;
        try {
            const latest = await this.fetchLatest();
            const delta = this.compareVersions(latest.version, current);
            AppData.latestKnownVersion = this.normalizeVersion(latest.version);
            AppData.lastUpdateCheckAt = new Date().toISOString();
            const hasUpdate = delta > 0;
            if (hasUpdate && !silent) {
                await this.ensureDialogVisible();
                await this.promptUpdate(latest, current);
            }
            return hasUpdate;
        } catch (error) {
            failed = true;
            void Logger.warn('版本检查失败', { module: 'update', action: 'check' }, error);
            if (!silent && typeof UI !== 'undefined') UI.setUpdateStatus('检查更新失败，请稍后重试', 'is-error');
            return null;
        } finally {
            try {
                await Store.saveToRegistry(AppData);
            } catch (error) {
                void Logger.warn('保存检查时间失败', { module: 'update', action: 'persist' }, error);
            }
            if (typeof UI !== 'undefined' && !failed) UI.renderAboutUpdateState();
        }
    },

    async ensureDialogVisible() {
        if (typeof UI === 'undefined' || WINDOW_MODE !== 'main') return;
        if (UI.windowVisible !== true) await UI.showMainWindow();
    },

    async promptUpdate(latest, current) {
        const notes = latest.notes
            ? `<div class="update-notes">${this.renderMarkdown(latest.notes.slice(0, 4000))}</div>`
            : '<div class="update-meta-line">该版本未提供更新说明。</div>';
        const installer = this.pickInstaller(latest.assets);
        const html = `
            <div class="update-dialog">
                <div class="update-meta-line">当前版本 <b>v${this.escapeHtml(current || '未知')}</b> → 最新版本 <b>${this.escapeHtml(this.normalizeVersion(latest.version))}</b></div>
                ${notes}
                ${installer ? `<div class="update-progress" hidden><div class="update-progress-track"><div class="update-progress-bar is-indeterminate"></div></div><div class="update-progress-text"></div></div>` : ''}
            </div>`;
        const buttons = [{ text: '稍后提醒', value: false }];
        if (installer) buttons.push({ text: '下载更新', value: 'download' });
        buttons.push({ text: '前往发布页', value: 'page', primary: !installer });
        const action = await Dialog.show({ title: '发现新版本', html, wide: true, type: 'info', buttons });
        if (action === 'page') await this.openReleasePage(latest.url);
        if (action === 'download') await this.downloadAndInstall(installer, latest);
    },

    async downloadAndInstall(installer, latest) {
        const progress = document.querySelector('#app-dialog-body .update-progress');
        if (progress) progress.hidden = false;
        let path;
        try {
            path = await this.downloadUpdate(installer, latest.version);
        } catch (error) {
            void Logger.error('下载更新失败', { module: 'update', action: 'download' }, error);
            await Dialog.alert(`下载更新失败，可前往发布页手动下载。\n${error.message || error}`, '下载失败', 'warning');
            return;
        }
        const launch = await Dialog.show({
            title: '下载完成',
            message: `安装包已保存到：\n${path}\n\n是否立即运行安装程序？运行后应用将退出`,
            type: 'info',
            buttons: [
                { text: '仅保存', value: false },
                { text: '立即安装', value: true, primary: true }
            ]
        });
        if (launch !== true) return;
        try {
            await Neutralino.os.execCommand(`"${path}"`);
        } catch (error) {
            void Logger.error('启动安装程序失败', { module: 'update', action: 'install' }, error);
            await Dialog.alert(`无法启动安装程序，请手动运行：\n${path}`, '启动失败', 'warning');
            return;
        }
        await App.shutdown('update-install');
    },

    normalizeVersion(value) {
        return String(value || '').trim().replace(/^v+/i, '');
    },

    renderInline(text) {
        let out = this.escapeHtml(text);
        out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
        out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        out = out.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
        out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
        return out;
    },

    renderMarkdown(text) {
        const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
        const html = [];
        let list = null;
        let inCode = false;
        let alertType = null;
        let alertLines = [];
        const alertTitles = { NOTE: '注意', TIP: '提示', IMPORTANT: '重要', WARNING: '警告', CAUTION: '破坏性更新提示（Breaking Changes）' };
        const closeList = () => {
            if (list) { html.push(`</${list}>`); list = null; }
        };
        const flushAlert = () => {
            if (!alertType) return;
            closeList();
            const body = this.renderMarkdown(alertLines.join('\n'));
            html.push(`<div class="markdown-alert markdown-alert-${alertType.toLowerCase()}"><div class="markdown-alert-title">${this.escapeHtml(alertTitles[alertType])}</div>${body}</div>`);
            alertType = null;
            alertLines = [];
        };
        for (let index = 0; index < lines.length; index += 1) {
            const line = lines[index];
            const trimmed = line.trim();

            if (alertType) {
                const quote = line.match(/^\s*>\s?(.*)$/);
                if (quote) { alertLines.push(quote[1]); continue; }
                flushAlert();
            }

            if (/^\s*```/.test(line)) {
                closeList();
                html.push(inCode ? '</code></pre>' : '<pre><code>');
                inCode = !inCode;
                continue;
            }
            if (inCode) { html.push(`${this.escapeHtml(line)}\n`); continue; }

            const alert = trimmed.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i);
            if (alert) {
                closeList();
                alertType = alert[1].toUpperCase();
                continue;
            }

            if (/^>/.test(trimmed)) {
                closeList();
                const quoteLines = [];
                while (index < lines.length) {
                    const quote = lines[index].match(/^\s*>\s?(.*)$/);
                    if (!quote) break;
                    quoteLines.push(quote[1]);
                    index += 1;
                }
                index -= 1;
                html.push(`<blockquote>${this.renderMarkdown(quoteLines.join('\n'))}</blockquote>`);
                continue;
            }

            if (!trimmed) { closeList(); continue; }
            const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
            if (heading) {
                closeList();
                const level = Math.min(6, heading[1].length + 2);
                html.push(`<h${level}>${this.renderInline(heading[2])}</h${level}>`);
                continue;
            }
            const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
            if (bullet) {
                if (list !== 'ul') { closeList(); html.push('<ul>'); list = 'ul'; }
                html.push(`<li>${this.renderInline(bullet[1])}</li>`);
                continue;
            }
            const ordered = trimmed.match(/^\d+[.)]\s+(.*)$/);
            if (ordered) {
                if (list !== 'ol') { closeList(); html.push('<ol>'); list = 'ol'; }
                html.push(`<li>${this.renderInline(ordered[1])}</li>`);
                continue;
            }
            closeList();
            html.push(`<p>${this.renderInline(trimmed)}</p>`);
        }
        flushAlert();
        closeList();
        if (inCode) html.push('</code></pre>');
        return html.join('');
    },

    async openReleasePage(url) {
        try {
            await Neutralino.os.open(url || APP_CONFIG.releasesPage);
        } catch (error) {
            void Logger.error('打开发布页失败', { module: 'update', action: 'open' }, error);
            await Dialog.alert('无法打开浏览器，请手动访问：\n' + (url || APP_CONFIG.releasesPage), '打开失败', 'warning');
        }
    },

    escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    
    scheduleStartupCheck(delay = 6000) {
        const last = Date.parse(AppData.lastUpdateCheckAt || '') || 0;
        if (Date.now() - last < APP_CONFIG.updateCheckIntervalMs) return;
        setTimeout(() => { void this.check({ silent: true }); }, delay);
    }
};

const CustomSelect = {
    registry: new Map(),
    initAll() {
        document.querySelectorAll('.custom-select[data-input]').forEach((el) => this.init(el));
        document.querySelectorAll('select[id]').forEach((select) => {
            if (select.dataset.customSelectSource === '1') return;
            const root = document.createElement('div');
            root.id = `custom-select-${select.id}`;
            root.className = 'custom-select native-custom-select';
            root.dataset.input = select.id;
            const label = select.labels?.[0];
            const labelText = label
                ? Array.from(label.childNodes).filter((node) => node !== select).map((node) => node.textContent.trim()).join(' ').trim()
                : '';
            if (labelText) root.dataset.placeholder = labelText;
            select.classList.add('native-select-source');
            select.dataset.customSelectSource = '1';
            select.tabIndex = -1;
            select.setAttribute('aria-hidden', 'true');
            select.insertAdjacentElement('afterend', root);
            const instance = this.init(root);
            if (instance) {
                instance.nativeSelect = true;
                instance.reference = select;
                instance.refreshNativeOptions();
                instance.trigger.id = `custom-trigger-${select.id}`;
                instance.trigger.setAttribute('aria-label', select.getAttribute('aria-label') || labelText || '选择选项');
                select.labels?.forEach((item) => { item.htmlFor = instance.trigger.id; });
            }
        });
    },
    init(root) {
        if (!root || root.dataset.customSelectBound === '1') return null;
        root.dataset.customSelectBound = '1';
        const inputId = root.dataset.input;
        const hidden = inputId ? document.getElementById(inputId) : null;
        const placeholder = root.dataset.placeholder || '请选择';

        root.innerHTML = '';
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'custom-select-trigger';
        trigger.setAttribute('role', 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        const label = document.createElement('span');
        label.className = 'custom-select-label';
        const arrow = document.createElement('i');
        arrow.className = 'custom-select-arrow';
        trigger.append(label, arrow);

        const panel = document.createElement('div');
        panel.className = 'custom-select-panel';
        panel.id = `${root.id || inputId}-options`;
        trigger.setAttribute('aria-controls', panel.id);
        panel.setAttribute('role', 'listbox');
        root.append(trigger, panel);

        const instance = {
            root, trigger, label, panel, hidden, placeholder,
            nativeSelect: false,
            reference: null,
            focusedIndex: -1,
            options: [],
            setOptions(options) {
                this.options = Array.isArray(options) ? options.slice() : [];
                this.render();
            },
            render() {
                if (this.nativeSelect && hidden) {
                    this.options = Array.from(hidden.options).map((option) => ({
                        value: option.value,
                        label: option.textContent.trim(),
                        disabled: option.disabled
                    }));
                }
                panel.innerHTML = '';
                const current = this.getValue();
                this.options.forEach((option, index) => {
                    const item = document.createElement('div');
                    item.className = 'custom-select-option';
                    item.id = `${panel.id}-option-${index}`;
                    item.dataset.optionIndex = String(index);
                    item.setAttribute('role', 'option');
                    item.dataset.value = option.value;
                    item.textContent = option.label;
                    item.setAttribute('aria-disabled', option.disabled ? 'true' : 'false');
                    if (option.disabled) item.classList.add('disabled');
                    const selected = option.value === current;
                    if (selected) {
                        item.classList.add('selected');
                    }
                    item.setAttribute('aria-selected', selected ? 'true' : 'false');
                    item.addEventListener('click', (event) => {
                        event.stopPropagation();
                        if (option.disabled || hidden?.disabled) {
                            this.close();
                            return;
                        }
                        this.setValue(option.value, true);
                        this.close();
                        trigger.focus({ preventScroll: true });
                    });
                    panel.appendChild(item);
                });
                this.syncLabel();
                this.syncDisabled();
                if (root.classList.contains('open')) this.position();
            },
            refreshNativeOptions() {
                if (this.nativeSelect) this.render();
            },
            getValue() {
                return hidden ? hidden.value : '';
            },
            setValue(value, emit = false) {
                if (hidden) hidden.value = value;
                this.syncLabel();
                panel.querySelectorAll('.custom-select-option').forEach((item) => {
                    const selected = item.dataset.value === value;
                    item.classList.toggle('selected', selected);
                    item.setAttribute('aria-selected', selected ? 'true' : 'false');
                });
                if (emit) {
                    hidden?.dispatchEvent(new Event('change', { bubbles: true }));
                }
            },
            syncLabel() {
                const current = this.getValue();
                const matched = this.options.find((option) => option.value === current);
                label.textContent = matched ? matched.label : placeholder;
                label.classList.toggle('placeholder', !matched);
            },
            syncDisabled() {
                const disabled = Boolean(hidden?.disabled);
                trigger.disabled = disabled;
                root.classList.toggle('disabled', disabled);
                trigger.setAttribute('aria-disabled', disabled ? 'true' : 'false');
            },
            focusOption(direction) {
                const options = Array.from(panel.querySelectorAll('.custom-select-option:not(.disabled)'));
                if (!options.length) return;
                const current = options.findIndex((option) => Number(option.dataset.optionIndex) === this.focusedIndex);
                const next = current < 0
                    ? (direction > 0 ? 0 : options.length - 1)
                    : (current + direction + options.length) % options.length;
                options.forEach((option) => option.classList.remove('focused'));
                const active = options[next];
                this.focusedIndex = Number(active.dataset.optionIndex);
                active.classList.add('focused');
                trigger.setAttribute('aria-activedescendant', active.id);
                active.scrollIntoView({ block: 'nearest' });
            },
            selectFocusedOption() {
                const active = panel.querySelector(`[data-option-index="${this.focusedIndex}"]`);
                active?.click();
            },
            open() {
                this.render();
                if (trigger.disabled) return;
                CustomSelect.closeAll(instance);

                if (panel.parentElement !== document.body) document.body.appendChild(panel);
                panel.hidden = false;
                panel.classList.add('is-open');
                panel.style.display = 'block';
                root.classList.add('open');
                CustomSelect.syncBodyState();
                trigger.setAttribute('aria-expanded', 'true');
                const selected = this.options.findIndex((option) => option.value === this.getValue() && !option.disabled);
                this.focusedIndex = selected >= 0 ? selected : -1;
                if (selected >= 0) {
                    const active = panel.querySelector(`[data-option-index="${selected}"]`);
                    active?.classList.add('focused');
                    if (active) trigger.setAttribute('aria-activedescendant', active.id);
                }
                this.position();
            },

            position() {
                if (!root.classList.contains('open')) return;
                panel.hidden = false;
                const offsetParent = panel.offsetParent;
                const parentRect = offsetParent && offsetParent !== document.body
                    ? offsetParent.getBoundingClientRect()
                    : { left: 0, top: 0 };
                const rect = root.getBoundingClientRect();
                const viewportHeight = window.innerHeight;
                const viewportWidth = window.innerWidth;
                const gap = 4;
                const edge = 6;
                const contentHeight = panel.scrollHeight || (this.options.length || 1) * 34 + 8;
                const maxAvailable = Math.max(96, viewportHeight - edge * 2);
                const panelHeight = Math.min(264, contentHeight, maxAvailable);
                const spaceBelow = viewportHeight - rect.bottom - gap - edge;
                const spaceAbove = rect.top - gap - edge;
                const dropUp = spaceBelow < panelHeight && spaceAbove > spaceBelow;
                const height = Math.min(panelHeight, dropUp ? spaceAbove : spaceBelow, maxAvailable);
                const anchor = this.reference;
                const anchorWidth = anchor ? anchor.getBoundingClientRect().width : rect.width;
                const maxWidth = Math.max(0, viewportWidth - edge * 2);
                panel.style.width = 'max-content';
                panel.style.maxWidth = `${maxWidth}px`;
                const panelWidth = Math.min(maxWidth, Math.max(rect.width, anchorWidth, panel.getBoundingClientRect().width));
                root.classList.toggle('drop-up', dropUp);
                panel.classList.toggle('cb-drop-up', dropUp);
                panel.style.width = `${Math.round(panelWidth)}px`;
                panel.style.maxHeight = `${Math.max(72, Math.round(height))}px`;
                const top = dropUp
                    ? Math.max(edge, Math.round(rect.top - gap - height))
                    : Math.round(rect.bottom + gap);
                const left = Math.min(Math.max(edge, Math.round(rect.left)), viewportWidth - Math.round(panelWidth) - edge);
                panel.style.top = `${top - parentRect.top}px`;
                panel.style.left = `${Math.max(edge, left) - parentRect.left}px`;
            },
            close() {
                root.classList.remove('open', 'drop-up');
                panel.classList.remove('is-open');
                panel.style.display = 'none';
                panel.hidden = true;
                trigger.setAttribute('aria-expanded', 'false');
                trigger.removeAttribute('aria-activedescendant');
                this.focusedIndex = -1;
                CustomSelect.syncBodyState();
            },
            toggle() {
                if (root.classList.contains('open')) this.close();
                else this.open();
            }
        };

        trigger.addEventListener('click', (event) => {
            event.stopPropagation();
            instance.toggle();
        });
        trigger.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (!root.classList.contains('open')) instance.open();
                instance.focusOption(event.key === 'ArrowDown' ? 1 : -1);
            } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (root.classList.contains('open')) instance.selectFocusedOption();
                else instance.open();
            } else if (event.key === 'Escape') {
                instance.close();
            }
        });
        panel.addEventListener('click', (event) => event.stopPropagation());
        hidden?.addEventListener('change', () => {
            instance.syncLabel();
            instance.syncDisabled();
        });

        this.registry.set(root.id || inputId, instance);
        if (inputId) this.registry.set(inputId, instance);
        instance.syncLabel();
        return instance;
    },
    get(key) {
        return this.registry.get(key);
    },
    setOptions(key, options) {
        const instance = this.registry.get(key);
        if (instance) instance.setOptions(options);
    },
    setValue(key, value, emit = false) {
        const instance = this.registry.get(key);
        if (instance) instance.setValue(value, emit);
    },
    refreshNativeSelect(key) {
        this.registry.get(key)?.refreshNativeOptions();
    },
    sync(key) {
        const instance = this.registry.get(key);
        if (!instance) return;
        if (instance.nativeSelect) instance.refreshNativeOptions();
        else {
            instance.syncLabel();
            instance.syncDisabled();
        }
    },
    syncAll() {
        new Set(this.registry.values()).forEach((instance) => {
            if (instance.nativeSelect) instance.refreshNativeOptions();
            else {
                instance.syncLabel();
                instance.syncDisabled();
            }
        });
    },
    closeAll(except = null) {
        this.registry.forEach((instance) => {
            if (instance !== except) instance.close();
        });
        this.syncBodyState();
    },
    syncBodyState() {
        const anyOpen = Array.from(new Set(this.registry.values()))
            .some((instance) => instance.root.classList.contains('open'));
        document.body.classList.toggle('custom-select-open', anyOpen);
    },
    repositionOpen() {
        this.registry.forEach((instance) => {
            if (instance.root.classList.contains('open')) instance.position();
        });
    },
    bindGlobal() {
        if (this.globalBound) return;
        this.globalBound = true;
        document.addEventListener('click', (event) => {
            const target = event.target;
            if (target instanceof Element && target.closest('.custom-select.open, .custom-select-panel.is-open')) return;
            this.closeAll();
        }, true);
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') this.closeAll();
        }, true);
        window.addEventListener('resize', () => this.repositionOpen());
        document.addEventListener('scroll', (event) => {
            const target = event.target;
            if (target instanceof Node && target.nodeType === 1 && target.closest?.('.custom-select-panel')) return;
            if (target instanceof Element && target.closest?.('.settings-body')) return;
            this.closeAll();
        }, true);
    }
};

const CustomDatePicker = {
    instances: new Map(),
    bound: false,
    initAll() {
        document.querySelectorAll('input[type="date"][id]').forEach((input) => this.init(input));
        if (this.bound) return;
        this.bound = true;
        document.addEventListener('click', (event) => {
            const target = event.target;
            if (target instanceof Element && target.closest('.custom-date-picker')) return;
            this.closeAll();
        }, true);
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') this.closeAll();
        });
    },
    parse(value) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
        return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
    },
    formatDate(value) {
        return Schedule.formatDisplayDate(value);
    },
    dateKey(date) {
        const pad = (part) => String(part).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    },
    init(input) {
        if (input.dataset.customDatePicker === '1') return this.instances.get(input.id);
        input.dataset.customDatePicker = '1';
        input.classList.add('custom-date-source');
        input.tabIndex = -1;
        input.setAttribute('aria-hidden', 'true');

        const root = document.createElement('span');
        root.className = 'custom-date-picker';
        const trigger = document.createElement('button');
        trigger.id = `custom-date-${input.id}`;
        trigger.type = 'button';
        trigger.className = 'custom-date-trigger';
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.setAttribute('aria-expanded', 'false');
        const label = input.labels?.[0]?.textContent.trim().replace(/\s+/g, ' ');
        trigger.setAttribute('aria-label', label || '选择日期');

        const calendar = document.createElement('div');
        calendar.className = 'custom-date-calendar';
        calendar.setAttribute('role', 'dialog');
        calendar.setAttribute('aria-label', '选择日期');
        root.append(trigger, calendar);
        input.insertAdjacentElement('afterend', root);
        input.labels?.forEach((item) => {
            item.htmlFor = trigger.id;
        });

        const instance = {
            input, root, trigger, calendar,
            viewDate: this.parse(input.value) || new Date(),
            sync() {
                const date = CustomDatePicker.parse(input.value);
                trigger.textContent = date
                    ? CustomDatePicker.formatDate(date)
                    : '选择日期';
                this.render();
            },
            render() {
                calendar.replaceChildren();
                const year = this.viewDate.getFullYear();
                const month = this.viewDate.getMonth();
                const header = document.createElement('div');
                header.className = 'custom-date-calendar-header';
                const previous = document.createElement('button');
                previous.type = 'button';
                previous.className = 'custom-date-nav';
                previous.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
                previous.setAttribute('aria-label', '上个月');
                previous.addEventListener('click', () => this.changeMonth(-1));
                const monthLabel = document.createElement('span');
                monthLabel.className = 'custom-date-month';
                monthLabel.textContent = `${year}年${month + 1}月`;
                const next = document.createElement('button');
                next.type = 'button';
                next.className = 'custom-date-nav';
                next.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
                next.setAttribute('aria-label', '下个月');
                next.addEventListener('click', () => this.changeMonth(1));
                header.append(previous, monthLabel, next);

                const weekdays = document.createElement('div');
                weekdays.className = 'custom-date-weekdays';
                ['一', '二', '三', '四', '五', '六', '日'].forEach((day) => {
                    const item = document.createElement('span');
                    item.className = 'custom-date-weekday';
                    item.textContent = day;
                    weekdays.appendChild(item);
                });
                const days = document.createElement('div');
                days.className = 'custom-date-days';
                const firstDay = new Date(year, month, 1);
                const startOffset = (firstDay.getDay() + 6) % 7;
                const todayKey = CustomDatePicker.dateKey(new Date());
                for (let index = 0; index < 42; index += 1) {
                    const date = new Date(year, month, index - startOffset + 1);
                    const key = CustomDatePicker.dateKey(date);
                    const dayButton = document.createElement('button');
                    dayButton.type = 'button';
                    dayButton.className = 'custom-date-day';
                    dayButton.textContent = String(date.getDate());
                    dayButton.setAttribute('aria-label', key);
                    if (date.getMonth() !== month) dayButton.classList.add('outside-month');
                    if (key === todayKey) dayButton.classList.add('today');
                    if (key === input.value) {
                        dayButton.classList.add('selected');
                        dayButton.setAttribute('aria-pressed', 'true');
                    }
                    dayButton.addEventListener('click', () => this.select(key));
                    days.appendChild(dayButton);
                }

                const actions = document.createElement('div');
                actions.className = 'custom-date-actions';
                [['今天', () => this.select(todayKey)], ['清除', () => this.select('')]].forEach(([text, action]) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'custom-date-action';
                    button.textContent = text;
                    button.addEventListener('click', action);
                    actions.appendChild(button);
                });
                calendar.append(header, weekdays, days, actions);
            },
            changeMonth(offset) {
                this.viewDate = new Date(this.viewDate.getFullYear(), this.viewDate.getMonth() + offset, 1);
                this.render();
            },
            select(value) {
                input.value = value;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                this.sync();
                this.close();
            },
            position() {
                const rect = trigger.getBoundingClientRect();
                const width = 280;
                const height = calendar.offsetHeight || 330;
                const left = Math.max(6, Math.min(rect.left, window.innerWidth - width - 6));
                const top = rect.bottom + height <= window.innerHeight - 6
                    ? rect.bottom + 4
                    : Math.max(6, rect.top - height - 4);
                const offsetParent = calendar.offsetParent;
                const parentRect = offsetParent && offsetParent !== document.body
                    ? offsetParent.getBoundingClientRect()
                    : { left: 0, top: 0 };
                calendar.style.left = `${left - parentRect.left}px`;
                calendar.style.top = `${top - parentRect.top}px`;
            },
            open() {
                CustomDatePicker.closeAll(this);
                this.viewDate = CustomDatePicker.parse(input.value) || new Date();
                this.render();
                root.classList.add('open');
                trigger.setAttribute('aria-expanded', 'true');
                this.position();
            },
            close() {
                root.classList.remove('open');
                trigger.setAttribute('aria-expanded', 'false');
            }
        };
        trigger.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (root.classList.contains('open')) instance.close();
            else instance.open();
        });
        input.addEventListener('change', () => setTimeout(() => instance.sync(), 0));
        window.addEventListener('resize', () => {
            if (root.classList.contains('open')) instance.position();
        });
        instance.sync();
        this.instances.set(input.id, instance);
        return instance;
    },
    closeAll(except = null) {
        this.instances.forEach((instance) => {
            if (instance !== except) instance.close();
        });
    },
    syncAll() {
        this.instances.forEach((instance) => instance.sync());
    }
};

const UI = {
    el: {
        viewMain: document.getElementById('view-main'),
        viewSettings: document.getElementById('view-settings'),
        viewOnboarding: document.getElementById('view-onboarding'),
        settingsBody: document.querySelector('.settings-body'),
        settingsHeader: document.getElementById('settings-header'),
        settingsActions: document.getElementById('settings-actions'),
        themeSelectWrap: document.getElementById('theme-select-wrap'),
        timeline: document.getElementById('timeline'),
        clockBlock: document.getElementById('clock-block'),
        dateBlock: document.getElementById('date-block'),
        weather: document.getElementById('weather'),
        networkBlock: document.getElementById('network-block'),
        networkIcon: document.getElementById('network-icon'),
        volumeBlock: document.getElementById('volume-block'),
        volumeIcon: document.getElementById('volume-icon'),
        settingsPanel: document.getElementById('settings-panel'),
        blockOrderList: document.getElementById('block-order-list'),
        btnSettings: document.getElementById('btn-settings'),
        btnRefresh: document.getElementById('btn-refresh'),
        refreshHint: document.getElementById('refresh-hint'),
        btnClose: document.getElementById('btn-close'),
        btnCloseSettings: document.getElementById('btn-close-settings'),
        btnImportConfig: document.getElementById('btn-import-config'),
        btnExportConfig: document.getElementById('btn-export-config'),
        dropOverlay: document.getElementById('config-drop-overlay'),
        inputApiHost: document.getElementById('input-api-host'),
        inputWeatherProvider: document.getElementById('input-weather-provider'),
        inputLocationQuery: document.getElementById('input-location-query'),
        btnSearchLocation: document.getElementById('btn-search-location'),
        btnLocateByIp: document.getElementById('btn-locate-by-ip'),
        inputGeocodingResult: document.getElementById('input-geocoding-result'),
        locationSearchStatus: document.getElementById('location-search-status'),
        inputWeatherApiKey: document.getElementById('input-weather-api-key'),
        btnOpenWeatherProvider: document.getElementById('btn-open-weather-provider'),
        weatherProviderHint: document.getElementById('weather-provider-hint'),
        weatherApiHostGroup: document.getElementById('weather-api-host-group'),
        weatherQWeatherGuide: document.getElementById('weather-qweather-guide'),
        weatherJwtSection: document.getElementById('weather-jwt-section'),
        weatherApiKeySection: document.getElementById('weather-api-key-section'),
        inputLocation: document.getElementById('input-location'),
        inputLongitude: document.getElementById('input-longitude'),
        inputLatitude: document.getElementById('input-latitude'),
        inputRealLocation: document.getElementById('input-real-location'),
        inputKid: document.getElementById('input-kid'),
        inputSub: document.getElementById('input-sub'),
        inputIss: document.getElementById('input-iss'),
        inputPrivateKey: document.getElementById('input-private-key'),
        inputAutoStart: document.getElementById('input-autostart'),
        inputLaunchEnabled: document.getElementById('input-launch-enabled'),
        inputLaunchTime: document.getElementById('input-launch-time'),
        inputTheme: document.getElementById('input-theme'),
        inputWeatherRefreshMinutes: document.getElementById('input-weather-refresh-minutes'),
        customBottomText: document.getElementById('custom-bottom-info'),
        inputProfileShowWeather: document.getElementById('input-profile-show-weather'),
        inputProfileShowTimeline: document.getElementById('input-profile-show-timeline'),
        inputProfileShowNetwork: document.getElementById('input-profile-show-network'),
        inputProfileShowVolume: document.getElementById('input-profile-show-volume'),
        inputProfileShowClock: document.getElementById('input-profile-show-clock'),
        inputProfileShowDate: document.getElementById('input-profile-show-date'),
        inputProfileShowCourseTime: document.getElementById('input-profile-show-course-time'),
        inputProfileShowBottom: document.getElementById('input-profile-show-bottom'),
        inputProfileShowSeconds: document.getElementById('input-profile-show-seconds'),
        inputProfileBottomText: document.getElementById('input-profile-bottom-text'),
        inputBottomOffset: document.getElementById('input-bottom-offset'),
        bottomOffsetLabel: document.getElementById('bottom-offset-label'),
        bottomAlignGroup: document.getElementById('bottom-align-group'),
        inputCountdownName: document.getElementById('input-countdown-name'),
        inputCountdownDate: document.getElementById('input-countdown-date'),
        inputBottomFontSize: document.getElementById('input-bottom-font-size'),
        inputCourseFont: document.getElementById('input-course-font'),
        inputCourseFontSize: document.getElementById('input-course-font-size'),        inputFontFamily: document.getElementById('input-font-family'),
        inputFontSizeScale: document.getElementById('input-font-size-scale'),
        fontSizeScaleLabel: document.getElementById('font-size-scale-label'),
        inputUiScale: document.getElementById('input-ui-scale'),
        inputUiScaleShortcuts: document.getElementById('input-ui-scale-shortcuts'),
        uiScaleLabel: document.getElementById('ui-scale-label'),
        inputMainHeightPercent: document.getElementById('input-main-height-percent'),
        mainHeightPercentLabel: document.getElementById('main-height-percent-label'),
        inputSnapToTop: document.getElementById('input-snap-to-top'),
        inputAlwaysOnTop: document.getElementById('input-always-on-top'),
        inputWindowOpacity: document.getElementById('input-window-opacity'),
        windowOpacityLabel: document.getElementById('window-opacity-label'),
        inputMainWindowWidth: document.getElementById('input-main-window-width'),
        mainWindowWidthLabel: document.getElementById('main-window-width-label'),
        courseFontSizeLabel: document.getElementById('course-font-size-label'),
        bottomFontSizeLabel: document.getElementById('bottom-font-size-label'),
        fontPreview: document.getElementById('font-preview'),
        fontPreviewCourse: document.getElementById('font-preview-course'),
        fontPreviewCourseMeta: document.getElementById('font-preview-course-meta'),
        fontPreviewUi: document.getElementById('font-preview-ui'),
        fontPreviewUiMeta: document.getElementById('font-preview-ui-meta'),
        inputBottomColor: document.getElementById('input-bottom-color'),
        inputBottomOffset: document.getElementById('input-bottom-offset'),
        subjectList: document.getElementById('subject-list'),
        inputNewSubject: document.getElementById('input-new-subject'),
        btnAddSubject: document.getElementById('btn-add-subject'),
        aboutVersion: document.getElementById('about-version'),
        updateStatus: document.getElementById('about-update-status'),
        btnCheckUpdate: document.getElementById('btn-check-update'),
        btnOpenReleases: document.getElementById('btn-open-releases'),
        aboutWikiLink: document.getElementById('about-wiki-link'),
        btnTestWeather: document.getElementById('btn-test-weather'),
        weatherTestStatus: document.getElementById('weather-test-status'),
        recentReleaseList: document.getElementById('recent-release-list'),
        inputLogLevel: document.getElementById('input-log-level'),
        btnOpenLog: document.getElementById('btn-open-log'),
        btnOpenLogFolder: document.getElementById('btn-open-log-folder'),
        inputExperimentalCourseAdjust: document.getElementById('input-experimental-course-adjust'),
        inputExperimentalAutoClassMode: document.getElementById('input-experimental-auto-class-mode'),
        inputExperimentalClassProgressHeight: document.getElementById('input-experimental-class-progress-height'),
        experimentalClassProgressHeightLabel: document.getElementById('experimental-class-progress-height-label'),
        inputSettingsAlwaysOnTop: document.getElementById('input-settings-always-on-top'),
        classProgressMode: document.getElementById('class-progress-mode'),
        classProgressFill: document.getElementById('class-progress-fill'),
        classProgressName: document.getElementById('class-progress-name'),
        classProgressMeta: document.getElementById('class-progress-meta'),
        daySelector: document.getElementById('day-selector'),
        inputFullTempToggle: document.getElementById('input-full-temp-toggle'),
        btnCourseMore: document.getElementById('btn-course-more'),
        courseMorePanel: document.getElementById('course-more-panel'),
        btnTemporaryCourses: document.getElementById('btn-temporary-courses'),
        temporaryCourseView: document.getElementById('temporary-course-view'),
        btnTemporaryBack: document.getElementById('btn-temporary-back'),
        btnTemporaryPrev: document.getElementById('btn-temporary-prev'),
        btnTemporaryNext: document.getElementById('btn-temporary-next'),
        inputTemporaryDate: document.getElementById('input-temporary-date'),
        temporaryCourseDateLabel: document.getElementById('temporary-course-date-label'),
        btnTemporaryFull: document.getElementById('btn-temporary-full'),
        btnTemporarySingle: document.getElementById('btn-temporary-single'),
        temporaryCourseList: document.getElementById('temporary-course-list'),
        btnTemporaryClear: document.getElementById('btn-temporary-clear'),
        btnTemporaryAdd: document.getElementById('btn-temporary-add'),

        cycleWeekCount: document.getElementById('input-cycle-week-count'),
        cycleStartDate: document.getElementById('input-cycle-start-date'),
        cycleWeekSelector: document.getElementById('cycle-week-selector'),
        courseDaySummary: document.getElementById('course-day-summary'),
        courseList: document.getElementById('course-list'),
        btnBulkMode: document.getElementById('btn-bulk-mode'),
        courseBulkBar: document.getElementById('course-bulk-bar'),
        inputBulkSelectAll: document.getElementById('input-bulk-select-all'),
        courseBulkCount: document.getElementById('course-bulk-count'),
        btnBulkRename: document.getElementById('btn-bulk-rename'),
        btnBulkDelete: document.getElementById('btn-bulk-delete'),
        btnBulkExit: document.getElementById('btn-bulk-exit'),
        btnDownloadCourseTemplate: document.getElementById('btn-download-course-template'),
        btnImportCourses: document.getElementById('btn-import-courses'),
        btnExportCourses: document.getElementById('btn-export-courses'),
        btnAddCourse: document.getElementById('btn-add-course')
    },

    timeTimer: null,
    settingsOpening: false,
    locationResults: [],
    bulkMode: false,
    bulkSelected: new Set(),
    async init() {
        if (WINDOW_MODE !== 'main') {
            document.body.classList.add('onboarding-window-mode');
            this.el.viewMain.classList.add('hidden');
            if (WINDOW_MODE === 'onboarding') this.el.viewOnboarding?.classList.remove('hidden');
        }

        Dialog.bindKeys();
        this.mergeSettingsTabs();
        this.initCustomSelects();
        CustomSelect.setOptions('select-log-level', [
            { value: 'DEBUG', label: 'DEBUG（调试）' },
            { value: 'INFO', label: 'INFO（详细）' },
            { value: 'WARN', label: 'WARN（警告）' },
            { value: 'ERROR', label: 'ERROR（仅错误）' }
        ]);
        CustomDatePicker.initAll();
        CustomSelect.bindGlobal();
        this.bindMainDrag();
        this.bindSettingsHeaderDrag();
        document.addEventListener('pointerdown', (event) => {
            if (event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) {
                try { void Neutralino.window.focus(); } catch (error) { }
            }
        }, true);
        this.renderDragLockState();

        this.el.btnRefresh.addEventListener('click', () => this.handleRefresh());
        this.el.volumeBlock?.addEventListener('click', () => SystemMonitor.toggleMute());
        this.el.volumeBlock?.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            SystemMonitor.toggleMute();
        });
        this.el.btnClose?.addEventListener('click', () => void App.shutdown('close-button'));
        this.el.btnSettings.addEventListener('click', () => this.openSettingsPanel());
        this.el.btnCloseSettings?.addEventListener('click', () => this.closeSettings());
        this.el.btnCourseMore?.addEventListener('click', () => this.toggleCourseMore());
        this.el.btnTemporaryCourses?.addEventListener('click', () => this.enterTemporaryCourseView());
        this.el.btnTemporaryBack?.addEventListener('click', () => this.exitTemporaryCourseView());
        this.el.btnTemporaryPrev?.addEventListener('click', () => this.shiftTemporaryDate(-1));
        this.el.btnTemporaryNext?.addEventListener('click', () => this.shiftTemporaryDate(1));
        this.el.inputTemporaryDate?.addEventListener('change', () => {
            if (this.el.inputTemporaryDate.value) this.setTemporaryDate(this.el.inputTemporaryDate.value);
        });
        this.el.btnTemporaryFull?.addEventListener('click', () => this.setTemporaryMode('full'));
        this.el.btnTemporarySingle?.addEventListener('click', () => this.setTemporaryMode('single'));
        this.el.btnTemporaryClear?.addEventListener('click', () => this.clearTemporaryCourse());
        this.el.btnTemporaryAdd?.addEventListener('click', () => this.addTemporaryCourse());
        this.el.btnImportConfig.addEventListener('click', () => {
            this.importConfig();
        });
        this.el.btnExportConfig.addEventListener('click', () => {
            this.exportConfig();
        });
        this.el.inputWeatherProvider.addEventListener('change', () => this.switchWeatherProvider());
        this.el.btnOpenWeatherProvider.addEventListener('click', () => this.openWeatherProvider());
        this.el.btnSearchLocation.addEventListener('click', () => this.searchWeatherLocations());
        this.el.btnLocateByIp.addEventListener('click', () => this.locateWeatherByIp());
        this.el.inputLocationQuery.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                void this.searchWeatherLocations();
            }
        });
        this.el.inputGeocodingResult.addEventListener('change', () => this.applySelectedLocation());
        [this.el.inputLongitude, this.el.inputLatitude].forEach((input) => {
            if (!input) return;
            input.addEventListener('input', () => {
                this.syncLocationFieldFromParts();
                this.markSettingsDirty();
            });
        });
        if (this.el.inputProfileBottomText) {
            this.el.inputProfileBottomText.addEventListener('input', () => {
                if (EditData) EditData.customBottomText = this.el.inputProfileBottomText.value;
                this.refreshActiveDisplayConfig();
                this.markSettingsDirty();
            });
        }
        this.el.btnCheckUpdate?.addEventListener('click', async () => {
            const button = this.el.btnCheckUpdate;
            button.disabled = true;
            this.setUpdateStatus('正在检查更新…');
            try {
                const hasUpdate = await Updater.check({ silent: false });
                if (hasUpdate === false) this.setUpdateStatus(`已是最新版本 v${Updater.normalizeVersion(window.NL_APPVERSION) || '--'}`, 'is-latest');
            } finally {
                button.disabled = false;
            }
        });
        this.el.btnOpenReleases?.addEventListener('click', () => Updater.openReleasePage());
        this.el.aboutWikiLink?.addEventListener('click', async (event) => {
            event.preventDefault();
            try {
                await Neutralino.os.open(this.el.aboutWikiLink.href);
            } catch (error) {
                void Logger.error('打开 Wiki 失败', { module: 'about', action: 'open-wiki' }, error);
                await Dialog.alert(`无法打开浏览器，请手动访问：\n${this.el.aboutWikiLink.href}`, '打开失败', 'warning');
            }
        });
        this.el.btnOpenLog?.addEventListener('click', () => this.openDeveloperLog(false));
        this.el.btnOpenLogFolder?.addEventListener('click', () => this.openDeveloperLog(true));
        this.el.btnTestWeather?.addEventListener('click', async () => {
            const button = this.el.btnTestWeather;
            button.disabled = true;
            this.el.weatherTestStatus.textContent = '正在测试天气服务…';
            this.el.weatherTestStatus.className = 'update-status';
            try {
                if (!await this.collectSettingsForm()) return;
                const result = await API.fetchWeather(EditData.weather);
                if (result.weather.temp === 'ERR' || result.weather.desc === '未配置' || result.weather.desc === '天气获取失败') {
                    throw new Error(result.weather.desc || '天气服务测试失败');
                }
                this.el.weatherTestStatus.textContent = `测试成功：${result.weather.desc}，${result.weather.temp}${result.weather.wind ? `，${result.weather.wind}` : ''}`;
                this.el.weatherTestStatus.className = 'update-status is-latest';
            } catch (error) {
                this.el.weatherTestStatus.textContent = `测试失败：${error.message || '请检查配置和网络'}`;
                this.el.weatherTestStatus.className = 'update-status is-error';
            } finally {
                button.disabled = false;
            }
        });
        window.addEventListener('dragenter', (event) => this.handleDragEnter(event));
        window.addEventListener('dragover', (event) => this.handleDragOver(event));
        window.addEventListener('dragleave', (event) => this.handleDragLeave(event));
        window.addEventListener('drop', (event) => this.handleDrop(event));
        await Neutralino.events.on('windowClose', () => {
            if (WINDOW_MODE !== 'main') {
                if (!this.willCloseSettingsWindow) void WindowManager.broadcast('cb:child-closed', { mode: WINDOW_MODE });
                return;
            }
            if (App.shuttingDown) {
                void Logger.info('退出期间允许窗口关闭', { module: 'window', action: 'close-during-shutdown' });
                return;
            }
            void App.shutdown('window-close');
        });
        
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.switchTab(e.currentTarget.dataset.target);
            });
        });

        this.renderDaySelector();
        this.el.btnAddCourse.addEventListener('click', () => this.addCourseRow());
        this.el.btnBulkMode.addEventListener('click', () => this.toggleBulkMode());
        this.el.btnBulkExit.addEventListener('click', () => this.toggleBulkMode(false));
        this.el.inputBulkSelectAll.addEventListener('change', () => this.toggleBulkSelectAll());
        this.el.btnBulkDelete.addEventListener('click', () => this.bulkDeleteCourses());
        this.el.btnBulkRename.addEventListener('click', () => this.bulkRenameCourses());
        this.el.cycleWeekCount.addEventListener('change', () => this.updateCourseRotationWeekCount());
        this.el.cycleStartDate.addEventListener('change', () => this.updateCourseRotationStartDate());
        this.el.inputFullTempToggle?.addEventListener('change', (event) => {
            event.stopPropagation();
            if (EditData.experimentalCourseAdjust !== true) {
                this.el.inputFullTempToggle.checked = false;
                return;
            }
            if (this.el.inputFullTempToggle.checked) this.startFullDayTemporaryScheduleForDay(CurrentEditDay);
            else this.deleteFullDayTemporaryScheduleForDay(CurrentEditDay);
        });
        this.el.inputExperimentalCourseAdjust?.addEventListener('change', () => {
            const enabled = this.el.inputExperimentalCourseAdjust.checked;
            EditData.experimentalCourseAdjust = enabled;
            if (!enabled) {
                CurrentOverrideDate = '';
                this.syncFullDayAdjustmentControls();
            }
            this.renderDaySelector();
            this.renderCourseList();
            this.markSettingsDirty();
        });
        this.el.inputExperimentalAutoClassMode?.addEventListener('change', () => {
            EditData.experimentalAutoClassMode = this.el.inputExperimentalAutoClassMode.checked;
            this.markSettingsDirty();
        });
        this.el.inputUiScaleShortcuts?.addEventListener('change', () => {
            EditData.uiScaleShortcuts = this.el.inputUiScaleShortcuts.checked;
            this.markSettingsDirty();
        });
        this.el.inputExperimentalClassProgressHeight?.addEventListener('input', () => {
            const height = normalizeClassProgressHeight(this.el.inputExperimentalClassProgressHeight.value);
            EditData.experimentalClassProgressHeight = height;
            this.el.experimentalClassProgressHeightLabel.textContent = `${height} px`;
            document.documentElement.style.setProperty('--class-progress-height', `${height}px`);
            this.markSettingsDirty();
        });
        this.el.inputSettingsAlwaysOnTop?.addEventListener('change', () => {
            EditData.settingsAlwaysOnTop = this.el.inputSettingsAlwaysOnTop.checked;
            void this.applyAlwaysOnTop(this.el.viewMain.classList.contains('settings-open')
                ? EditData.settingsAlwaysOnTop
                : EditData.alwaysOnTop);
            this.markSettingsDirty();
        });


        this.el.btnImportCourses.addEventListener('click', () => {
            this.importCoursesSpreadsheet();
        });
        this.el.btnDownloadCourseTemplate.addEventListener('click', () => {
            this.downloadCourseTemplate();
        });
        this.el.btnExportCourses.addEventListener('click', () => {
            this.exportCoursesSpreadsheet();
        });
        this.el.btnAddSubject.addEventListener('click', () => this.addSubject());
        ['inputProfileShowWeather', 'inputProfileShowTimeline', 'inputProfileShowNetwork', 'inputProfileShowVolume', 'inputProfileShowClock', 'inputProfileShowDate', 'inputProfileShowSeconds', 'inputProfileShowCourseTime', 'inputProfileShowBottom'].forEach((key) => {
            this.el[key]?.addEventListener('change', () => {
                this.collectDisplayToggles();
                UI.applyDisplayOptions(EditData);
                this.markSettingsDirty();
            });
        });
        this.el.inputNewSubject.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') { event.preventDefault(); this.addSubject(); }
        });
        document.querySelectorAll('.placeholder-token').forEach(button => {
            button.addEventListener('mousedown', (event) => event.preventDefault());
            button.addEventListener('click', () => {
                this.appendPlaceholder(button.dataset.placeholder);
            });
        });
        if (this.el.inputFontSizeScale) {
            this.el.inputFontSizeScale.addEventListener('input', () => {
                this.syncFontSizeScaleLabel();
                const preview = Math.max(80, Math.min(150, Number(this.el.inputFontSizeScale.value) || 100)) / 100;
                document.documentElement.style.setProperty('--fs-scale', String(preview));
                this.updateFontPreview();
            });
            this.el.inputUiScale.addEventListener('input', () => {
                this.syncUiScaleLabel();
                this.applyUiScale(this.el.inputUiScale.value);
                this.appliedMainWidth = null;
                this.scheduleFitWindow(120);
            });
            this.el.inputMainHeightPercent?.addEventListener('input', () => {
                this.syncMainHeightPercentLabel();
                mainWindowHeightPercent = normalizeMainHeightPercent(this.el.inputMainHeightPercent.value);
                APP_CONFIG.windowSize.height = computeMainWindowHeight();
                this.markSettingsDirty();
            });
            if (this.el.inputMainWindowWidth) {
                this.el.inputMainWindowWidth.addEventListener('input', () => this.syncMainWindowWidthLabel());
                this.el.inputMainWindowWidth.addEventListener('change', () => this.markSettingsDirty());
            }
        }
        this.el.inputAlwaysOnTop?.addEventListener('change', () => {
            this.markSettingsDirty();
            const keepSettingsOnTop = this.el.viewMain.classList.contains('settings-open');
            void this.applyAlwaysOnTop(keepSettingsOnTop ? true : this.el.inputAlwaysOnTop.checked);
        });
        if (this.el.inputWindowOpacity) {
            this.el.inputWindowOpacity.addEventListener('input', () => {
                this.syncWindowOpacityLabel();
                this.applyWindowOpacity(this.el.inputWindowOpacity.value);
                this.markSettingsDirty();
            });
        }
        window.addEventListener('resize', () => this.syncScaledViewBounds());
        this.observeViewportSize();
        [this.el.inputFontSizeScale, this.el.inputCourseFontSize, this.el.inputBottomFontSize, this.el.inputMainWindowWidth].forEach((input) => {
            if (!input) return;
            input.addEventListener('input', () => {
                this.syncFontSizeScaleLabel();
                this.syncRangeLabels();
                this.syncMainWindowWidthLabel();
                this.updateFontPreview();
                this.markSettingsDirty();
            });
        });
        if (this.el.inputBottomOffset) {
            this.el.inputBottomOffset.addEventListener('input', () => this.syncBottomOffsetLabel());
        }
        if (this.el.bottomAlignGroup) {
            this.el.bottomAlignGroup.addEventListener('click', (event) => {
                const button = event.target.closest('.segmented-btn');
                if (!button) return;
                this.setBottomAlign(button.dataset.align);
                this.markSettingsDirty();
            });
        }
        [this.el.inputFontFamily, this.el.inputCourseFont].forEach((input) => {
            if (!input) return;
            input.addEventListener('change', () => this.updateFontPreview());
        });
        this.el.inputTheme?.addEventListener('change', () => {
            if (EditData && typeof EditData === 'object') EditData.theme = this.el.inputTheme.value;
            this.refreshActiveDisplayConfig();
            this.markSettingsDirty();
        });
        if (WINDOW_MODE === 'main') {
            await this.positionWindow(APP_CONFIG.windowSize, APP_CONFIG.topOffset);
            await this.setWindowDragRegion('main');
        }
        if (WINDOW_MODE === 'main') this.startClock();
    },

    
    revealBootView() {
        document.documentElement.classList.remove('ui-booting');
    },

    FONT_OPTIONS: [
        { value: '', label: '跟随系统' },
        { value: "'Microsoft YaHei', 'PingFang SC', sans-serif", label: '微软雅黑' },
        { value: "'SimSun', 'Songti SC', serif", label: '宋体' },
        { value: "'SimHei', 'Heiti SC', sans-serif", label: '黑体' },
        { value: "'KaiTi', 'Kaiti SC', serif", label: '楷体' },
        { value: "'FangSong', 'STFangsong', serif", label: '仿宋' },
        { value: "'Segoe UI', system-ui, sans-serif", label: 'Segoe UI' },
        { value: "'Consolas', 'Courier New', monospace", label: 'Consolas' }
    ],

    WEATHER_PROVIDER_OPTIONS: [
        { value: 'qweather', label: '和风天气' },
        { value: 'openMeteo', label: 'Open-Meteo（免密钥）' },
        { value: 'weatherApi', label: 'WeatherAPI.com' },
        { value: 'openWeatherMap', label: 'OpenWeatherMap' }
    ],

    THEME_OPTIONS: [
        { value: 'default', label: '默认' },
        { value: 'monochrome', label: '黑白' },
        { value: 'graphite', label: '石墨' },
        { value: 'midnight', label: '午夜' },
        { value: 'ocean', label: '海洋' },
        { value: 'forest', label: '森林' },
        { value: 'high-contrast', label: '高对比' }
    ],

    initCustomSelects() {
        CustomSelect.initAll();
        CustomSelect.setOptions('select-weather-provider', this.WEATHER_PROVIDER_OPTIONS);
        if (document.getElementById('select-theme')) {
            CustomSelect.setOptions('select-theme', this.THEME_OPTIONS);
        }
        if (document.getElementById('select-font-family')) {
            CustomSelect.setOptions('select-font-family', this.FONT_OPTIONS);
        }
        if (document.getElementById('select-course-font')) {
            CustomSelect.setOptions('select-course-font', this.FONT_OPTIONS.map((item, index) => (
                index === 0 ? { value: '', label: '跟随全局' } : item
            )));
        }
    },

    startClock() {
        clearTimeout(this.timeTimer);
        this.updateClock();
    },

    stopClock() {
        clearTimeout(this.timeTimer);
        this.timeTimer = null;
    },

    appendPlaceholder(placeholder) {
        if (!placeholder) return;
        const textArea = this.el.inputProfileBottomText;
        if (!textArea) return;
        const value = textArea.value;
        let start = Number.isInteger(textArea.selectionStart) ? textArea.selectionStart : value.length;
        let end = Number.isInteger(textArea.selectionEnd) ? textArea.selectionEnd : start;
        if (start > value.length) start = value.length;
        if (end > value.length) end = value.length;
        if (end < start) end = start;
        const insertText = placeholder;
        textArea.value = value.slice(0, start) + insertText + value.slice(end);
        const caret = start + insertText.length;
        textArea.focus({ preventScroll: true });
        textArea.setSelectionRange(caret, caret);
        textArea.dispatchEvent(new Event('input', { bubbles: true }));
    },

    getCurrentCourse() {
        const courses = Schedule.resolveCourses(new Date(), AppData).courses;
        const now = new Date();
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        let currentCourse = null;
        let nextCourse = null;
        const orderedCourses = courses.filter(course => course.start && course.end).slice().sort((a, b) => a.start.localeCompare(b.start));

        for (const course of orderedCourses) {
            const [startHour, startMinute] = course.start.split(':').map(Number);
            const [endHour, endMinute] = course.end.split(':').map(Number);
            const startMinutes = startHour * 60 + startMinute;
            const endMinutes = endHour * 60 + endMinute;
            if (currentMinutes >= startMinutes && currentMinutes < endMinutes) currentCourse = course;
            if (!nextCourse && startMinutes > currentMinutes) nextCourse = course;
        }
        return { current: currentCourse, next: nextCourse };
    },

    classProgressModeActive: false,
    classProgressAnimationKey: '',
    getCurrentClassState(now = new Date()) {
        const courses = Schedule.resolveCourses(now, AppData).courses;
        for (const course of courses) {
            if (!course?.start || !course?.end) continue;
            const [startHour, startMinute] = course.start.split(':').map(Number);
            const [endHour, endMinute] = course.end.split(':').map(Number);
            if (!Number.isFinite(startHour) || !Number.isFinite(startMinute) || !Number.isFinite(endHour) || !Number.isFinite(endMinute)) continue;
            const start = new Date(now);
            start.setHours(startHour, startMinute, 0, 0);
            const end = new Date(now);
            end.setHours(endHour, endMinute, 0, 0);
            if (end <= start) end.setDate(end.getDate() + 1);
            if (now >= start && now < end) {
                const total = end.getTime() - start.getTime();
                const elapsed = now.getTime() - start.getTime();
                return {
                    course,
                    start,
                    end,
                    progress: total > 0 ? Math.max(0, Math.min(1, elapsed / total)) : 0,
                    remaining: Math.max(0, end.getTime() - now.getTime())
                };
            }
        }
        return null;
    },
    formatDuration(milliseconds) {
        const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return hours > 0
            ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
            : `${minutes}:${String(seconds).padStart(2, '0')}`;
    },
    syncClassProgressMode(now = new Date()) {
        const settingsOpen = this.el.viewMain?.classList.contains('settings-open') === true;
        const enabled = AppData.experimentalAutoClassMode === true;
        const state = !settingsOpen && enabled && WINDOW_MODE === 'main' ? this.getCurrentClassState(now) : null;
        if (!state) {
            if (this.classProgressModeActive) void this.exitClassProgressMode();
            return;
        }

        if (this.el.classProgressMode) this.el.classProgressMode.hidden = false;
        if (this.el.classProgressFill) this.el.classProgressFill.style.width = `${(state.progress * 100).toFixed(2)}%`;
        if (this.el.classProgressName) this.el.classProgressName.textContent = String(state.course.name || state.course.course || '课程');
        if (this.el.classProgressMeta) {
            const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
            this.el.classProgressMeta.textContent = `${currentTime} / 剩余 ${this.formatDuration(state.remaining)} / ${Math.round(state.progress * 100)}%`;
        }
        if (!this.classProgressModeActive) {
            const startKey = `${Schedule.getDateKey(now)}:${state.course.start}-${state.course.end}:${String(state.course.name || state.course.course || '')}`;
            const elapsedSinceStart = now.getTime() - state.start.getTime();
            const shouldAnimate = elapsedSinceStart >= 0 && elapsedSinceStart < 12000;
            void this.enterClassProgressMode(shouldAnimate, startKey);
        }
    },
    async enterClassProgressMode(shouldAnimate = false, startKey = '') {
        if (this.classProgressModeActive) return;
        this.classProgressModeActive = true;
        this.el.viewMain?.classList.add('class-progress-mode-active');
        try {
            const currentSize = await this.getCurrentSize();
            const ratio = getWindowPixelRatio();
            const width = currentSize?.width || this.appliedMainWidth || APP_CONFIG.windowSize.width;
            const progressHeight = normalizeClassProgressHeight(AppData.experimentalClassProgressHeight);
            document.documentElement.style.setProperty('--class-progress-height', `${progressHeight}px`);

            if (shouldAnimate && startKey && this.classProgressAnimationKey !== startKey) {
                this.classProgressAnimationKey = startKey;
                const screen = getScreenCssSize();
                const fullHeight = Math.max(progressHeight, Math.round(screen.availHeight));
                this.el.viewMain?.classList.add('class-progress-start-animation');
                await Neutralino.window.setSize({ width: Math.round(width * ratio), height: Math.round(fullHeight * ratio) });
                const position = await Neutralino.window.getPosition();
                await Neutralino.window.move(position.x ?? 0, 0);
                this.syncScaledViewBounds();
                await new Promise((resolve) => setTimeout(resolve, 1800));
                this.el.viewMain?.classList.remove('class-progress-start-animation');
            }

            await Neutralino.window.setSize({ width: Math.round(width * ratio), height: Math.round(progressHeight * ratio) });
            const position = await Neutralino.window.getPosition();
            await Neutralino.window.move(position.x ?? 0, 0);
            this.syncScaledViewBounds();
        } catch (error) {
            void Logger.warn('自动上课模式窗口切换失败', { module: 'course', action: 'class-progress-enter' }, error);
        }
    },
    async exitClassProgressMode() {
        if (!this.classProgressModeActive) {
            if (this.el.classProgressMode) this.el.classProgressMode.hidden = true;
            this.el.viewMain?.classList.remove('class-progress-mode-active');
            return;
        }
        this.classProgressModeActive = false;
        this.classProgressAnimationKey = '';
        if (this.el.classProgressMode) this.el.classProgressMode.hidden = true;
        this.el.viewMain?.classList.remove('class-progress-mode-active', 'class-progress-start-animation');
        if (this.el.viewMain?.classList.contains('settings-open')) return;
        try {
            await this.positionWindow({ width: APP_CONFIG.windowSize.width, height: APP_CONFIG.windowSize.height }, APP_CONFIG.topOffset);
        } catch (error) {
            void Logger.warn('自动上课模式恢复窗口失败', { module: 'course', action: 'class-progress-exit' }, error);
        }
    },

    renderCustomBottomInfo() {
        if (!this.el.customBottomText) return;
        const displayConfig = this.getEffectiveDisplayConfig();
        const template = displayConfig.customBottomText || '';
        if (!template || !this.isBottomTextVisible()) {
            this.el.customBottomText.textContent = '';
            if (this.bottomExtraWidth) this.applyBottomExtraWidth(0);
            return;
        }

        const now = new Date();
        const pad = value => String(value).padStart(2, '0');
        const courseState = this.getCurrentCourse();
        const temperature = document.querySelector('#weather .temp')?.textContent?.trim() || '--°';
        const weatherDesc = document.querySelector('#weather .desc')?.textContent?.trim() || '';        const location = AppData.weather?.location || '未设置位置';
        const realLocation = AppData.weather?.realLocation || location;
        const targetName = AppData.countdownName || '目标';
        const targetDate = AppData.countdownDate || '';
        const getDaysTo = (dateText) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText || '')) return '--';
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const [year, month, day] = dateText.split('-').map(Number);
            const target = new Date(year, month - 1, day);
            return String(Math.round((target - today) / 86400000));
        };
        const values = {
            time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
            date: CustomDatePicker.formatDate(now),
            datetime: `${CustomDatePicker.formatDate(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
            weekday: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()],
            location,
            real_location: realLocation,
            temperature,
            weather: weatherDesc,
            course: courseState.current?.course || '无课程',
            nextCourse: courseState.next?.course || '无后续课程',
            targetName,
            targetDate: CustomDatePicker.formatDate(targetDate) || '未设置',
            daysTo: getDaysTo(targetDate),
            daysToTarget: getDaysTo(targetDate),
            appName: 'ClassBroom',
            version: window.NL_APPVERSION || '--'
        };
        const rendered = template.replace(/\{([a-zA-Z]+)(?:\:([^{}]+))?\}/g, (match, key, argument) => {
            if (key === 'daysTo' && argument) return getDaysTo(argument.trim());
            return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match;
        });
        const previousText = this.el.customBottomText.textContent;
        this.el.customBottomText.textContent = rendered;
        this.el.customBottomText.style.fontSize = `${Number(displayConfig.bottomFontSize) || 10}px`;
        this.el.customBottomText.style.color = displayConfig.bottomColor || '#64748b';
        if (previousText === rendered) return;
        this.scheduleFitWindow();
    },

    fitWidthTimer: null,
    appliedMainWidth: null,
    weatherExtraWidth: 0,
    bottomExtraWidth: 0,
    scheduleFitWindow(delay = 120) {
        clearTimeout(this.fitWidthTimer);
        this.fitWidthTimer = setTimeout(() => {
            void this.fitWindowToContent();
        }, delay);
    },

    updateClock() {
        const now = new Date();
        this.renderClock(now);
        this.renderCustomBottomInfo();
        this.syncClassProgressMode(now);

        const delay = 1000 - now.getMilliseconds() + 5;
        clearTimeout(this.timeTimer);
        this.timeTimer = setTimeout(() => this.updateClock(), delay);
    },

    renderClock(now = new Date(), config = null) {
        const clockEl = this.el.clockBlock;
        const dateEl = this.el.dateBlock;
        if (!clockEl) return;
        const settingsOpen = this.el.viewMain?.classList.contains('settings-open');
        const activeConfig = config
            || (settingsOpen && typeof EditData !== 'undefined' && EditData ? EditData : this.getEffectiveDisplayConfig());
        const clockVisible = activeConfig.showClock === true;
        const dateVisible = typeof activeConfig.showDate === 'boolean' ? activeConfig.showDate : clockVisible;
        clockEl.classList.toggle('hidden', !clockVisible);
        if (dateEl) dateEl.classList.toggle('hidden', !dateVisible);
        const secondsOn = activeConfig.showClockSeconds !== false;
        const pad = (value) => String(value).padStart(2, '0');
        const timeText = `${pad(now.getHours())}:${pad(now.getMinutes())}${secondsOn ? `:${pad(now.getSeconds())}` : ''}`;
        const weekdayText = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
        const dateText = `${weekdayText} ${now.getMonth() + 1}.${now.getDate()}`;
        const domSignature = `${clockVisible}|${dateVisible}|${timeText}|${dateText}`;
        if (this.clockSignature !== domSignature) {
            this.clockSignature = domSignature;
            clockEl.innerHTML = clockVisible ? `<div class="clock-time">${timeText}</div>` : '';
            if (dateEl) dateEl.innerHTML = dateVisible ? `<div class="clock-date">${dateText}</div>` : '';
        }
        const widthSignature = `${clockVisible}|${dateVisible}|${timeText.length}|${dateText.length}`;
        if (this.clockWidthSignature === widthSignature) return;
        this.clockWidthSignature = widthSignature;
        this.appliedMainWidth = null;
        this.scheduleFitWindow(200);
    },

    applyTheme(theme) {
        const supportedThemes = ['default', 'monochrome', 'midnight', 'graphite', 'ocean', 'forest', 'high-contrast'];
        if (supportedThemes.includes(theme) && theme !== 'default') document.documentElement.dataset.theme = theme;
        else document.documentElement.removeAttribute('data-theme');
        this.updateThemeColorScheme();
    },

    refreshActiveDisplayConfig() {
        if (!this.el.viewMain?.classList.contains('settings-open')) return;
        this.activeDisplayProfile = null;
        this.activeDisplayProfileKey = null;
        this.applyTheme(EditData.theme || 'default');
        this.applyDisplayOptions(EditData);
        this.renderCustomBottomInfo();
    },

    
    updateThemeColorScheme() {
        const darkThemes = ['midnight', 'graphite', 'high-contrast'];
        const scheme = darkThemes.includes(document.documentElement.dataset.theme) ? 'dark' : 'light';
        if (document.documentElement.style.colorScheme !== scheme) {
            document.documentElement.style.colorScheme = scheme;
        }
    },

    getEffectiveDisplayConfig() {
        return this.activeDisplayProfile || AppData;
    },

    applyActiveDisplayProfile(force = false) {
        const config = this.activeDisplayProfile || AppData;
        const signature = JSON.stringify([
            config.theme, config.showWeather, config.showTimeline, config.showBottomText,
            config.showClockSeconds, config.showClock, config.showDate, config.showCourseTime, config.bottomAlign, config.bottomOffset,
            config.showNetwork, config.showVolume,
            config.customBottomText, config.bottomFontSize, config.bottomColor
        ]);
        if (!force && this.activeDisplayProfileKey === signature) return false;
        this.activeDisplayProfileKey = signature;
        this.applyTheme(config.theme);
        this.applyDisplayOptions(config);
        this.renderCustomBottomInfo();
        return true;
    },

    applyFontStyles() {
        const style = document.documentElement.style;
        const family = String(AppData.fontFamily || '').trim();
        if (family) style.setProperty('--font-sans', family);
        else style.removeProperty('--font-sans');

        const scale = Math.max(80, Math.min(150, Number(AppData.fontSizeScale) || 100)) / 100;
        style.setProperty('--fs-scale', String(scale));
        this.applyUiScale(AppData.uiScale);

        const courseSize = Math.max(12, Math.min(32, Number(AppData.courseFontSize) || 15));
        style.setProperty('--course-name-size', `${courseSize}px`);
        style.removeProperty('--course-name-font');

        this.appliedMainWidth = null;
        this.scheduleFitWindow(260);
    },

    syncFontSizeScaleLabel() {
        const input = this.el.inputFontSizeScale;
        if (!input || !this.el.fontSizeScaleLabel) return;
        const value = Math.max(80, Math.min(150, Number(input.value) || 100));
        this.el.fontSizeScaleLabel.textContent = `${value}%`;
        document.documentElement.style.setProperty('--fs-scale', String(value / 100));
        document.documentElement.style.setProperty(
            '--course-name-size', `${Math.max(12, Math.min(32, Number(this.el.inputCourseFontSize?.value) || 15))}px`
        );
    },

    syncUiScaleLabel() {
        if (!this.el.inputUiScale || !this.el.uiScaleLabel) return;
        const scale = DisplaySettings.normalizeUiScale(this.el.inputUiScale.value);
        this.el.uiScaleLabel.textContent = `${scale}%`;
    },

    syncMainHeightPercentLabel() {
        if (!this.el.inputMainHeightPercent || !this.el.mainHeightPercentLabel) return;
        const percent = normalizeMainHeightPercent(this.el.inputMainHeightPercent.value);
        this.el.mainHeightPercentLabel.textContent = `${percent}%`;
    },

    syncMainWindowWidthLabel() {
        if (!this.el.inputMainWindowWidth || !this.el.mainWindowWidthLabel) return;
        const width = DisplaySettings.normalizeWindowWidth(
            this.el.inputMainWindowWidth.value, DEFAULT_MAIN_WINDOW_WIDTH, APP_CONFIG.maxWindowWidth
        );
        this.el.mainWindowWidthLabel.textContent = `${width}px`;
    },
    applyUiScale(value = AppData.uiScale) {
        const scale = DisplaySettings.normalizeUiScale(value) / 100;
        document.documentElement.style.setProperty('--ui-scale', String(scale));
        this.syncScaledViewBounds(scale);
    },

    async adjustUiScale(delta) {
        const settingsOpen = this.el.viewMain?.classList.contains('settings-open') === true;
        const current = settingsOpen
            ? DisplaySettings.normalizeUiScale(EditData?.uiScale ?? AppData.uiScale)
            : DisplaySettings.normalizeUiScale(AppData.uiScale);
        const next = DisplaySettings.normalizeUiScale(current + delta);
        if (next === current) return;
        if (settingsOpen && typeof EditData === 'object') {
            EditData.uiScale = next;
            if (this.el.inputUiScale) {
                this.el.inputUiScale.value = String(next);
                this.syncUiScaleLabel();
            }
            this.markSettingsDirty();
        } else {
            AppData.uiScale = next;
            try { await Store.saveToRegistry(AppData); } catch (error) { }
        }
        this.applyUiScale(next);
        this.appliedMainWidth = null;
        this.scheduleFitWindow(120);
    },

    async resetUiScale() {
        const settingsOpen = this.el.viewMain?.classList.contains('settings-open') === true;
        const current = settingsOpen
            ? DisplaySettings.normalizeUiScale(EditData?.uiScale ?? AppData.uiScale)
            : DisplaySettings.normalizeUiScale(AppData.uiScale);
        await this.adjustUiScale(100 - current);
    },

    applyWindowOpacity(value = AppData.windowOpacity) {
        const opacity = normalizeWindowOpacity(value) / 100;
        document.documentElement.style.setProperty('--window-opacity', String(opacity));
    },

    syncWindowOpacityLabel() {
        if (!this.el.inputWindowOpacity || !this.el.windowOpacityLabel) return;
        this.el.windowOpacityLabel.textContent = `${normalizeWindowOpacity(this.el.inputWindowOpacity.value)}%`;
    },

    async applyAlwaysOnTop(enabled = AppData.alwaysOnTop) {
        try {
            await Neutralino.window.setAlwaysOnTop(enabled === true);
        } catch (error) {
            void Logger.warn('窗口置顶设置失败', { module: 'window', action: 'always-on-top' }, error);
        }
    },

    syncScaledViewBounds(scale = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1) {
        const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
        const inset = VIEW_INSET / safeScale;
        const viewportWidth = Math.max(1, Number(window.innerWidth) || 1);
        const viewportHeight = Math.max(1, Number(window.innerHeight) || 1);
        if (this.el.viewMain) {
            const settingsOpen = this.el.viewMain.classList.contains('settings-open');
            const targetWidth = Number(this.appliedMainWidth) || Number(APP_CONFIG.windowSize.width) || 0;
            const mainHeight = Number(APP_CONFIG.windowSize.height) || 65;
            this.el.viewMain.style.left = `${inset}px`;
            this.el.viewMain.style.top = '0px';
            this.el.viewMain.style.bottom = '0px';
            this.el.viewMain.style.setProperty('--main-bar-height', `${mainHeight}px`);
            document.documentElement.style.setProperty('--control-button-size', `${(mainHeight * 0.95).toFixed(2)}px`);
            if (settingsOpen) {
                this.el.viewMain.style.right = `${inset}px`;
                this.el.viewMain.style.width = `${Math.max(1, (viewportWidth - inset * 2) / safeScale)}px`;
                this.el.viewMain.style.height = `${Math.max(1, (viewportHeight - inset * 2) / safeScale)}px`;
            } else {
                const contentWidth = targetWidth > 0 ? Math.max(1, (targetWidth - VIEW_INSET * 2) / safeScale) : 0;
                this.el.viewMain.style.right = 'auto';
                this.el.viewMain.style.width = contentWidth > 0 ? `${contentWidth}px` : 'auto';
                this.el.viewMain.style.height = `${Math.max(1, mainHeight / safeScale)}px`;
            }
        }
        const settingsInline = this.el.viewSettings && this.el.viewSettings.classList.contains('settings-embedded');
        if (this.el.viewSettings && !settingsInline) {
            this.el.viewSettings.style.left = `${inset}px`;
            this.el.viewSettings.style.top = `${inset}px`;
            this.el.viewSettings.style.right = 'auto';
            this.el.viewSettings.style.bottom = 'auto';
            this.el.viewSettings.style.width = `${Math.max(1, (viewportWidth - inset * 2) / safeScale)}px`;
            this.el.viewSettings.style.height = `${Math.max(1, (viewportHeight - inset * 2) / safeScale)}px`;
        }
    },

    observeViewportSize() {
        if (typeof ResizeObserver !== 'function') return;
        const root = document.documentElement;
        const observer = new ResizeObserver(() => this.syncScaledViewBounds());
        observer.observe(root);
        this.viewportObserver = observer;
    },

    syncRangeLabels() {
        if (this.el.inputCourseFontSize && this.el.courseFontSizeLabel) {
            const value = Math.max(12, Math.min(32, Number(this.el.inputCourseFontSize.value) || 15));
            this.el.courseFontSizeLabel.textContent = `${value} px`;
        }
        if (this.el.inputBottomFontSize && this.el.bottomFontSizeLabel) {
            const value = Math.max(8, Math.min(30, Number(this.el.inputBottomFontSize.value) || 10));
            this.el.bottomFontSizeLabel.textContent = `${value} px`;
        }
        this.syncBottomOffsetLabel();
    },

    syncBottomOffsetLabel() {
        if (!this.el.inputBottomOffset || !this.el.bottomOffsetLabel) return;
        const value = Math.max(-20, Math.min(20, Number(this.el.inputBottomOffset.value) || 0));
        this.el.bottomOffsetLabel.textContent = `${value} px`;
    },

    setBottomAlign(align) {
        if (!this.el.bottomAlignGroup) return;
        this.el.bottomAlignGroup.querySelectorAll('.segmented-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.align === align);
        });
    },

    getBottomAlign() {
        const active = this.el.bottomAlignGroup?.querySelector('.segmented-btn.active');
        return active?.dataset.align || 'right';
    },

    getBottomOffset() {
        return Math.max(-20, Math.min(20, Number(this.el.inputBottomOffset?.value) || 0));
    },

    applyDisplayOptions(config = this.getEffectiveDisplayConfig()) {
        const viewMain = this.el.viewMain;        if (viewMain) {
            viewMain.classList.toggle('hide-weather', config.showWeather === false);
            viewMain.classList.toggle('hide-timeline', config.showTimeline === false);
            viewMain.classList.toggle('hide-network', config.showNetwork === false);
            viewMain.classList.toggle('hide-volume', config.showVolume === false);
            viewMain.classList.toggle('hide-course-time', config.showCourseTime === false);
        }
        if (config.showWeather === false && this.weatherExtraWidth) this.applyWeatherExtraWidth(0);
        const bottomText = this.el.customBottomText;
        if (bottomText) {
            const align = ['left', 'center', 'right'].includes(config.bottomAlign) ? config.bottomAlign : 'right';
            bottomText.classList.toggle('pos-left', align === 'left');
            bottomText.classList.toggle('pos-center', align === 'center');
            bottomText.classList.toggle('pos-right', align === 'right');
            bottomText.classList.toggle('force-hidden', config.showBottomText === false);
        }
        if (config.showBottomText === false && this.bottomExtraWidth) this.applyBottomExtraWidth(0);
        this.applyBlockOrder(config.blockOrder);
        SystemMonitor.sync();
        this.renderClock(undefined, config);
        const root = document.documentElement;
        const offset = Math.max(-20, Math.min(20, Number(config.bottomOffset) || 0));
        root.style.setProperty('--bottom-offset', `${offset}px`);
        this.appliedMainWidth = null;
        this.scheduleFitWindow(200);
    },

    normalizeBlockOrder(order) {
        const seen = new Set();
        const result = [];
        (Array.isArray(order) ? order : []).forEach((key) => {
            if (DEFAULT_BLOCK_ORDER.includes(key) && !seen.has(key)) {
                seen.add(key);
                result.push(key);
            }
        });
        DEFAULT_BLOCK_ORDER.forEach((key) => {
            if (!seen.has(key)) {
                seen.add(key);
                result.push(key);
            }
        });
        return result;
    },

    applyBlockOrder(order) {
        const normalized = this.normalizeBlockOrder(order);
        const indexMap = new Map(normalized.map((key, index) => [key, index]));
        document.querySelectorAll('#view-main .widget-block').forEach((el) => {
            const key = el.dataset.block;
            if (!key) return;
            const index = indexMap.has(key) ? indexMap.get(key) : DEFAULT_BLOCK_ORDER.indexOf(key);
            el.style.order = String(index);
        });
    },

    renderBlockOrderEditor() {
        const list = this.el.blockOrderList;
        if (!list) return;
        const order = this.blockOrderDraft || this.normalizeBlockOrder(EditData?.blockOrder);
        this.blockOrderDraft = order.slice();
        list.innerHTML = '';
        order.forEach((key, index) => {
            const row = document.createElement('div');
            row.className = 'block-order-row';
            const toggleInput = this.el[BLOCK_ORDER_TOGGLE_INPUTS[key]];
            const toggleLabel = toggleInput?.closest('.switch-row');
            if (toggleLabel) {
                row.append(toggleLabel);
            } else {
                const name = document.createElement('span');
                name.className = 'block-order-name';
                name.textContent = BLOCK_ORDER_LABELS[key] || key;
                row.append(name);
            }
            const actions = document.createElement('div');
            actions.className = 'block-order-actions';
            const up = document.createElement('button');
            up.type = 'button';
            up.className = 'btn btn-secondary block-order-btn';
            up.textContent = '↑';
            up.title = '上移';
            up.disabled = index === 0;
            up.addEventListener('click', () => this.moveBlockOrder(index, -1));
            const down = document.createElement('button');
            down.type = 'button';
            down.className = 'btn btn-secondary block-order-btn';
            down.textContent = '↓';
            down.title = '下移';
            down.disabled = index === order.length - 1;
            down.addEventListener('click', () => this.moveBlockOrder(index, 1));
            actions.append(up, down);
            row.append(actions);
            list.appendChild(row);
        });
    },

    moveBlockOrder(index, delta) {
        const order = (this.blockOrderDraft || this.normalizeBlockOrder(EditData?.blockOrder)).slice();
        const target = index + delta;
        if (target < 0 || target >= order.length) return;
        [order[index], order[target]] = [order[target], order[index]];
        this.blockOrderDraft = order;
        if (EditData) EditData.blockOrder = order.slice();
        this.applyBlockOrder(order);
        this.renderBlockOrderEditor();
        this.appliedMainWidth = null;
        this.scheduleFitWindow(160);
        this.markSettingsDirty();
    },

    
    isBottomTextVisible() {
        return this.getEffectiveDisplayConfig().showBottomText !== false;
    },

    isSystemBlockEnabled(key) {
        const config = this.getEffectiveDisplayConfig();
        return key === 'network' ? config.showNetwork !== false : config.showVolume !== false;
    },

    renderNetworkStatus(info) {
        const block = this.el.networkBlock;
        const icon = this.el.networkIcon;
        if (!block || !icon) return;
        let title;
        let state = '';
        if (!info || info.connected !== true) {
            icon.innerHTML = SYSTEM_ICONS.offline;
            title = '未连接网络';
            state = 'is-error';
        } else {
            const wireless = /wireless|wlan|wifi/i.test(String(info.type || '')) || Number(info.signal) > 0;
            const signal = Math.max(0, Math.min(100, Number(info.signal) || 0));
            const address = info.ipv4 ? ` · ${info.ipv4}` : '';
            if (!wireless) {
                icon.innerHTML = SYSTEM_ICONS.ethernet;
                title = `已连接有线网络${address}`;
            } else if (signal >= 70) {
                icon.innerHTML = SYSTEM_ICONS.wifi;
                title = `无线已连接 · 信号稳定 ${signal}%${address}`;
            } else if (signal >= 40) {
                icon.innerHTML = SYSTEM_ICONS.wifiMedium;
                title = `无线已连接 · 信号一般 ${signal}%${address}`;
                state = 'is-warning';
            } else {
                icon.innerHTML = SYSTEM_ICONS.wifiWeak;
                title = `无线已连接 · 信号较差 ${signal}%${address}`;
                state = 'is-warning';
            }
        }
        block.classList.toggle('is-warning', state === 'is-warning');
        block.classList.toggle('is-error', state === 'is-error');
        block.title = title;
    },

    renderVolumeStatus(info) {
        const block = this.el.volumeBlock;
        const icon = this.el.volumeIcon;
        if (!block || !icon) return;
        let title;
        let state = '';
        if (!info || !Number.isFinite(Number(info.level))) {
            icon.innerHTML = SYSTEM_ICONS.mute;
            title = '无法获取系统音量';
            state = 'is-error';
        } else {
            const level = Math.max(0, Math.min(100, Math.round(Number(info.level))));
            const muted = info.muted === true || level === 0;
            if (muted) {
                icon.innerHTML = SYSTEM_ICONS.mute;
                title = '已静音，点击恢复';
                state = 'is-error';
            } else if (level < 34) {
                icon.innerHTML = SYSTEM_ICONS.volumeLow;
                title = `音量 ${level}%，点击静音`;
                state = 'is-warning';
            } else {
                icon.innerHTML = SYSTEM_ICONS.volume;
                title = `音量 ${level}%，点击静音`;
            }
        }
        block.classList.toggle('is-warning', state === 'is-warning');
        block.classList.toggle('is-error', state === 'is-error');
        block.title = title;
    },

    
    setUpdateStatus(text, state = '') {
        const el = this.el.updateStatus;
        if (!el) return;
        el.textContent = text;
        el.classList.remove('has-update', 'is-latest', 'is-error');
        if (state) el.classList.add(state);
    },

    
    renderAboutUpdateState() {
        const current = Updater.normalizeVersion(window.NL_APPVERSION);
        const latest = Updater.normalizeVersion(AppData.latestKnownVersion);
        if (!latest) {
            this.setUpdateStatus(current ? `当前版本 v${current}` : '尚未检查更新');
            return;
        }
        if (Updater.compareVersions(latest, current) > 0) {
            this.setUpdateStatus(`发现新版本 ${latest}（当前 v${current || '未知'}）`, 'has-update');
        } else {
            this.setUpdateStatus(`已是最新版本 v${current || latest}`, 'is-latest');
        }
    },

    updateFontPreview() {
        const ui = this.el.fontPreviewUi;
        const course = this.el.fontPreviewCourse;
        if (!ui || !course) return;
        const scale = Math.max(80, Math.min(150, Number(this.el.inputFontSizeScale?.value) || 100)) / 100;
        const courseSize = Math.max(12, Math.min(32, Number(this.el.inputCourseFontSize?.value) || 15));
        const globalFamily = String(this.el.inputFontFamily?.value || '').trim();
        const courseFamily = String(this.el.inputCourseFont?.value || '').trim();

        course.style.fontSize = `${courseSize * scale}px`;
        course.style.fontFamily = courseFamily || globalFamily || '';
        if (this.el.fontPreviewCourseMeta) {
            this.el.fontPreviewCourseMeta.textContent = `${courseSize} px · ${Math.round(scale * 100)}%`;
        }

        ui.style.fontSize = `${12 * scale}px`;
        ui.style.fontFamily = globalFamily;
        if (this.el.fontPreviewUiMeta) this.el.fontPreviewUiMeta.textContent = `${Math.round(scale * 100)}%`;
    },

    async setWindowDragRegion() {
        await this.clearWindowDragRegion();
    },

    async clearWindowDragRegion() {
        try {
            await Neutralino.window.unsetDraggableRegion('view-main');
            await Neutralino.window.unsetDraggableRegion('settings-header');
        } catch (error) { }
    },

    isDragLocked() {
        return AppData.snapToTop === true;
    },

    renderDragLockState() {
        document.body.classList.toggle('snap-locked', this.isDragLocked());
    },

    bindMainDrag() {
        const main = this.el.viewMain;
        if (!main || main.dataset.dragBound === '1') return;
        main.dataset.dragBound = '1';
        main.addEventListener('mousedown', (event) => {
            if (event.button !== 0) return;
            if (event.target.closest('button, input, textarea, select, a, label, .custom-select, .settings-inline')) return;
            if (this.isDragLocked()) {
                event.preventDefault();
                return;
            }
            const startX = event.screenX;
            const startY = event.screenY;
            const onMove = async (moveEvent) => {
                const dx = Math.abs(moveEvent.screenX - startX);
                const dy = Math.abs(moveEvent.screenY - startY);
                if (dx < 4 && dy < 4) return;
                cleanup();
                try {
                    await Neutralino.window.beginDrag(startX, startY);
                } catch (error) {
                    void Logger.warn('窗口拖动失败', { module: 'window', action: 'begin-drag-main' }, error);
                }
            };
            const cleanup = () => {
                document.removeEventListener('mousemove', onMove, true);
                document.removeEventListener('mouseup', cleanup, true);
            };
            document.addEventListener('mousemove', onMove, true);
            document.addEventListener('mouseup', cleanup, true);
        });
    },

    bindSettingsHeaderDrag() {
        const header = this.el.settingsHeader;
        if (!header || header.dataset.dragBound === '1') return;
        header.dataset.dragBound = '1';
        header.addEventListener('mousedown', (event) => {
            if (event.button !== 0) return;
            if (event.target.closest('button, input, textarea, select, a, label, .custom-select, .tab-btn, .settings-actions')) return;
            if (this.isDragLocked()) {
                event.preventDefault();
                return;
            }
            const startX = event.screenX;
            const startY = event.screenY;
            const onMove = async (moveEvent) => {
                const dx = Math.abs(moveEvent.screenX - startX);
                const dy = Math.abs(moveEvent.screenY - startY);
                if (dx < 4 && dy < 4) return;
                cleanup();
                try {
                    await Neutralino.window.beginDrag(startX, startY);
                } catch (error) {
                    void Logger.warn('窗口拖动失败', { module: 'window', action: 'begin-drag-settings' }, error);
                }
            };
            const cleanup = () => {
                document.removeEventListener('mousemove', onMove, true);
                document.removeEventListener('mouseup', cleanup, true);
            };
            document.addEventListener('mousemove', onMove, true);
            document.addEventListener('mouseup', cleanup, true);
        });
    },

    async positionWindow(size, top) {
        const ratio = getWindowPixelRatio();
        await Neutralino.window.setSize({
            width: Math.round(Number(size?.width) * ratio),
            height: Math.round(Number(size?.height) * ratio)
        });
        this.syncScaledViewBounds();
        await Neutralino.window.center();
        if (AppData.snapToTop === true) {
            const centeredPosition = await Neutralino.window.getPosition();
            await Neutralino.window.move(centeredPosition.x ?? 0, 0);
            return;
        }
        if (top !== undefined) {
            const centeredPosition = await Neutralino.window.getPosition();
            await Neutralino.window.move(centeredPosition.x ?? 0, Math.round(Number(top) * ratio));
        }
    },

    async centerOnScreen() {
        try {
            const size = await Neutralino.window.getSize();
            const ratio = getWindowPixelRatio();
            const width = Math.round((Number(size?.width) || 0) / ratio);
            const height = Math.round((Number(size?.height) || 0) / ratio);
            if (width <= 0 || height <= 0) {
                await Neutralino.window.center();
                return;
            }
            const screen = getScreenCssSize();
            const left = Math.max(0, Math.round((screen.availWidth - width) / 2));
            const top = Math.max(0, Math.round((screen.availHeight - height) / 2));
            await Neutralino.window.move(Math.round(left * ratio), Math.round(top * ratio));
        } catch (error) {
            void Logger.warn('设置窗口居中失败', { module: 'window', action: 'center-settings' }, error);
            await Neutralino.window.center().catch(() => { });
        }
    },

    async getCurrentSize() {
        try {
            const size = await Neutralino.window.getSize();
            const ratio = getWindowPixelRatio();
            const width = Math.round((Number(size?.width) || 0) / ratio);
            const height = Math.round((Number(size?.height) || 0) / ratio);
            return width > 0 && height > 0 ? { width, height } : null;
        } catch (error) {
            return null;
        }
    },

    async fitWindowToContent() {
        if (WINDOW_MODE !== 'main') return;
        if (this.classProgressModeActive) return;
        if (this.settingsOpening || this.el.viewMain.classList.contains('settings-open')) {
            await this.applyContentWidth();
            return;
        }
        let extra = 0;
        let weatherExtra = 0;
        let bottomExtra = 0;
        document.body.classList.add('measuring-width');
        try {
            if (AppData.showWeather !== false) {
                weatherExtra = this.measureWeatherOverflow();
                extra = Math.max(extra, weatherExtra);
            }
            const bottomInfo = this.el.customBottomText;
            if (bottomInfo && bottomInfo.textContent && this.isBottomTextVisible()) {
                bottomExtra = this.measureBottomOverflow();
                extra = Math.max(extra, bottomExtra);
            }
        } finally {
            document.body.classList.remove('measuring-width');
        }

        this.applyWeatherExtraWidth(weatherExtra);
        this.applyBottomExtraWidth(bottomExtra);
        this.applyTimelineDensity();

        const targetWidth = this.computeMainWindowWidth();
        let appliedWidth = this.appliedMainWidth;
        if (appliedWidth === null || appliedWidth === undefined) {
            appliedWidth = (await this.getCurrentSize())?.width || targetWidth;
            this.appliedMainWidth = appliedWidth;
        }
        if (targetWidth === appliedWidth) {
            return;
        }
        this.appliedMainWidth = targetWidth;
        try {
            if (extra > 0) {
                await this.animateWindowSize({ width: targetWidth, height: APP_CONFIG.windowSize.height }, APP_CONFIG.topOffset);
            } else {
                await this.positionWindow({ width: targetWidth, height: APP_CONFIG.windowSize.height }, APP_CONFIG.topOffset);
            }
        } catch (error) {
            void Logger.warn('主界面宽度自适应失败', { module: 'window', action: 'fit-width' }, error);
        }
    },

    computeMainWindowWidth(extra = 0) {
        const parts = this.measureBlockWidths(extra);
        const total = parts.widths.reduce((sum, width) => sum + width, 0);
        const content = total + parts.gap + parts.padding * 2;
        const measuredWidth = Math.ceil(content * parts.scale + VIEW_INSET * 2);
        const configuredWidth = DisplaySettings.normalizeWindowWidth(
            AppData.mainWindowWidth,
            DEFAULT_MAIN_WINDOW_WIDTH,
            APP_CONFIG.maxWindowWidth
        );
        return Math.min(APP_CONFIG.maxWindowWidth, Math.max(configuredWidth, measuredWidth));
    },

    async applyContentWidth() {
        return;
    },

    measureTimelineNaturalWidth() {
        const timeline = this.el.timeline;
        if (!timeline || this.getEffectiveDisplayConfig().showTimeline === false) return 0;
        const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100 || 1;
        const added = !document.body.classList.contains('measuring-width');
        if (added) document.body.classList.add('measuring-width');
        let measured = 0;
        try {
            void timeline.offsetWidth;
            measured = Math.ceil(timeline.getBoundingClientRect().width / scale);
        } finally {
            if (added) document.body.classList.remove('measuring-width');
        }
        this.setBlockWidth('--block-timeline', measured);
        return measured;
    },

    measureClockNaturalWidth() {
        if (this.getEffectiveDisplayConfig().showClock !== true) return 0;
        return this.measureAutoBlockNaturalWidth(this.el.clockBlock, '--block-clock');
    },

    measureDateNaturalWidth() {
        const cfg = this.getEffectiveDisplayConfig();
        const showDate = typeof cfg.showDate === 'boolean' ? cfg.showDate : cfg.showClock === true;
        if (!showDate) return 0;
        return this.measureAutoBlockNaturalWidth(this.el.dateBlock, '--block-date');
    },

    measureAutoBlockNaturalWidth(el, cssVar) {
        if (!el || el.classList.contains('hidden')) return 0;
        const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100 || 1;
        const child = el.firstElementChild;
        const natural = child ? child.getBoundingClientRect().width / scale : el.getBoundingClientRect().width / scale;
        const measured = Math.ceil(natural) + 8;
        this.setBlockWidth(cssVar, measured);
        return measured;
    },

    MAIN_BLOCKS: [
        { key: 'timeline', css: '--block-timeline', fallback: 'auto' },
        { key: 'clock', css: '--block-clock', fallback: 'auto' },
        { key: 'date', css: '--block-date', fallback: 'auto' },
        { key: 'weather', css: '--block-weather', fallback: 150 },
        { key: 'network', css: '--control-button-size', fallback: 65 },
        { key: 'volume', css: '--control-button-size', fallback: 65 },
        { key: 'bottom', css: '--block-bottom', fallback: 0 },
        { key: 'controls', css: '--block-controls', fallback: 84 }
    ],

    measureBlockWidths(extra = 0) {
        const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100;
        const controlsWidth = this.measureControlsWidth();
        const widths = [];
        this.MAIN_BLOCKS.forEach(({ key, css, fallback }) => {
            if (key === 'weather' && AppData.showWeather === false) return;
            if (key === 'timeline' && AppData.showTimeline === false) return;
            if (key === 'network' && this.getEffectiveDisplayConfig().showNetwork === false) return;
            if (key === 'volume' && this.getEffectiveDisplayConfig().showVolume === false) return;
            if (key === 'clock' && this.getEffectiveDisplayConfig().showClock !== true) return;
            if (key === 'date') {
                const cfg = this.getEffectiveDisplayConfig();
                const showDate = typeof cfg.showDate === 'boolean' ? cfg.showDate : cfg.showClock === true;
                if (!showDate) return;
            }
            if (key === 'bottom' && (!this.el.customBottomText?.textContent || !this.isBottomTextVisible())) return;
            if (key === 'controls') {
                widths.push(controlsWidth);
                return;
            }
            if (key === 'clock') {
                widths.push(this.measureClockNaturalWidth());
                return;
            }
            if (key === 'date') {
                widths.push(this.measureDateNaturalWidth());
                return;
            }
            widths.push(this.requestBlockWidth(key, css, fallback, extra));
        });
        const content = this.el.viewMain?.querySelector('.widget-content');
        const laidOut = content
            ? Array.from(content.children).filter((child) => getComputedStyle(child).display !== 'none').length
            : widths.length;
        return {
            widths,
            gap: Math.max(0, laidOut - 1) * this.getBlockWidth('--block-gap', 6),
            padding: this.getBlockWidth('--block-padding-inline', 12),
            scale
        };
    },

    measureControlsWidth() {
        const container = document.querySelector('#view-main .window-controls');
        const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100;
        const styles = container ? getComputedStyle(container) : null;
        const gap = styles ? parseFloat(styles.columnGap) || 0 : 0;
        const hint = this.el.refreshHint;
        const hintWidth = hint ? hint.getBoundingClientRect().width / scale : 0;
        const buttons = container ? Array.from(container.querySelectorAll('.icon-btn')) : [];
        const buttonSize = Math.round((Number(APP_CONFIG.windowSize.height) || 65) * 0.95 * 100) / 100;
        document.documentElement.style.setProperty('--control-button-size', `${buttonSize}px`);
        const natural = hintWidth + buttonSize * buttons.length + gap * Math.max(0, buttons.length - 1 + (hint ? 1 : 0));
        const measured = Math.ceil(Math.max(84, natural));
        this.setBlockWidth('--block-controls', measured);
        return measured;
    },

    requestBlockWidth(key, css, fallback, extra = 0) {
        const raw = getComputedStyle(document.documentElement).getPropertyValue(css).trim();
        if (raw === 'auto' || fallback === 'auto') {
            if (key === 'timeline') return this.measureTimelineNaturalWidth();
            if (key === 'clock') return this.measureClockNaturalWidth();
            if (key === 'date') return this.measureDateNaturalWidth();
            if (key === 'bottom') {
                const el = this.el.customBottomText;
                const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100;
                return el ? Math.ceil(el.getBoundingClientRect().width / scale) : 0;
            }
            return 0;
        }
        const value = parseFloat(raw);
        return Number.isFinite(value) ? value : (Number(fallback) || 0);
    },

    getBlockWidth(name, fallback) {
        const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        const value = parseFloat(raw);
        return Number.isFinite(value) ? value : fallback;
    },

    setBlockWidth(name, value) {
        const root = document.documentElement;
        if (value === null || value === undefined || value === '') root.style.removeProperty(name);
        else root.style.setProperty(name, typeof value === 'number' ? `${value}px` : value);
    },

    applyTimelineDensity() {
        const viewMain = this.el.viewMain;
        if (!viewMain) return;
        viewMain.classList.remove('timeline-compact', 'timeline-condensed');
        this.timelineFit = { mode: '', density: 0 };
        document.documentElement.style.setProperty('--node-name-scale', '1');
        document.documentElement.style.setProperty('--node-meta-scale', '1');
    },

    measureWeatherOverflow() {
        const container = this.el.weather;
        if (!container) return 0;
        const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100;
        const base = this.getBlockWidth('--block-weather', 150) - (this.weatherExtraWidth || 0);
        const contentWidth = Array.from(container.children)
            .reduce((sum, child) => sum + child.getBoundingClientRect().width / scale, 0);
        const styles = getComputedStyle(container);
        const gaps = Math.max(0, container.children.length - 1) * (parseFloat(styles.columnGap) || 0);
        const borders = (parseFloat(styles.borderLeftWidth) || 0) + (parseFloat(styles.borderRightWidth) || 0);
        const paddings = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
        const naturalWidth = Math.max(contentWidth + gaps + borders + paddings, container.scrollWidth / scale);
        return Math.max(0, Math.ceil(naturalWidth - base));
    },

    applyWeatherExtraWidth(extra) {
        const next = Math.max(0, Math.ceil(Number(extra) || 0));
        const current = this.weatherExtraWidth || 0;
        if (next === current) return false;
        this.weatherExtraWidth = next;
        const base = this.getBlockWidth('--block-weather', 150) - current;
        this.setBlockWidth('--block-weather', next > 0 ? base + next : null);
        return true;
    },

    measureBottomOverflow() {
        const el = this.el.customBottomText;
        if (!el || !el.textContent) return 0;
        const scale = DisplaySettings.normalizeUiScale(AppData.uiScale) / 100;
        const base = this.getBlockWidth('--block-bottom', 0) - (this.bottomExtraWidth || 0);
        const actual = el.scrollWidth / scale;
        return Math.max(0, Math.ceil(actual - base));
    },

    applyBottomExtraWidth(extra) {
        const next = Math.max(0, Math.ceil(Number(extra) || 0));
        const current = this.bottomExtraWidth || 0;
        if (next === current) return false;
        this.bottomExtraWidth = next;
        this.setBlockWidth('--block-bottom', next > 0 ? next : null);
        return true;
    },

    windowTransition: null,
    windowTransitionToken: 0,

    async animateWindowSize(targetSize, top, options = {}) {
        const token = ++this.windowTransitionToken;
        if (this.windowTransition) await this.windowTransition.catch(() => { });
        const run = (async () => {
            if (token !== this.windowTransitionToken) return;
            const ratio = getWindowPixelRatio();
            const targetW = Math.max(1, Math.round(Number(targetSize?.width) * ratio));
            const targetH = Math.max(1, Math.round(Number(targetSize?.height) * ratio));
            let startSize = null;
            let startPos = null;
            try { startSize = await Neutralino.window.getSize(); } catch (error) { }
            try { startPos = await Neutralino.window.getPosition(); } catch (error) { }
            const startW = Math.round(Number(startSize?.width) || targetW);
            const startH = Math.round(Number(startSize?.height) || targetH);
            const hasPos = startPos && Number.isFinite(Number(startPos.x)) && Number.isFinite(Number(startPos.y));
            const startX = hasPos ? Math.round(Number(startPos.x)) : 0;
            const startY = hasPos ? Math.round(Number(startPos.y)) : 0;
            const screenW = Number(window.screen?.width) || startW;
            const targetX = Math.round(Math.max(0, (screenW - targetW) / 2));
            const targetY = AppData.snapToTop === true
                ? 0
                : (top !== undefined ? Math.round(Number(top) * ratio) : startY);
            const dw = Math.abs(targetW - startW);
            const dh = Math.abs(targetH - startH);
            const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
            const mustAnimate = options.animate === true;
            const sizeChanged = dh > 2 || (mustAnimate && dw > 0);
            if (reduceMotion || !sizeChanged) {
                await this.positionWindow(targetSize, top);
                return;
            }
            const duration = 100;
            const startTs = performance.now();
            const ease = (t) => 1 - Math.pow(1 - t, 3);
            let lastW = startW;
            let lastH = startH;
            let lastX = startX;
            let lastY = startY;
            await new Promise((resolve) => {
                const tick = (now) => {
                    if (token !== this.windowTransitionToken) { resolve(); return; }
                    const t = Math.min(1, (now - startTs) / duration);
                    const k = ease(t);
                    const w = Math.round(startW + (targetW - startW) * k);
                    const h = Math.round(startH + (targetH - startH) * k);
                    if (w !== lastW || h !== lastH) {
                        lastW = w;
                        lastH = h;
                        Neutralino.window.setSize({ width: w, height: h }).catch(() => { });
                    }
                    if (hasPos) {
                        const x = Math.round(startX + (targetX - startX) * k);
                        const y = Math.round(startY + (targetY - startY) * k);
                        if (x !== lastX || y !== lastY) {
                            lastX = x;
                            lastY = y;
                            Neutralino.window.move(x, y).catch(() => { });
                        }
                    }
                    if (t < 1) requestAnimationFrame(tick);
                    else resolve();
                };
                requestAnimationFrame(tick);
            });
            if (token !== this.windowTransitionToken) return;
            await this.positionWindow(targetSize, top);
        })();
        this.windowTransition = run;
        try {
            await run;
        } finally {
            if (this.windowTransition === run) this.windowTransition = null;
        }
    },

    windowVisible: true,

    hideMainWindow(source = 'unknown') {
        if (typeof Onboarding !== 'undefined' && Onboarding.active) {
            try { void Neutralino.window.focus(); } catch (error) { }
            return;
        }
        const apply = () => {
            const changed = this.windowVisible;
            this.windowVisible = false;
            if (changed) TrayHost.scheduleUpdate(false);
        };
        try {
            const task = Neutralino.window.hide();
            if (task && typeof task.then === 'function') task.then(apply).catch((error) => {
                void Logger.error('隐藏窗口失败', { module: 'window', action: 'hide', context: { source } }, error);
            });
            else apply();
        } catch (error) {
            void Logger.error('隐藏窗口失败', { module: 'window', action: 'hide', context: { source } }, error);
        }
    },

    async showMainWindow() {
        const settingsOpen = this.el.viewMain.classList.contains('settings-open');
        if (!settingsOpen) this.unmountSettingsPanel();
        this.applyUiScale(AppData.uiScale);
        this.appliedMainWidth = null;
        this.timelineFit = { mode: '', density: 0 };
        try {
            if (settingsOpen) {
                await this.positionWindow(this.computeSettingsWindowSize(), APP_CONFIG.topOffset);
            } else {
                await this.positionWindow(APP_CONFIG.windowSize, APP_CONFIG.topOffset);
            }
            await this.setWindowDragRegion('main');
            await Neutralino.window.show();
            this.windowVisible = true;
            TrayHost.scheduleUpdate(true);
            await this.applyAlwaysOnTop(settingsOpen ? true : AppData.alwaysOnTop);
            await Neutralino.window.focus();
            this.scheduleFitWindow(200);
        } catch (error) {
            void Logger.error('显示窗口失败', { module: 'window', action: 'show' }, error);
            throw error;
        }
    },

    trayBound: false,
    trayIconPathCache: new Map(),
    async initTray() {
        this.trayBound = await TrayHost.start();
        if (this.trayBound) void Logger.info('原生托盘已就绪', { module: 'tray', action: 'init-complete' });
    },

    async getTrayIconPath(fileName) {
        if (this.trayIconPathCache.has(fileName)) return this.trayIconPathCache.get(fileName);
        const errors = [];
        const remember = async (candidate) => {
            const absolutePath = await Neutralino.filesystem.getAbsolutePath(candidate);
            this.trayIconPathCache.set(fileName, absolutePath);
            return absolutePath;
        };
        for (const candidate of this.getTrayIconCandidates(fileName)) {
            try {
                const stats = await Neutralino.filesystem.getStats(candidate);
                if (!stats.isFile) continue;
                return await remember(candidate);
            } catch (error) {
                errors.push(`${candidate} => ${error?.message || error}`);
            }
        }
        const resourcePaths = [
            fileName,
            `${(APP_CONFIG.documentRoot || '/www/').replace(/^\/+|\/+$/g, '')}/${fileName}`
        ];
        for (const resourcePath of resourcePaths) {
            try {
                const content = await Neutralino.filesystem.readBinaryFile(resourcePath).catch(() => Neutralino.filesystem.readFile(resourcePath));
                if (!content) continue;
                const tempPath = await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, fileName);
                if (typeof content === 'string') await Neutralino.filesystem.writeFile(tempPath, content);
                else await Neutralino.filesystem.writeBinaryFile(tempPath, content);
                return await remember(tempPath);
            } catch (error) {
                errors.push(`${resourcePath} => ${error?.message || error}`);
            }
        }
        void Logger.warn('托盘图标路径解析失败', { module: 'tray', action: 'resolve', context: { errors } });
        throw new Error(errors.join(' | ') || `未找到托盘图标: ${fileName}`);
    },

    getTrayIconCandidates(fileName) {
        const documentRoot = (APP_CONFIG.documentRoot || '/www/').replace(/^\/+|\/+$/g, '');
        const cwd = typeof window.NL_CWD === 'string' ? window.NL_CWD : '';
        const path = typeof window.NL_PATH === 'string' ? window.NL_PATH : '';
        const bases = [
            documentRoot,
            path ? `${path}/${documentRoot}` : '',
            cwd ? `${cwd}/${documentRoot}` : '',
            path,
            cwd
        ].filter((base) => typeof base === 'string' && base.length > 0);
        const candidates = [];
        for (const base of bases) {
            const separator = base.includes('\\') ? '\\' : '/';
            const normalized = base.replace(/[\\/]+$/, '') || '.';
            const candidate = `${normalized}${separator}${fileName}`;
            if (!candidates.includes(candidate)) candidates.push(candidate);
        }
        return candidates;
    },

    async toggleAutoStart() {
        const enabled = AppData.autoStart !== true;
        try {
            await Startup.setEnabled(enabled);
            AppData.autoStart = enabled;
            await Store.saveToRegistry(AppData);
            this.el.inputAutoStart.checked = enabled;
            TrayHost.scheduleUpdate();
        } catch (error) {
            void Logger.error('开机自启设置失败', { module: 'startup', action: 'toggle' }, error);
            await this.showDialogWithRoom(() => Dialog.alert(error.message || String(error), '设置失败', 'danger'));
        }
    },

    async handleRefresh() {
        this.el.btnRefresh.classList.remove('rotating');
        void this.el.btnRefresh.offsetWidth;
        this.el.btnRefresh.classList.add('rotating');
        await App.refreshAll();
        setTimeout(() => this.el.btnRefresh.classList.remove('rotating'), 600);
    },

    validateConfig(config) {
        if (!config || typeof config !== 'object' || Array.isArray(config)) {
            throw new Error('配置文件根节点必须是 JSON 对象');
        }
        if (!config.weather || typeof config.weather !== 'object') {
            throw new Error('配置缺少 weather 对象');
        }
        if (!config.courses || typeof config.courses !== 'object' || Array.isArray(config.courses)) {
            throw new Error('配置缺少 courses 对象');
        }
        if (!config.weather.jwtConfig || typeof config.weather.jwtConfig !== 'object') {
            config.weather.jwtConfig = {};
        }
        if (config.weather.provider !== undefined && !Object.prototype.hasOwnProperty.call(APP_CONFIG.weatherProviders, config.weather.provider)) {
            throw new Error('天气服务商不受支持');
        }
        const stringFields = ['apiHost', 'location', 'realLocation'];
        for (const field of stringFields) {
            const value = config.weather[field];
            if (value !== undefined && value !== null && typeof value !== 'string') {
                throw new Error(`天气配置 ${field} 必须是字符串`);
            }
        }
        if (config.weather.apiKey !== undefined && config.weather.apiKey !== null && typeof config.weather.apiKey !== 'string') {
            throw new Error('天气 API Key 必须是字符串');
        }
        if (config.weather.providers !== undefined &&
            (!config.weather.providers || typeof config.weather.providers !== 'object' || Array.isArray(config.weather.providers))) {
            throw new Error('天气服务商配置必须是对象');
        }
        for (const [provider, providerConfig] of Object.entries(config.weather.providers || {})) {
            if (!Object.prototype.hasOwnProperty.call(APP_CONFIG.weatherProviders, provider) ||
                !providerConfig || typeof providerConfig !== 'object' || Array.isArray(providerConfig)) {
                throw new Error(`天气服务商配置无效：${provider}`);
            }
            for (const field of ['apiHost', 'apiKey']) {
                if (providerConfig[field] !== undefined && providerConfig[field] !== null && typeof providerConfig[field] !== 'string') {
                    throw new Error(`${provider} 的 ${field} 必须是字符串`);
                }
            }
            if (providerConfig.jwtConfig !== undefined &&
                (!providerConfig.jwtConfig || typeof providerConfig.jwtConfig !== 'object' || Array.isArray(providerConfig.jwtConfig))) {
                throw new Error(`${provider} 的 JWT 配置无效`);
            }
            if (providerConfig.jwtConfig?.privateKey !== undefined && typeof providerConfig.jwtConfig.privateKey !== 'string') {
                throw new Error(`${provider} 的私钥必须是字符串`);
            }
        }
        const jwtFields = ['kid', 'sub', 'iss', 'privateKey'];
        for (const field of jwtFields) {
            const value = config.weather.jwtConfig[field];
            if (value !== undefined && value !== null && typeof value !== 'string') {
                throw new Error(`JWT 配置 ${field} 必须是字符串`);
            }
        }
        const nestedMinutes = Number(config.weather.weatherRefreshMinutes);
        if (Number.isInteger(nestedMinutes) && nestedMinutes >= 1) {
            if (config.weatherRefreshMinutes === undefined) config.weatherRefreshMinutes = nestedMinutes;
            delete config.weather.weatherRefreshMinutes;
        }
        if (config.fontFamily !== undefined && config.fontFamily !== null && typeof config.fontFamily !== 'string') {
            throw new Error('全局字体必须是字符串');
        }
        if (config.fontSizeScale !== undefined && config.fontSizeScale !== null) {
            const scale = Number(config.fontSizeScale);
            if (!Number.isFinite(scale)) throw new Error('全局字号缩放必须是数字');
            config.fontSizeScale = Math.max(80, Math.min(150, Math.round(scale)));
        }
        if (config.mainWindowWidth !== undefined) {
            config.mainWindowWidth = DisplaySettings.normalizeWindowWidth(
                config.mainWindowWidth, DEFAULT_MAIN_WINDOW_WIDTH, APP_CONFIG.maxWindowWidth
            );
        }
        if (config.uiScale !== undefined) config.uiScale = DisplaySettings.normalizeUiScale(config.uiScale);
        if (config.windowOpacity !== undefined) config.windowOpacity = normalizeWindowOpacity(config.windowOpacity);
        if (config.alwaysOnTop !== undefined) config.alwaysOnTop = config.alwaysOnTop === true;
        if (config.courseFont !== undefined && config.courseFont !== null && typeof config.courseFont !== 'string') {
            throw new Error('课程字体必须是字符串');
        }
        if (config.courseFontSize !== undefined && config.courseFontSize !== null) {
            const size = Number(config.courseFontSize);
            if (!Number.isFinite(size)) throw new Error('课程字号必须是数字');
            config.courseFontSize = Math.max(12, Math.min(32, Math.round(size)));
        }
        for (const day of Object.keys(DAY_MAP)) {
            if (!Array.isArray(config.courses[day])) continue;
            for (const course of config.courses[day]) {
                if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(course.start || '') ||
                    !/^([01]\d|2[0-3]):[0-5]\d$/.test(course.end || '')) {
                    throw new Error(`课程时间格式无效：${course.start || ''}-${course.end || ''}`);
                }
            }
        }
        const validateCourseMap = (courseMap, label) => {
            if (!courseMap || typeof courseMap !== 'object' || Array.isArray(courseMap)) {
                throw new Error(`${label}必须是按星期组织的对象`);
            }
            for (const day of Object.keys(DAY_MAP)) {
                if (courseMap[day] !== undefined && !Array.isArray(courseMap[day])) {
                    throw new Error(`${label}的${DAY_MAP[day]}课程必须是数组`);
                }
                for (const course of courseMap[day] || []) {
                    if (!course || typeof course !== 'object' ||
                        !/^([01]\d|2[0-3]):[0-5]\d$/.test(course.start || '') ||
                        !/^([01]\d|2[0-3]):[0-5]\d$/.test(course.end || '')) {
                        throw new Error(`${label}包含无效课程时间`);
                    }
                }
            }
        };
        if (config.courseRotation !== undefined) {
            if (!config.courseRotation || typeof config.courseRotation !== 'object' || Array.isArray(config.courseRotation)) {
                throw new Error('课表轮换配置无效');
            }
            if (config.courseRotation.startDate !== undefined &&
                Schedule.getDateKey(config.courseRotation.startDate) !== config.courseRotation.startDate) {
                throw new Error('轮换起始日期格式无效');
            }
            if (config.courseRotation.weeks !== undefined &&
                (!Array.isArray(config.courseRotation.weeks) || config.courseRotation.weeks.length > 7)) {
                throw new Error('轮换周期最多支持 8 周');
            }
            (config.courseRotation.weeks || []).forEach((week, index) => validateCourseMap(week, `第 ${index + 2} 周`));
        }
        if (config.courseOverrides !== undefined) {
            if (!config.courseOverrides || typeof config.courseOverrides !== 'object' || Array.isArray(config.courseOverrides)) {
                throw new Error('单日临时安排配置无效');
            }
            Object.entries(config.courseOverrides).forEach(([date, override]) => {
                if (Schedule.getDateKey(date) !== date || !override || typeof override !== 'object' ||
                    !Array.isArray(override.courses)) {
                    throw new Error(`自定义课程日期或内容无效：${date}`);
                }
                override.courses.forEach((course) => {
                    if (!course || typeof course !== 'object' ||
                        !/^([01]\d|2[0-3]):[0-5]\d$/.test(course.start || '') ||
                        !/^([01]\d|2[0-3]):[0-5]\d$/.test(course.end || '')) {
                        throw new Error(`自定义课程时间无效：${date}`);
                    }
                });
            });
        }
        if (config.displayProfiles !== undefined && !Array.isArray(config.displayProfiles)) {
            throw new Error('显示方案必须是数组');
        }
        const profileIds = new Set();
        (config.displayProfiles || []).forEach((profile) => {
            if (!profile || typeof profile.id !== 'string' || !profile.id ||
                typeof profile.name !== 'string' || !profile.name.trim()) {
                throw new Error('显示方案缺少有效的名称或标识');
            }
            if (profileIds.has(profile.id)) throw new Error(`显示方案标识重复：${profile.id}`);
            profileIds.add(profile.id);
            if (profile.theme && !['default', 'ocean', 'forest', 'midnight', 'graphite', 'high-contrast', 'monochrome'].includes(profile.theme)) {
                throw new Error(`显示方案主题无效：${profile.name}`);
            }
            if (profile.customBottomText !== undefined && typeof profile.customBottomText !== 'string') {
                throw new Error(`显示方案自定义信息必须是文本：${profile.name}`);
            }
            for (const field of ['showWeather', 'showTimeline', 'showClock', 'showCourseTime', 'showBottomText', 'showClockSeconds', 'showNetwork', 'showVolume']) {
                if (profile[field] !== undefined && typeof profile[field] !== 'boolean') {
                    throw new Error(`显示方案 ${field} 必须是布尔值：${profile.name}`);
                }
            }
        });
        if (config.displayRules !== undefined) delete config.displayRules;
    },

    maskSecret(value) {
        const text = String(value || '').trim();
        if (!text) return '';
        if (/-----BEGIN/.test(text)) return '•••••••• (PEM 私钥已隐藏)';
        if (text.length <= 8) return '••••••';
        return `${text.slice(0, 4)}••••${text.slice(-4)}`;
    },

    buildConfigPreview(config, source, sectionsOnly = false) {
        const esc = (value) => this.escapeHtml(value);
        const currentVersion = String(window.NL_APPVERSION || '').trim();
        const fileVersion = String(config?.version || '').trim();
        const versionMatch = Boolean(fileVersion) && fileVersion === currentVersion;
        const weather = config?.weather || {};
        const jwt = weather.jwtConfig || {};
        const courses = config?.courses || {};

        let totalCourses = 0;
        let activeDays = 0;
        const dayKeys = Object.keys(DAY_MAP);
        dayKeys.forEach((day) => {
            const list = Array.isArray(courses[day]) ? courses[day] : [];
            if (list.length) activeDays += 1;
            totalCourses += list.length;
        });

        const item = (label, value, options = {}) => {
            const { secret = false, critical = false } = options;
            const text = secret ? this.maskSecret(value) : String(value ?? '').trim();
            const display = text ? esc(text) : '未设置';
            const classes = [];
            if (!text) classes.push('empty');
            if (critical) classes.push('critical');
            const cls = classes.length ? ` class="${classes.join(' ')}"` : '';
            const title = text && !secret ? `` : '';
            const mark = critical ? '<i class="import-preview-critical-mark" aria-hidden="true">●</i>' : '';
            return `<div class="import-preview-item${critical ? ' is-critical' : ''}"><span>${mark}${esc(label)}</span><b${cls}${title}>${display}</b></div>`;
        };

        const versionBadge = versionMatch
            ? '<span class="import-preview-badge">版本一致</span>'
            : `<span class="import-preview-badge warning">${fileVersion ? '版本不一致' : '无版本信息'}</span>`;

        const meta = [
            `<span>来源：<b>${esc(source || '未知')}</b></span>`,
            `<span>文件版本：<b>${esc(fileVersion ? `v${fileVersion}` : '无')}</b></span>`,
            `<span>当前版本：<b>v${esc(currentVersion || '未知')}</b></span>`,
            versionBadge
        ].join('');

        const providerSummary = Object.entries(APP_CONFIG.weatherProviders).map(([provider, details]) => {
            const saved = weather.providers?.[provider] || {};
            const configured = provider === (weather.provider || 'qweather') || saved.apiHost || saved.apiKey ||
                (provider === 'qweather' && (weather.apiHost || jwt.privateKey)) ||
                Boolean(SecretVault.recall(`weather:${provider}:apiKey`) || SecretVault.recall(`jwt:${provider}:privateKey`));
            return `${details.label}${configured ? '（已配置）' : '（未配置）'}`;
        }).join('、');
        const weatherGrid = [
            item('服务商', APP_CONFIG.weatherProviders[weather.provider || 'qweather']?.label || '未知'),
            item('所有服务商配置', providerSummary),
            item('API Host', weather.apiHost, { critical: true }),
            item('API Key', weather.apiKey, { secret: true }),
            item('经纬度', weather.location, { critical: true }),
            item('地区名称', weather.realLocation),
            item('刷新间隔', weather.weatherRefreshMinutes ? `${weather.weatherRefreshMinutes} 分钟` : ''),
            item('JWT KID', jwt.kid, { secret: true }),
            item('JWT SUB', jwt.sub, { secret: true }),
            item('JWT ISS', jwt.iss, { secret: true }),
            item('私钥', jwt.privateKey, { secret: true, critical: true })
        ].join('');

        const daysHtml = dayKeys.map((day) => {
            const count = Array.isArray(courses[day]) ? courses[day].length : 0;
            const cls = count ? 'import-preview-day has-course' : 'import-preview-day';
            return `<span class="${cls}">${esc(DAY_MAP[day])} · ${count} 节</span>`;
        }).join('');

        const todayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()];
        const todayCourses = (Array.isArray(courses[todayKey]) ? courses[todayKey] : [])
            .filter((c) => c && c.start && c.end)
            .slice()
            .sort((a, b) => String(a.start).localeCompare(String(b.start)));
        const courseListHtml = todayCourses.length
            ? todayCourses.map((course) => `
                <div class="import-preview-course">
                    <time>${esc(course.start)}–${esc(course.end)}</time>
                    <em>${esc(course.course || '未命名课程')}</em>
                </div>`).join('')
            : '<span class="import-preview-note">今日暂无课程安排</span>';

        const displayGrid = [
            item('主题', config?.theme, { critical: true }),
            item('全局字体', config?.fontFamily ? String(config.fontFamily).split(',')[0].replace(/'/g, '') : ''),
            item('整体字号', config?.fontSizeScale ? `${config.fontSizeScale}%` : ''),
            item('课程字号', config?.courseFontSize ? `${config.courseFontSize} px` : ''),
            item('底部字号', config?.bottomFontSize ? `${config.bottomFontSize} px` : ''),
            item('底部颜色', config?.bottomColor),
            item('文本位置', `${config?.bottomAlign === 'left' ? '左对齐' : config?.bottomAlign === 'center' ? '居中' : '右对齐'}${Number(config?.bottomOffset) ? ` · 垂直 ${config.bottomOffset} px` : ''}`),
            item('显示天气', config?.showWeather === false ? '已隐藏' : '显示'),
            item('显示网络', config?.showNetwork === false ? '已隐藏' : '显示'),
            item('显示音量', config?.showVolume === false ? '已隐藏' : '显示'),
            item('显示课表', config?.showTimeline === false ? '已隐藏' : '显示'),
            item('显示时钟', config?.showClock === true ? '显示' : '隐藏'),
            item('课程时间', config?.showCourseTime === false ? '已隐藏' : '显示'),
            item('显示自定义信息', config?.showBottomText === false ? '已隐藏' : '显示'),
            item('显示时钟秒数', config?.showClockSeconds === false ? '关闭' : '开启'),
            item('倒计时名称', config?.countdownName),
                item('目标日期', CustomDatePicker.formatDate(config?.countdownDate))
        ].join('');

        const subjects = Array.isArray(config?.subjects) ? config.subjects : [];
        const subjectText = subjects.length ? subjects.slice(0, 12).join('、') + (subjects.length > 12 ? ` 等 ${subjects.length} 项` : '') : '';

        const sections = `
                <div class="import-preview-section">
                    <div class="import-preview-title">天气配置<span>${esc(weather.apiHost ? '已配置' : '未配置')}</span></div>
                    <div class="import-preview-grid">${weatherGrid}</div>
                </div>
                <div class="import-preview-section">
                    <div class="import-preview-title">课程表<span>共 ${totalCourses} 节 · ${activeDays} 天</span></div>
                    <div class="import-preview-days">${daysHtml}</div>
                </div>
                <div class="import-preview-section">
                    <div class="import-preview-title">今日课程（${esc(DAY_MAP[todayKey])}）<span>${todayCourses.length} 节</span></div>
                    <div class="import-preview-list">${courseListHtml}</div>
                </div>
                <div class="import-preview-section">
                    <div class="import-preview-title">显示设置<span>${esc(subjectText ? `课程名称 ${subjects.length} 项` : '')}</span></div>
                    <div class="import-preview-grid">${displayGrid}</div>
                    ${subjectText ? `<div class="import-preview-list"><span class="import-preview-note">课程名称：${esc(subjectText)}</span></div>` : ''}
                </div>`;
        if (sectionsOnly) return sections;

        return `
            <div class="import-preview">
                <div class="import-preview-meta">${meta}</div>
                <div class="import-preview-legend">
                    <i class="import-preview-critical-mark" aria-hidden="true">●</i>标记项为关键配置，导入后将覆盖当前设置
                </div>${sections}
            </div>`;
    },

    async confirmImportPreview(config, source) {
        const currentVersion = String(window.NL_APPVERSION || '').trim();
        const fileVersion = String(config?.version || '').trim();
        const versionMatch = Boolean(fileVersion) && fileVersion === currentVersion;
        const noteHtml = versionMatch
            ? `<div class="import-preview-note">配置版本与当前应用一致，点击「导入并保存」将立即生效。</div>`
            : `<div class="import-preview-warn">
                   <strong><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg> 版本不一致，请谨慎导入</strong>
                   <span>文件版本：${this.escapeHtml(fileVersion ? `v${fileVersion}` : '无版本信息')} · 当前版本：v${this.escapeHtml(currentVersion || '未知')}</span>
                   <span>部分设置可能无法正确读取或丢失，导入后建议逐项核对。</span>
               </div>`;
        const html = this.buildConfigPreview(config, source) + `<div class="import-preview">${noteHtml}</div>`;
        void Logger.info('展示导入预览', {
            module: 'config',
            action: 'preview',
            context: { source, fileVersion: fileVersion || null, currentVersion, versionMatch }
        });
        const confirmed = await Dialog.show({
            title: versionMatch ? '导入前预览' : '导入前预览 · 版本不一致',
            html,
            wide: true,
            type: versionMatch ? 'info' : 'warning',
            buttons: [
                { text: '取消', value: false },
                { text: versionMatch ? '导入并保存' : '仍然导入', value: true, primary: true }
            ]
        });
        return confirmed === true;
    },

    async applyImportedConfig(imported, source) {
        this.validateConfig(imported);
        const currentVersion = String(window.NL_APPVERSION || '').trim();
        const fileVersion = String(imported?.version || '').trim();
        const versionMatch = Boolean(fileVersion) && fileVersion === currentVersion;
        const settingsOpen = this.el.viewMain.classList.contains('settings-open');
        const activeTab = settingsOpen ? (document.querySelector('.tab-btn.active')?.dataset.target || null) : null;

        let proceed = false;
        try {
            proceed = await this.confirmImportPreview(imported, source);
        } catch (error) {
            void Logger.warn('导入预览失败', { module: 'config', action: 'import-preview' }, error);
        }
        if (!proceed) {
            void Logger.info('用户取消导入', { module: 'config', action: 'import-cancel', context: { source } });
            return false;
        }

        if (!imported.weather.jwtConfig) imported.weather.jwtConfig = {};
        imported.weather.provider = imported.weather.provider || 'qweather';
        if (!imported.weather.providers || typeof imported.weather.providers !== 'object') imported.weather.providers = {};
        if (!imported.weather.providers[imported.weather.provider]) {
            imported.weather.providers[imported.weather.provider] = imported.weather.provider === 'qweather'
                ? { apiHost: imported.weather.apiHost || '', jwtConfig: { ...imported.weather.jwtConfig } }
                : { apiKey: imported.weather.apiKey || '' };
        }
        const activeProviderConfig = imported.weather.providers[imported.weather.provider];
        if (imported.weather.provider === 'qweather') {
            imported.weather.apiHost = activeProviderConfig.apiHost || imported.weather.apiHost || '';
            imported.weather.jwtConfig = { ...imported.weather.jwtConfig, ...(activeProviderConfig.jwtConfig || {}) };
        } else {
            imported.weather.apiKey = activeProviderConfig.apiKey || imported.weather.apiKey || '';
        }
        if (!imported.courses) imported.courses = {};
        if (!Array.isArray(imported.subjects)) imported.subjects = [];
        imported.onboardingCompleted = true;
        imported.onboardingCompletedAt = AppData.onboardingCompletedAt || new Date().toISOString();
        delete imported.settingsLock;
        delete imported.version;
        SecretVault.remember('weather:apiHost', imported.weather.apiHost || '');
        SecretVault.remember('weather:location', imported.weather.location || '');
        SecretVault.remember('weather:apiKey', imported.weather.apiKey || '');
        SecretVault.remember('jwt:privateKey', imported.weather.jwtConfig.privateKey || '');
        for (const [provider, providerConfig] of Object.entries(imported.weather.providers)) {
            SecretVault.remember(`weather:${provider}:apiHost`, providerConfig.apiHost || '');
            SecretVault.remember(`weather:${provider}:apiKey`, providerConfig.apiKey || '');
            SecretVault.remember(`jwt:${provider}:privateKey`, providerConfig.jwtConfig?.privateKey || '');
        }

        EditData = imported;
        try {
            const autoStartError = await this.persistSettings({ trigger: 'import', source, versionMatch, close: !settingsOpen });
            void Logger.info('导入配置已保存', { module: 'config', action: 'import-save', context: { source, versionMatch } });
            if (settingsOpen) await this.openSettings(AppData, { tab: activeTab });
            const message = autoStartError
                ? `配置已导入，但开机自启设置失败：${autoStartError.message || autoStartError}`
                : (versionMatch ? '配置已导入并保存' : '配置已导入，版本不一致，请核对设置');
            this.showToast(message, autoStartError || !versionMatch ? 'warning' : 'info');
        } catch (error) {
            void Logger.error('导入配置保存失败', { module: 'config', action: 'import-save' }, error);
            throw error;
        }
        return true;
    },

    async showDialogWithRoom(showFn) {
        const inSettings = this.el.viewMain.classList.contains('settings-open');
        if (inSettings) return showFn();
        await this.positionWindow({ width: APP_CONFIG.windowSize.width, height: Math.round(getScreenCssSize().availHeight * 0.78) });
        try {
            return await showFn();
        } finally {
            await this.positionWindow({ width: APP_CONFIG.windowSize.width, height: APP_CONFIG.windowSize.height }, APP_CONFIG.topOffset);
        }
    },

    handleDragEnter(event) {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault();
        if (this.el.dropOverlay) this.el.dropOverlay.classList.add('active');
    },

    handleDragOver(event) {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        if (this.el.dropOverlay) this.el.dropOverlay.classList.add('active');
    },

    handleDragLeave(event) {
        if (event.relatedTarget) return;
        if (this.el.dropOverlay) this.el.dropOverlay.classList.remove('active');
    },

    async handleDrop(event) {
        event.preventDefault();
        if (this.el.dropOverlay) this.el.dropOverlay.classList.remove('active');
        const files = Array.from(event.dataTransfer?.files || []);
        if (!files.length) return;
        if (files.length !== 1) {
            await this.showDialogWithRoom(() => Dialog.alert('一次只能拖入一个文件', '导入失败', 'warning'));
            return;
        }
        const file = files[0];
        const fileName = String(file.name || '').toLowerCase();
        if (fileName.endsWith('.json')) {
            await this.loadDroppedConfig(file);
            return;
        }
        if (/\.(xlsx|xls|csv)$/.test(fileName)) {
            if (!this.el.viewMain.classList.contains('settings-open')) {
                await this.openSettingsPanel('courses');
            }
            if (!this.el.viewMain.classList.contains('settings-open')) {
                await Dialog.alert('设置界面尚未就绪，请稍后重试导入课表', '导入失败', 'warning');
                return;
            }
            await this.importCoursesSpreadsheet(file);
            return;
        }
        await this.showDialogWithRoom(() => Dialog.alert('请拖入 JSON 配置或 Excel / CSV 课表文件', '导入失败', 'warning'));
    },

    async loadDroppedConfig(file) {
        try {
            const fileName = file.name || '';
            if (!fileName.toLowerCase().endsWith('.json')) {
                throw new Error('请拖入 JSON 格式的配置文件');
            }
            const imported = JSON.parse(await file.text());
            this.validateConfig(imported);
            if (!this.el.viewMain.classList.contains('settings-open')) {
                await this.openSettingsPanel('main');
            }
            const applied = await this.applyImportedConfig(imported, fileName);
            if (!applied) return;
            void Logger.info('配置拖入成功', {
                module: 'config',
                action: 'drag-import',
                context: { fileName }
            });
        } catch (error) {
            void Logger.error('配置拖入失败', { module: 'config', action: 'drag-import' }, error);
            await this.showDialogWithRoom(() => Dialog.alert(error.message || String(error), '导入失败', 'danger'));
        }
    },

    async downloadCourseTemplate() {
        try {
            if (typeof XLSX === 'undefined') throw new Error('Excel 组件尚未加载');
            const workbook = XLSX.utils.book_new();
            const rows = [
                ['周次', '星期', '开始时间', '结束时间', '课程', '备注'],
                [1, '周一', '08:00', '08:45', '语文', ''],
                [2, '周一', '08:00', '08:45', '数学', '可选；不填写时按第 1 周处理']
            ];
            XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), '课程表');
            const path = await Neutralino.os.showSaveDialog('保存 Excel 课表模板', {
                forceOverwrite: true,
                defaultPath: 'classbroom-course-template.xlsx',
                filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }]
            });
            if (!path) return;
            const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
            await Neutralino.filesystem.writeBinaryFile(path, bytes);
            await Dialog.alert(path, '模板已保存');
        } catch (error) {
            await Dialog.alert(error.message || String(error), '模板生成失败', 'danger');
        }
    },

    async exportCoursesSpreadsheet() {
        try {
            if (typeof XLSX === 'undefined') throw new Error('Excel 组件尚未加载');
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(
                workbook,
                XLSX.utils.aoa_to_sheet(CourseExport.buildRotationRows(EditData, DAY_MAP)),
                '常规课表'
            );
            XLSX.utils.book_append_sheet(
                workbook,
                XLSX.utils.aoa_to_sheet(CourseExport.buildOverrideRows(EditData)),
                '单日临时安排'
            );
            const path = await Neutralino.os.showSaveDialog('导出 Excel 课表', {
                forceOverwrite: true,
                defaultPath: 'classbroom-courses.xlsx',
                filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }]
            });
            if (!path) return;
            const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
            await Neutralino.filesystem.writeBinaryFile(path, bytes);
            await Dialog.alert(path, '课表已导出');
        } catch (error) {
            await Dialog.alert(error.message || String(error), '课表导出失败', 'danger');
        }
    },

    async importCoursesSpreadsheet(droppedFile = null) {
        try {
            if (typeof XLSX === 'undefined') throw new Error('Excel 组件尚未加载');
            let fileName;
            let fileData;
            if (droppedFile) {
                fileName = droppedFile.name || '';
                const isCsv = /\.csv$/i.test(fileName);
                fileData = isCsv ? await droppedFile.text() : await droppedFile.arrayBuffer();
            } else {
                const paths = await Neutralino.os.showOpenDialog('导入 Excel 课表', {
                    multiSelections: false,
                    filters: [{ name: 'Excel / CSV 课表', extensions: ['xlsx', 'xls', 'csv'] }]
                });
                if (!paths?.length) return;
                fileName = paths[0];
                const isCsv = /\.csv$/i.test(fileName);
                fileData = isCsv
                    ? await Neutralino.filesystem.readFile(fileName)
                    : await Neutralino.filesystem.readBinaryFile(fileName);
            }
            const isCsv = /\.csv$/i.test(fileName);
            const workbook = XLSX.read(fileData, { type: isCsv ? 'string' : 'array', cellDates: false });
            const sheetName = workbook.SheetNames[0];
            if (!sheetName) throw new Error('工作簿中没有工作表');
            const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false });
            const parsed = CourseImport.parseRows(rows);
            if (parsed.errors.length) {
                await Dialog.alert(parsed.errors.slice(0, 12).join('\n'), '课表内容有误', 'warning');
                return;
            }
            const groups = new Map();
            parsed.entries.forEach((entry) => {
                const key = `${entry.week}:${entry.day}`;
                groups.set(key, (groups.get(key) || 0) + 1);
            });
            const summary = [...groups.entries()].map(([key, count]) => {
                const [week, day] = key.split(':');
                return `第${week}周 ${DAY_MAP[day]}：${count} 节`;
            }).join('\n');
            const confirmed = await Dialog.confirm(
                `共识别 ${parsed.entries.length} 节课程，将替换文件中出现的轮换周和星期，其他安排不变。\n\n${summary}`,
                { title: '确认导入课表', confirmText: '导入并替换' }
            );
            if (!confirmed) return;

            const maxWeek = Math.max(...parsed.entries.map((entry) => entry.week));
            while (EditData.courseRotation.weeks.length < maxWeek - 1) EditData.courseRotation.weeks.push({});
            const replacements = new Map();
            parsed.entries.forEach((entry) => {
                const key = `${entry.week}:${entry.day}`;
                if (!replacements.has(key)) replacements.set(key, []);
                replacements.get(key).push({ start: entry.start, end: entry.end, course: entry.course, note: entry.note });
            });
            replacements.forEach((courses, key) => {
                const [week, day] = key.split(':');
                const weekCourses = Number(week) === 1 ? EditData.courses : EditData.courseRotation.weeks[Number(week) - 2];
                weekCourses[day] = courses;
            });
            this.el.cycleWeekCount.value = String(EditData.courseRotation.weeks.length + 1);
            CurrentEditWeek = 1;
            CurrentEditDay = parsed.entries[0].day;
            CurrentEditCourseIndex = null;
            CustomSelect.syncAll();
            CustomDatePicker.syncAll();
            this.renderCourseCycleSelector();
            this.renderDaySelector();
            this.renderCourseList();
            this.markSettingsDirty();
            await Dialog.alert(`已导入 ${parsed.entries.length} 节课程，请保存设置以应用。`, '导入完成');
        } catch (error) {
            void Logger.error('Excel 课表导入失败', { module: 'course', action: 'spreadsheet-import' }, error);
            await Dialog.alert(error.message || String(error), '导入失败', 'danger');
        }
    },

    async importConfig() {
        try {
            const paths = await Neutralino.os.showOpenDialog('导入 ClassBroom 配置', {
                multiSelections: false,
                filters: [{ name: 'JSON 配置', extensions: ['json'] }]
            });
            if (!paths || !paths.length) return;
            const content = await Neutralino.filesystem.readFile(paths[0]);
            const imported = JSON.parse(content);
            const applied = await this.applyImportedConfig(imported, paths[0]);
            if (!applied) return;
            void Logger.info('配置导入成功', { module: 'config', action: 'import', context: { filePath: paths[0] } });
        } catch (error) {
            void Logger.error('配置导入失败', { module: 'config', action: 'import' }, error);
            await this.showDialogWithRoom(() => Dialog.alert(error.message || String(error), '导入失败', 'danger'));
        }
    },

    buildExportPayload(source) {
        const clone = JSON.parse(JSON.stringify(source || {}));
        const weather = clone.weather || {};
        const jwt = weather.jwtConfig || {};
        const activeProvider = weather.provider || 'qweather';
        const weatherProviders = {};
        Object.keys(APP_CONFIG.weatherProviders).forEach((provider) => {
            const saved = weather.providers?.[provider] || {};
            const providerJwt = saved.jwtConfig || (provider === 'qweather' ? jwt : {});
            if (provider === 'qweather') {
                weatherProviders[provider] = {
                    apiHost: saved.apiHost || SecretVault.recall(`weather:${provider}:apiHost`) ||
                        (activeProvider === provider ? weather.apiHost : '') || '',
                    jwtConfig: {
                        kid: providerJwt.kid || '',
                        sub: providerJwt.sub || '',
                        iss: providerJwt.iss || '',
                        privateKey: providerJwt.privateKey || SecretVault.recall('jwt:qweather:privateKey') ||
                            (activeProvider === provider ? SecretVault.recall('jwt:privateKey') : '') || ''
                    }
                };
            } else if (provider === 'weatherApi' || provider === 'openWeatherMap') {
                weatherProviders[provider] = {
                    apiKey: saved.apiKey || SecretVault.recall(`weather:${provider}:apiKey`) ||
                        (activeProvider === provider ? weather.apiKey || SecretVault.recall('weather:apiKey') : '') || ''
                };
            } else {
                weatherProviders[provider] = {};
            }
        });
        const payload = {
            version: window.NL_APPVERSION || '',
            exportedAt: new Date().toISOString(),
            theme: clone.theme || 'default',
            fontFamily: clone.fontFamily || '',
            fontSizeScale: Math.max(80, Math.min(150, Number(clone.fontSizeScale) || 100)),
            mainWindowWidth: DisplaySettings.normalizeWindowWidth(
                clone.mainWindowWidth, DEFAULT_MAIN_WINDOW_WIDTH, APP_CONFIG.maxWindowWidth
            ),
            uiScale: DisplaySettings.normalizeUiScale(clone.uiScale),
            uiScaleShortcuts: DisplaySettings.areUiScaleShortcutsEnabled(clone),
            courseFont: clone.courseFont || '',
            courseFontSize: Math.max(12, Math.min(32, Number(clone.courseFontSize) || 15)),
            customBottomText: clone.customBottomText || '',
            bottomFontSize: Math.max(8, Math.min(30, Number(clone.bottomFontSize) || 10)),
            bottomColor: clone.bottomColor || '#64748b',
            bottomAlign: ['left', 'center', 'right'].includes(clone.bottomAlign) ? clone.bottomAlign : 'right',
            bottomOffset: Math.max(-20, Math.min(20, Math.round(Number(clone.bottomOffset) || 0))),
            showWeather: clone.showWeather !== false,
            showTimeline: clone.showTimeline !== false,
            showClock: clone.showClock === true,
            showCourseTime: clone.showCourseTime !== false,
            showBottomText: clone.showBottomText !== false,
            showClockSeconds: clone.showClockSeconds !== false,
            showNetwork: clone.showNetwork !== false,
            showVolume: clone.showVolume !== false,
            alwaysOnTop: clone.alwaysOnTop === true,
            windowOpacity: normalizeWindowOpacity(clone.windowOpacity),
            countdownName: clone.countdownName || '',
            countdownDate: clone.countdownDate || '',
            weatherRefreshMinutes: Number(clone.weatherRefreshMinutes) || 10,
            settingsAlwaysOnTop: clone.settingsAlwaysOnTop === true,
            launchEnabled: clone.launchEnabled === true,
            launchTime: /^([01]\d|2[0-3]):([0-5]\d)$/.test(clone.launchTime || '') ? clone.launchTime : '08:00',
            logLevel: ['DEBUG', 'INFO', 'WARN', 'ERROR'].includes(clone.logLevel) ? clone.logLevel : 'WARN',
            experimentalCourseAdjust: clone.experimentalCourseAdjust === true,
            experimentalAutoClassMode: clone.experimentalAutoClassMode === true,
            experimentalClassProgressHeight: normalizeClassProgressHeight(clone.experimentalClassProgressHeight),
            autoStart: clone.autoStart === true,
            subjects: Array.isArray(clone.subjects) ? clone.subjects : [],
            courses: clone.courses || {},
            weather: {
                provider: weather.provider || 'qweather',
                providers: weatherProviders,
                apiHost: weather.apiHost || '',
                apiKey: weather.apiKey || SecretVault.recall(`weather:${activeProvider}:apiKey`) || SecretVault.recall('weather:apiKey'),
                location: weather.location || '',
                realLocation: weather.realLocation || '',
                jwtConfig: {
                    kid: jwt.kid || '',
                    sub: jwt.sub || '',
                    iss: jwt.iss || '',
                    privateKey: jwt.privateKey || SecretVault.recall('jwt:qweather:privateKey') || SecretVault.recall('jwt:privateKey')
                }
            }
        };
        const known = new Set(['version', 'exportedAt', 'theme', 'fontFamily', 'fontSizeScale', 'mainWindowWidth', 'uiScale', 'courseFont',
            'courseFontSize', 'customBottomText', 'bottomFontSize', 'bottomColor', 'countdownName', 'countdownDate',
            'weatherRefreshMinutes', 'launchEnabled', 'launchTime', 'autoStart', 'subjects', 'courses', 'weather',
            'bottomAlign', 'bottomOffset', 'showWeather', 'showTimeline', 'showClock', 'showCourseTime', 'showBottomText',
            'showClockSeconds', 'alwaysOnTop', 'windowOpacity',
            'showNetwork', 'showVolume',
            'lastUpdateCheckAt', 'latestKnownVersion',
            'onboardingCompleted', 'onboardingCompletedAt', 'launchEnabled', 'launchTime', 'logLevel', 'experimentalCourseAdjust', 'experimentalAutoClassMode', 'experimentalClassProgressHeight', 'settingsAlwaysOnTop', 'uiScaleShortcuts']);
        Object.keys(clone).forEach((key) => {
            if (!known.has(key)) payload[key] = clone[key];
        });
        return payload;
    },

    buildExportPreview(payload, path) {
        const sections = this.buildConfigPreview(payload, path, true);
        return `<div class="import-preview">
            <div class="import-preview-legend">导出文件已按「外观 → 课程表 → 天气」的顺序整理，可直接分享或备份</div>
            ${sections}
            <div class="import-preview-path">保存位置：${this.escapeHtml(path)}</div>
        </div>`;
    },

    async exportConfig() {
        try {
            const inSettings = this.el.viewMain.classList.contains('settings-open');
            if (inSettings) this.cacheWeatherProviderFields(this.el.inputWeatherProvider.value || 'qweather');
            const payload = this.buildExportPayload(inSettings ? EditData : AppData);
            const path = await Neutralino.os.showSaveDialog('导出 ClassBroom 配置', {
                forceOverwrite: true,
                defaultPath: 'classbroom-config.json',
                filters: [{ name: 'JSON 配置', extensions: ['json'] }]
            });
            if (!path) return;
            let exists = false;
            try {
                const stats = await Neutralino.filesystem.getStats(path);
                exists = Boolean(stats?.isFile);
            } catch (error) {
                exists = false;
            }
            if (exists) {
                const confirmed = await Dialog.confirm(`文件已存在，是否覆盖？\n${path}`, {
                    title: '覆盖已有文件',
                    confirmText: '覆盖',
                    cancelText: '取消',
                    type: 'warning'
                });
                if (!confirmed) return;
            }
            const confirmed = await Dialog.show({
                title: '导出前预览',
                html: this.buildExportPreview(payload, path),
                wide: true,
                type: 'info',
                buttons: [
                    { text: '取消', value: false },
                    { text: '写入文件', value: true, primary: true }
                ]
            });
            if (confirmed !== true) return;
            await Neutralino.filesystem.writeFile(path, JSON.stringify(payload, null, 2));
            void Logger.info('配置导出成功', { module: 'config', action: 'export', context: { filePath: path, version: payload.version } });
            await Dialog.alert(path, '导出成功');
        } catch (error) {
            void Logger.error('配置导出失败', { module: 'config', action: 'export' }, error);
            await Dialog.alert(error.message || String(error), '导出失败', 'danger');
        }
    },

    async openSettings(configToEdit = null, options = {}) {
        const { tab = null, guide = false } = options;
        EditData = configToEdit
            ? JSON.parse(JSON.stringify(configToEdit))
            : JSON.parse(JSON.stringify(AppData));
        if (!EditData.weather) EditData.weather = { jwtConfig: {} };
        if (!EditData.weather.jwtConfig) EditData.weather.jwtConfig = {};
        if (!EditData.courses) EditData.courses = {};
        if (!EditData.courseRotation || typeof EditData.courseRotation !== 'object' || Array.isArray(EditData.courseRotation)) EditData.courseRotation = {};
        if (!Array.isArray(EditData.courseRotation.weeks)) EditData.courseRotation.weeks = [];
        if (!EditData.courseRotation.startDate) {
            EditData.courseRotation.startDate = Schedule.getDateKey(Schedule.getMonday(new Date()));
        }
        if (typeof EditData.uiScaleShortcuts !== 'boolean') EditData.uiScaleShortcuts = true;
        if (!EditData.courseOverrides || typeof EditData.courseOverrides !== 'object' || Array.isArray(EditData.courseOverrides)) EditData.courseOverrides = {};
        if (typeof EditData.logLevel !== 'string') EditData.logLevel = 'WARN';
        if (typeof EditData.experimentalCourseAdjust !== 'boolean') EditData.experimentalCourseAdjust = false;
        if (typeof EditData.experimentalAutoClassMode !== 'boolean') EditData.experimentalAutoClassMode = false;
        EditData.experimentalClassProgressHeight = normalizeClassProgressHeight(EditData.experimentalClassProgressHeight);
        if (typeof EditData.settingsAlwaysOnTop !== 'boolean') EditData.settingsAlwaysOnTop = false;
        Logger.setMinLevel(EditData.logLevel);
        if (typeof EditData.experimentalCourseAdjust !== 'boolean') EditData.experimentalCourseAdjust = false;
        if (typeof EditData.logLevel !== 'string') EditData.logLevel = 'WARN';
        Object.values(EditData.courseOverrides).forEach((override) => {
            if (!override || typeof override !== 'object') return;
            if (override.mode !== 'full' && override.mode !== 'single') override.mode = 'single';
        });
        if (!Array.isArray(EditData.displayProfiles)) EditData.displayProfiles = [];
        this.blockOrderDraft = this.normalizeBlockOrder(EditData.blockOrder);
        EditData.blockOrder = this.blockOrderDraft.slice();
        delete EditData.displayRules;
        if (typeof EditData.showBottomText !== 'boolean' && typeof EditData.showBottom === 'boolean') {
            EditData.showBottomText = EditData.showBottom;
        }
        delete EditData.showBottom;
        if (typeof EditData.showDate !== 'boolean') EditData.showDate = EditData.showClock === true;
        CurrentEditWeek = 1;
        const todayOverrideDate = Schedule.getDateKey(new Date());
        const todayOverride = EditData.courseOverrides?.[todayOverrideDate];
        const hasTodayOverride = todayOverride?.mode === 'full'
            || (Array.isArray(todayOverride?.courses)
                && todayOverride.courses.some((course) => course?.overridden === true));
        CurrentOverrideDate = EditData.experimentalCourseAdjust === true && hasTodayOverride ? todayOverrideDate : '';
        this.el.cycleWeekCount.value = String(EditData.courseRotation.weeks.length + 1);
        this.el.cycleStartDate.value = EditData.courseRotation.startDate;

        if (hasTodayOverride) {
            const resolved = Schedule.resolveCourses(todayOverrideDate, EditData);
            CurrentEditDay = resolved.day;
            CurrentEditWeek = resolved.week;
        }
        this.renderSubjectList();
        this.renderDisplayProfileEditor();
        const activeProvider = EditData.weather.provider || 'qweather';
        const hasProviderConfigs = EditData.weather.providers && typeof EditData.weather.providers === 'object';
        if (!hasProviderConfigs) EditData.weather.providers = {};
        if (!EditData.weather.providers[activeProvider]) {
            EditData.weather.providers[activeProvider] = activeProvider === 'qweather'
                ? { apiHost: EditData.weather.apiHost || '', jwtConfig: { ...EditData.weather.jwtConfig } }
                : { apiKey: EditData.weather.apiKey || '' };
        }
        this.el.inputWeatherProvider.value = activeProvider;
        CustomSelect.setValue('select-weather-provider', activeProvider);
        this.activeWeatherProvider = activeProvider;
        this.loadWeatherProviderFields(activeProvider);
        this.updateWeatherProviderFields();
        this.el.inputLocation.value = EditData.weather.location || '';
        this.syncLocationPartsFromField();
        this.el.inputRealLocation.value = EditData.weather.realLocation || '';
        this.el.inputAutoStart.checked = EditData.autoStart === true;
        if (this.el.inputLaunchEnabled) this.el.inputLaunchEnabled.checked = EditData.launchEnabled === true;
        if (this.el.inputLaunchTime) this.el.inputLaunchTime.value = /^([01]\d|2[0-3]):([0-5]\d)$/.test(EditData.launchTime || '') ? EditData.launchTime : '08:00';
        this.el.inputTheme.value = EditData.theme || 'default';
        CustomSelect.setValue('select-theme', this.el.inputTheme.value);
        if (this.el.inputProfileBottomText) this.el.inputProfileBottomText.value = EditData.customBottomText || '';
        this.el.inputWeatherRefreshMinutes.value = EditData.weatherRefreshMinutes || 10;
        if (this.el.inputLogLevel) {
            const logLevel = ['DEBUG', 'INFO', 'WARN', 'ERROR'].includes(EditData.logLevel) ? EditData.logLevel : 'WARN';
            this.el.inputLogLevel.value = logLevel;
            CustomSelect.setValue('select-log-level', logLevel);
            Logger.setMinLevel(logLevel);
        }
        if (this.el.inputExperimentalCourseAdjust) {
            this.el.inputExperimentalCourseAdjust.checked = EditData.experimentalCourseAdjust === true;
        }
        if (this.el.inputExperimentalAutoClassMode) {
            this.el.inputExperimentalAutoClassMode.checked = EditData.experimentalAutoClassMode === true;
        }
        if (this.el.inputUiScaleShortcuts) {
            this.el.inputUiScaleShortcuts.checked = EditData.uiScaleShortcuts !== false;
        }
        if (this.el.inputExperimentalClassProgressHeight) {
            const height = normalizeClassProgressHeight(EditData.experimentalClassProgressHeight);
            this.el.inputExperimentalClassProgressHeight.value = String(height);
            this.el.experimentalClassProgressHeightLabel.textContent = `${height} px`;
            document.documentElement.style.setProperty('--class-progress-height', `${height}px`);
        }
        if (this.el.inputSettingsAlwaysOnTop) {
            this.el.inputSettingsAlwaysOnTop.checked = EditData.settingsAlwaysOnTop === true;
        }
        CurrentEditCourseIndex = null;
        this.el.inputCountdownName.value = EditData.countdownName || '';
        this.el.inputCountdownDate.value = EditData.countdownDate || '';
        this.el.inputBottomFontSize.value = EditData.bottomFontSize || 10;
        this.el.inputBottomOffset.value = Math.max(-20, Math.min(20, Number(EditData.bottomOffset) || 0));
        this.setBottomAlign(EditData.bottomAlign || 'right');
        this.syncBottomOffsetLabel();
        this.el.inputCourseFontSize.value = EditData.courseFontSize || 15;
        this.el.inputFontFamily.value = EditData.fontFamily || '';
        this.el.inputFontSizeScale.value = EditData.fontSizeScale || 100;
        this.el.inputUiScale.value = DisplaySettings.normalizeUiScale(EditData.uiScale);
        if (this.el.inputMainHeightPercent) {
            this.el.inputMainHeightPercent.value = String(normalizeMainHeightPercent(EditData.mainHeightPercent));
            this.syncMainHeightPercentLabel();
        }
        if (this.el.inputMainWindowWidth) {
            this.el.inputMainWindowWidth.value = String(DisplaySettings.normalizeWindowWidth(
                EditData.mainWindowWidth, DEFAULT_MAIN_WINDOW_WIDTH, APP_CONFIG.maxWindowWidth
            ));
            this.syncMainWindowWidthLabel();
        }
        if (this.el.inputSnapToTop) this.el.inputSnapToTop.checked = EditData.snapToTop === true;
        if (this.el.inputAlwaysOnTop) this.el.inputAlwaysOnTop.checked = EditData.alwaysOnTop === true;
        if (this.el.inputWindowOpacity) {
            this.el.inputWindowOpacity.value = String(normalizeWindowOpacity(EditData.windowOpacity));
            this.syncWindowOpacityLabel();
        }
        this.renderDragLockState();
        this.syncFontSizeScaleLabel();
        this.syncUiScaleLabel();
        this.applyUiScale(this.el.inputUiScale.value);
        this.applyWindowOpacity(EditData.windowOpacity);
        this.syncRangeLabels();
        this.updateFontPreview();
        CustomSelect.setValue('select-font-family', this.el.inputFontFamily.value);
        this.el.inputBottomColor.value = EditData.bottomColor || '#64748b';
        this.renderSubjectList();
        this.renderDisplayProfileEditor();
        this.renderCourseCycleSelector();
        this.renderCourseModeControls();
        CustomSelect.syncAll();
        CustomDatePicker.syncAll();
        if (this.el.aboutVersion) this.el.aboutVersion.textContent = Updater.normalizeVersion(window.NL_APPVERSION) || '--';
        this.renderAboutUpdateState();

        this.renderCourseList(); 
        this.renderBlockOrderEditor();

        this.bindSettingsDirtyTracking();
        ToggleSwitch.bindAll(this.el.viewSettings || document);
        this.loadDisplayProfileForm();
        this.settingsSnapshot = this.getSettingsSnapshot();
        this.settingsUndoData = JSON.parse(JSON.stringify(EditData));
        this.syncSettingsActionButtons();
        this.syncScaledViewBounds();
        if (tab) this.switchTab(tab);
        if (guide) this.runWeatherGuide();
        return true;
    },

    async openSettingsPanel(tab = null) {
        if (this.settingsOpening) return;
        if (this.el.viewMain.classList.contains('settings-open')) {
            if (tab) this.switchTab(tab);
            this.mountSettingsPanel();
            await this.ensureSettingsVisible();
            return;
        }
        this.settingsOpening = true;
        try {
            const opened = await this.openSettings(null, { tab });
            if (!opened) return;
            try {
                await this.expandForSettings();
            } catch (error) {
                void Logger.warn('设置窗口尺寸调整失败', { module: 'window', action: 'expand-settings' }, error);
            }
            this.mountSettingsPanel();
            this.markSettingsOpened();
            await this.applyAlwaysOnTop(EditData.settingsAlwaysOnTop === true || AppData.settingsAlwaysOnTop === true || AppData.alwaysOnTop === true);
            await this.ensureSettingsVisible();
        } catch (error) {
            void Logger.error('设置打开失败', { module: 'window', action: 'open-settings' }, error);
            await Dialog.alert(`设置界面打开失败：${error.message || error}`, '设置无法打开', 'danger');
        } finally {
            this.settingsOpening = false;
        }
    },

    async ensureSettingsVisible() {
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        const panel = this.el.settingsPanel;
        const rect = panel?.getBoundingClientRect();
        const isVisible = panel
            && !panel.hidden
            && panel.parentElement === this.el.viewMain
            && rect?.width >= 200
            && rect.height >= 80;
        if (isVisible) return;
        this.mountSettingsPanel();
        try {
            await this.positionWindow(this.computeSettingsWindowSize(), APP_CONFIG.topOffset);
        } catch (error) {
            void Logger.warn('设置面板尺寸兜底失败', { module: 'window', action: 'ensure-settings' }, error);
        }
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    },

    computeSettingsWindowSize() {
        const screen = getScreenCssSize();
        return {
            width: Math.min(APP_CONFIG.maxWindowWidth || 1920, Math.max(APP_CONFIG.windowSize.width, Math.round(screen.availWidth * 0.86))),
            height: Math.min(Math.max(420, Math.round(screen.availHeight - 48)), Math.round(screen.availHeight * 0.92))
        };
    },

    mountSettingsPanel() {
        if (!this.el.settingsPanel || !this.el.viewSettings) return;
        if (this.el.viewSettings.parentElement !== this.el.settingsPanel) {
            this.el.settingsPanel.appendChild(this.el.viewSettings);
        }
        ['left', 'top', 'right', 'bottom', 'width', 'height', 'scale', 'transform'].forEach((prop) => {
            this.el.viewSettings.style.removeProperty(prop);
        });
        this.el.viewSettings.classList.add('settings-embedded');
        this.el.viewSettings.classList.remove('hidden');
        this.el.settingsPanel.hidden = false;
        this.el.viewMain.classList.add('settings-open');
        this.syncScaledViewBounds();
        void this.setWindowDragRegion('main');
    },

    markSettingsOpened() {
        ToggleSwitch.bindAll(this.el.viewSettings || document);
        requestAnimationFrame(() => {
            this.el.viewSettings?.querySelector('.settings-body')?.scrollTo(0, 0);
        });
    },

    async expandForSettings() {
        await this.beforeExpandForSettings();
        await this.animateWindowSize(this.computeSettingsWindowSize(), APP_CONFIG.topOffset, { animate: true });
    },

    async beforeExpandForSettings() {
        if (this.el.viewSettings.parentElement !== this.el.settingsPanel) return;
        this.el.settingsPanel.hidden = true;
        if (this.el.viewSettings.parentElement) {
            this.el.viewSettings.parentElement.insertBefore(this.el.viewSettings, this.el.settingsPanel.nextSibling);
        }
    },

    switchTab(target) {
        if (!target) return;
        if (target === 'bottom') target = 'main';
        document.querySelectorAll('.tab-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.target === target);
        });
        document.querySelectorAll('.tab-content').forEach((content) => {
            content.classList.toggle('active', content.id === `tab-${target}`);
        });
        const targetEl = document.getElementById(`tab-${target}`);
        if (targetEl) void targetEl.offsetWidth;
        if (target === 'bottom' || target === 'main') {
            this.loadDisplayProfileForm();
        }
    },

    mergeSettingsTabs() {
        const main = document.getElementById('tab-main');
        const bottom = document.getElementById('tab-bottom');
        if (!main || !bottom) return;
        const children = Array.from(bottom.children);
        const templateSection = children.find((section) => section.querySelector('.placeholder-groups'));
        children.forEach((section) => {
            if (section === templateSection) return;
            main.appendChild(section);
        });
        if (templateSection) main.appendChild(templateSection);
        bottom.remove();
    },

    
    async openDeveloperLog(openDirectory = false) {
        try {
            if (openDirectory) {
                await Neutralino.os.open(window.NL_DATAPATH);
                return;
            }
            if (!Logger.logPath) {
                Logger.logPath = await Neutralino.filesystem.getJoinedPath(window.NL_DATAPATH, 'classbroom.log');
            }
            await Neutralino.os.open(Logger.logPath);
        } catch (error) {
            void Logger.error('打开日志失败', { module: 'developer', action: 'open-log' }, error);
            await Dialog.alert(error.message || '无法打开日志文件', '日志无法打开', 'danger');
        }
    },

    runWeatherGuide() {
        const provider = this.el.inputWeatherProvider;
        if (!provider) return;
        provider.closest('.form-group')?.scrollIntoView({ block: 'nearest' });
        provider.focus({ preventScroll: true });
    },

    getWeatherProviderConfig(provider) {
        if (!EditData.weather.providers || typeof EditData.weather.providers !== 'object') EditData.weather.providers = {};
        if (!EditData.weather.providers[provider] || typeof EditData.weather.providers[provider] !== 'object') {
            EditData.weather.providers[provider] = {};
        }
        return EditData.weather.providers[provider];
    },

    cacheWeatherProviderFields(provider) {
        const config = this.getWeatherProviderConfig(provider);
        if (provider === 'qweather') {
            config.apiHost = this.el.inputApiHost.value.trim() || SecretVault.recall('weather:qweather:apiHost') || config.apiHost || '';
            const jwt = config.jwtConfig || {};
            config.jwtConfig = {
                kid: this.el.inputKid.value.trim(),
                sub: this.el.inputSub.value.trim(),
                iss: this.el.inputIss.value.trim(),
                privateKey: this.el.inputPrivateKey.value.trim() || SecretVault.recall('jwt:qweather:privateKey') || jwt.privateKey ||
                    SecretVault.recall('jwt:privateKey') || (EditData.weather.provider === provider ? EditData.weather.jwtConfig?.privateKey : '') || ''
            };
            return;
        }
        config.apiKey = this.el.inputWeatherApiKey.value.trim() || SecretVault.recall(`weather:${provider}:apiKey`) || config.apiKey ||
            (EditData.weather.provider === provider ? EditData.weather.apiKey || SecretVault.recall('weather:apiKey') : '') || '';
    },

    loadWeatherProviderFields(provider) {
        const config = this.getWeatherProviderConfig(provider);
        const isQWeather = provider === 'qweather';
        const jwt = config.jwtConfig || (isQWeather ? EditData.weather.jwtConfig || {} : {});
        this.el.inputApiHost.value = isQWeather
            ? config.apiHost || SecretVault.recall('weather:qweather:apiHost') || (EditData.weather.provider === provider ? EditData.weather.apiHost : '') || ''
            : '';
        this.el.inputKid.value = isQWeather ? jwt.kid || '' : '';
        this.el.inputSub.value = isQWeather ? jwt.sub || '' : '';
        this.el.inputIss.value = isQWeather ? jwt.iss || '' : '';
        this.el.inputPrivateKey.value = '';
        const savedPrivateKey = isQWeather && Boolean(jwt.privateKey || SecretVault.recall('jwt:qweather:privateKey') || SecretVault.recall('jwt:privateKey'));
        this.el.inputPrivateKey.placeholder = savedPrivateKey ? '已保存私钥，留空则保持不变' : '-----BEGIN PRIVATE KEY-----...';
        this.el.inputWeatherApiKey.value = '';
        const savedApiKey = !isQWeather && Boolean(config.apiKey || SecretVault.recall(`weather:${provider}:apiKey`) ||
            (EditData.weather.provider === provider && (EditData.weather.apiKey || SecretVault.recall('weather:apiKey'))));
        this.el.inputWeatherApiKey.placeholder = savedApiKey ? '已保存密钥，留空则保持不变' : '输入 API Key';
    },

    switchWeatherProvider() {
        const previous = this.activeWeatherProvider || EditData.weather.provider || 'qweather';
        this.cacheWeatherProviderFields(previous);
        const provider = this.el.inputWeatherProvider.value || 'qweather';
        this.loadWeatherProviderFields(provider);
        this.activeWeatherProvider = provider;
        this.updateWeatherProviderFields();
        this.markSettingsDirty();
    },

    updateWeatherProviderFields() {
        const provider = this.el.inputWeatherProvider.value || 'qweather';
        const isQWeather = provider === 'qweather';
        const needsApiKey = ['weatherApi', 'openWeatherMap'].includes(provider);
        this.el.weatherApiHostGroup.hidden = !isQWeather;
        this.el.weatherQWeatherGuide.hidden = !isQWeather;
        this.el.weatherJwtSection.hidden = !isQWeather;
        this.el.weatherApiKeySection.hidden = !needsApiKey;
        this.el.weatherProviderHint.textContent = {
            qweather: '和风天气需要 API Host 与 JWT 凭据，并支持天气预警',
            openMeteo: '无需密钥；提供当前天气，不包含天气预警',
            weatherApi: '需要 API Key；当前天气和预警由 forecast 接口提供',
            openWeatherMap: '需要 API Key；当前天气可用，不包含天气预警'
        }[provider] || '';
    },

    normalizeLocationText(value) {
        return String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/[\s·,，、]/g, '');
    },

    splitLocation(value) {
        const parts = String(value || '').split(',');
        return { longitude: (parts[0] || '').trim(), latitude: (parts[1] || '').trim() };
    },

    syncLocationPartsFromField() {
        const { longitude, latitude } = this.splitLocation(this.el.inputLocation?.value);
        if (this.el.inputLongitude) this.el.inputLongitude.value = longitude;
        if (this.el.inputLatitude) this.el.inputLatitude.value = latitude;
    },

    syncLocationFieldFromParts() {
        if (!this.el.inputLocation) return;
        const longitude = String(this.el.inputLongitude?.value || '').trim();
        const latitude = String(this.el.inputLatitude?.value || '').trim();
        this.el.inputLocation.value = (longitude || latitude) ? `${longitude},${latitude}` : '';
    },

    formatLocationLabel(result) {
        const parts = [result.name, result.admin3, result.admin2, result.admin1, result.country].filter(Boolean);
        return parts.filter((part, index) => parts.findIndex((candidate) => this.normalizeLocationText(candidate) === this.normalizeLocationText(part)) === index).join(' · ');
    },

    async searchWeatherLocations() {
        const query = this.el.inputLocationQuery.value.trim();
        if (query.length < 2) {
            this.el.locationSearchStatus.textContent = '请输入至少两个字符';
            return;
        }
        this.el.btnSearchLocation.disabled = true;
        this.el.locationSearchStatus.textContent = '正在搜索地区…';
        try {
            const queryText = this.normalizeLocationText(query);
            const results = await API.searchLocations(query);
            const rankedResults = results.filter((result) => result.name &&
                result.latitude !== null && result.latitude !== undefined && Number.isFinite(Number(result.latitude)) &&
                result.longitude !== null && result.longitude !== undefined && Number.isFinite(Number(result.longitude)));
            rankedResults.sort((resultA, resultB) => {
                const rank = (result) => {
                    const name = this.normalizeLocationText(result.name);
                    if (name === queryText) return 0;
                    if (name.startsWith(queryText)) return 1;
                    if (name.includes(queryText)) return 2;
                    return 3;
                };
                return rank(resultA) - rank(resultB) || (Number(resultB.population) || 0) - (Number(resultA.population) || 0);
            });
            const seenCoordinates = new Set();
            this.locationResults = rankedResults.filter((result) => {
                const coordinateKey = `${Number(result.latitude).toFixed(5)},${Number(result.longitude).toFixed(5)}`;
                if (seenCoordinates.has(coordinateKey)) return false;
                seenCoordinates.add(coordinateKey);
                return true;
            });
            const labels = this.locationResults.map((result) => this.formatLocationLabel(result));
            const labelCounts = new Map(labels.map((label) => [label, labels.filter((item) => item === label).length]));
            const options = this.locationResults.map((result, index) => {
                const label = labels[index];
                const coordinates = `(${Number(result.latitude).toFixed(4)}, ${Number(result.longitude).toFixed(4)})`;
                return { value: String(index), label: labelCounts.get(label) > 1 ? `${label} ${coordinates}` : label };
            });
            CustomSelect.setOptions('select-geocoding-result', options);
            CustomSelect.setValue('select-geocoding-result', '');
            this.el.locationSearchStatus.textContent = options.length
                ? `找到 ${options.length} 个地区，选择匹配项以填入位置`
                : '没有找到匹配地区';
        } catch (error) {
            this.locationResults = [];
            CustomSelect.setOptions('select-geocoding-result', []);
            CustomSelect.setValue('select-geocoding-result', '');
            this.el.locationSearchStatus.textContent = '地区查询失败，请检查网络后重试';
        } finally {
            this.el.btnSearchLocation.disabled = false;
        }
    },

    async locateWeatherByIp() {
        this.el.btnLocateByIp.disabled = true;
        this.el.locationSearchStatus.textContent = '正在根据公网 IP 推测位置…';
        try {
            const result = await API.locateByIp();
            if (result.latitude === null || result.latitude === undefined || result.longitude === null || result.longitude === undefined ||
                !Number.isFinite(Number(result.latitude)) || !Number.isFinite(Number(result.longitude))) {
                throw new Error('定位服务未返回有效坐标');
            }
            const location = {
                name: result.city,
                admin1: result.region,
                country: result.country
            };
            this.el.inputLocation.value = `${Number(result.longitude).toFixed(5)},${Number(result.latitude).toFixed(5)}`;
            this.syncLocationPartsFromField();
            this.el.inputRealLocation.value = this.formatLocationLabel(location);
            this.el.locationSearchStatus.textContent = `已填入：${this.el.inputRealLocation.value}（IP 定位仅供参考）`;
            this.markSettingsDirty();
        } catch (error) {
            this.el.locationSearchStatus.textContent = 'IP 定位失败，可改用地区搜索或手动填写经纬度';
            void Logger.warn('IP 地区定位失败', { module: 'weather', action: 'ip-geolocation' }, error);
        } finally {
            this.el.btnLocateByIp.disabled = false;
        }
    },

    applySelectedLocation() {
        const value = this.el.inputGeocodingResult.value;
        if (value === '') return;
        const result = this.locationResults[Number(value)];
        if (!result || !Number.isFinite(Number(result.longitude)) || !Number.isFinite(Number(result.latitude))) return;
        this.el.inputLocation.value = `${Number(result.longitude).toFixed(5)},${Number(result.latitude).toFixed(5)}`;
        this.syncLocationPartsFromField();
        this.el.inputRealLocation.value = this.formatLocationLabel(result);
        this.el.locationSearchStatus.textContent = '已填入地区和经纬度';
        this.markSettingsDirty();
    },

    async openWeatherProvider() {
        const provider = this.el.inputWeatherProvider.value || 'qweather';
        const details = APP_CONFIG.weatherProviders[provider] || APP_CONFIG.weatherProviders.qweather;
        const dialog = Dialog.show({
            title: `${details.label} 控制台`,
            html: `<div class="provider-browser"><div class="provider-browser-toolbar"><span>若页面未显示或无法登录，请使用系统浏览器打开。</span><button id="btn-weather-provider-external" class="btn btn-secondary" type="button">在系统浏览器打开</button></div><span id="weather-provider-open-error" role="status"></span><iframe class="provider-browser-frame" src="${this.escapeHtml(details.url)}" referrerpolicy="no-referrer" sandbox="allow-forms allow-scripts allow-same-origin allow-popups"></iframe></div>`,
            wide: true,
            buttons: [{ text: '关闭', value: true, primary: true }]
        });
        document.getElementById('btn-weather-provider-external')?.addEventListener('click', async () => {
            try {
                await Neutralino.os.open(details.url);
            } catch (error) {
                const status = document.getElementById('weather-provider-open-error');
                if (status) status.textContent = error.message || String(error);
            }
        });
        await dialog;
    },

    willCloseSettingsWindow: false,
    settingsUndoData: null,
    async closeSettings({ silent = false, save = true } = {}) {
        if (WINDOW_MODE !== 'main') {
            this.willCloseSettingsWindow = true;
            await WindowManager.closeSelf();
            return;
        }
        const hasPending = save && this.hasPendingSettings();
        if (hasPending && !await this.collectSettingsForm()) return;

        this.unmountSettingsPanel();
        this.applyUiScale(AppData.uiScale);
        await this.applyAlwaysOnTop(AppData.settingsAlwaysOnTop === true ? true : AppData.alwaysOnTop);
        this.appliedMainWidth = null;
        this.timelineFit = { mode: '', density: 0 };
        await this.animateWindowSize({ width: APP_CONFIG.windowSize.width, height: APP_CONFIG.windowSize.height }, APP_CONFIG.topOffset);
        if (!silent) this.scheduleFitWindow(200);

        if (hasPending) {
            const overlay = document.getElementById('settings-save-overlay');
            if (overlay) overlay.hidden = false;
            void this.persistSettings({ trigger: 'save-button', close: false }).then((autoStartError) => {
                if (autoStartError) void Dialog.alert(`其余配置已保存。\n${autoStartError.message || autoStartError}`, '开机自启设置失败', 'warning');
            }).catch((error) => {
                void Logger.error('设置保存失败', { module: 'config', action: 'save' }, error);
                void Dialog.alert(`保存失败，请检查内容！\n${error.message}`, '保存失败', 'danger');
            }).finally(() => {
                const overlay = document.getElementById('settings-save-overlay');
                if (overlay) overlay.hidden = true;
                this.refreshMainView();
            });
        } else {
            this.refreshMainView();
        }
    },

    refreshMainView() {
        if (WINDOW_MODE !== 'main') return;
        App.refreshCourses();
        this.renderCustomBottomInfo();
        void App.refreshWeather();
    },

    undoSettings() {
        if (!this.settingsUndoData) return;
        void this.openSettings(this.settingsUndoData);
    },

    unmountSettingsPanel() {
        const panel = this.el.settingsPanel;
        const view = this.el.viewSettings;
        if (panel && view) {
            view.classList.add('hidden');
            view.classList.remove('settings-embedded');
            if (view.parentElement === panel && panel.parentElement) {
                panel.parentElement.insertBefore(view, panel.nextSibling);
            }
            panel.hidden = true;
        }
        this.el.viewMain.classList.remove('settings-open');
        this.el.viewMain.scrollTop = 0;
        this.syncScaledViewBounds();
        void this.setWindowDragRegion('main');
    },

    getSettingsSnapshot() {
        const fields = [
            'inputApiHost', 'inputLocation', 'inputRealLocation', 'inputKid', 'inputSub', 'inputIss',
            'inputPrivateKey', 'inputWeatherApiKey', 'inputTheme', 'inputWeatherRefreshMinutes',
            'inputCountdownName', 'inputCountdownDate', 'inputBottomFontSize', 'inputBottomColor',
            'inputCourseFont', 'inputCourseFontSize', 'inputFontFamily', 'inputFontSizeScale',
            'inputUiScale', 'inputMainWindowWidth',
            'inputMainHeightPercent',
            'inputBottomOffset', 'inputWindowOpacity'
        ];
        const values = fields.map((key) => this.el[key]?.value ?? '');
        values.push(this.el.inputWeatherProvider?.value || 'qweather');
        values.push(this.el.inputAutoStart?.checked === true);
        values.push(this.el.inputLaunchEnabled?.checked === true);
        values.push(this.el.inputLaunchTime?.value || '08:00');
        values.push(this.el.inputSnapToTop?.checked === true);
        values.push(this.el.inputAlwaysOnTop?.checked === true);
        values.push(this.el.inputUiScaleShortcuts?.checked !== false);
        values.push(this.getBottomAlign());
        values.push(
            this.el.inputProfileShowWeather?.checked === true,
            this.el.inputProfileShowTimeline?.checked === true,
            this.el.inputProfileShowClock?.checked === true,
            this.el.inputProfileShowDate?.checked === true,
            this.el.inputProfileShowCourseTime?.checked !== false,
            this.el.inputProfileShowBottom?.checked === true,
            this.el.inputProfileShowSeconds?.checked === true,
            this.el.inputProfileBottomText?.value || '',
            this.el.cycleWeekCount?.value || '',
            this.el.cycleStartDate?.value || '',
            JSON.stringify(this.normalizeBlockOrder(this.blockOrderDraft || EditData?.blockOrder))
        );
        return JSON.stringify({ values, editData: EditData });
    },

    hasPendingSettings() {
        try {
            this.cacheWeatherProviderFields(this.el.inputWeatherProvider?.value || 'qweather');
            this.collectDisplayToggles();
        } catch (error) { }
        return this.settingsSnapshot !== this.getSettingsSnapshot();
    },

    markSettingsDirty() {
        this.syncSettingsActionButtons(true);
    },

    
    syncSettingsActionButtons(dirty = null) {
        if (this.el.btnCloseSettings) this.el.btnCloseSettings.disabled = false;
    },

    bindSettingsDirtyTracking() {
        if (!this.el.viewSettings || this.settingsDirtyBound) return;
        this.el.viewSettings.addEventListener('input', () => this.markSettingsDirty());
        this.el.viewSettings.addEventListener('change', () => this.markSettingsDirty());
        this.settingsDirtyBound = true;
    },

    async persistSettings(context = {}) {
        let autoStartError = null;        if (context.trigger !== 'import') {
            try {
                this.cacheWeatherProviderFields(this.el.inputWeatherProvider.value || 'qweather');
                EditData.weather.provider = this.el.inputWeatherProvider.value || 'qweather';
            } catch (error) {
                void Logger.warn('保存前补存天气字段失败', { module: 'config', action: 'cache-before-save' }, error);
            }
        }
        const startupTask = EditData.autoStart !== (AppData.autoStart === true)
            ? Startup.setEnabled(EditData.autoStart).catch((error) => {
                autoStartError = error;
                void Logger.error('开机自启设置失败', { module: 'startup', action: 'save' }, error);
            })
            : Promise.resolve();
        await Logger.measure('设置保存', async () => {
            await Promise.all([
                startupTask,
                (async () => {
                    await Store.saveToRegistry(EditData);
            AppData = JSON.parse(JSON.stringify(EditData));
            App.scheduleLaunchTime();
            mainWindowHeightPercent = normalizeMainHeightPercent(AppData.mainHeightPercent);
            APP_CONFIG.windowSize.height = computeMainWindowHeight();
            APP_CONFIG.windowSize.width = this.computeMainWindowWidth();
            this.applyUiScale(AppData.uiScale);
            delete AppData.weather.jwtConfig.privateKey;
            delete AppData.weather.apiKey;
            for (const providerConfig of Object.values(AppData.weather.providers || {})) {
                if (!providerConfig || typeof providerConfig !== 'object') continue;
                providerConfig.apiHost = '';
                providerConfig.apiKey = '';
                if (providerConfig.jwtConfig) providerConfig.jwtConfig.privateKey = '';
            }
            AppData.weather.apiHost = SecretVault.recall('weather:apiHost');
            AppData.weather.location = SecretVault.recall('weather:location');
            this.renderDragLockState();
            await this.setWindowDragRegion('main');
            TrayHost.scheduleUpdate();
            this.applyWindowOpacity(AppData.windowOpacity);
            const settingsOpenNow = this.el.viewMain.classList.contains('settings-open');
            await this.applyAlwaysOnTop(settingsOpenNow
                ? (AppData.settingsAlwaysOnTop === true || AppData.alwaysOnTop === true)
                : AppData.alwaysOnTop);
                })()
            ]);
        }, {
            module: 'config',
            action: 'save',
            context: {
                theme: EditData.theme,
                weatherRefreshMinutes: EditData.weatherRefreshMinutes,
                courseDays: Object.keys(EditData.courses || {}).length,
                ...context
            }
        });
        const privateKeyInput = this.el.inputPrivateKey;
        if (privateKeyInput) privateKeyInput.value = '';
        if (EditData.weather?.jwtConfig) EditData.weather.jwtConfig.privateKey = '';
        if (context.close !== false) {
            await this.closeSettings({ save: false });
        } else {
            this.applyUiScale(AppData.uiScale);
            this.settingsSnapshot = this.getSettingsSnapshot();
            this.settingsUndoData = JSON.parse(JSON.stringify(EditData));
            this.syncSettingsActionButtons();
        }
        return autoStartError;
    },

    
    async collectSettingsForm() {
        const provider = this.el.inputWeatherProvider.value || 'qweather';
        this.cacheWeatherProviderFields(provider);
        EditData.weather.provider = provider;
        const providerConfig = this.getWeatherProviderConfig(provider);
        EditData.weather.apiHost = provider === 'qweather' ? providerConfig.apiHost || '' : '';
        EditData.weather.apiKey = provider === 'qweather' ? '' : providerConfig.apiKey || '';
        EditData.weather.jwtConfig = provider === 'qweather' ? { ...providerConfig.jwtConfig } : {};
        SecretVault.remember('weather:apiHost', EditData.weather.apiHost);
        SecretVault.remember('weather:apiKey', EditData.weather.apiKey);
        SecretVault.remember(`weather:${provider}:apiHost`, providerConfig.apiHost || '');
        SecretVault.remember(`weather:${provider}:apiKey`, providerConfig.apiKey || '');
        SecretVault.remember('jwt:privateKey', EditData.weather.jwtConfig.privateKey || '');
        SecretVault.remember(`jwt:${provider}:privateKey`, providerConfig.jwtConfig?.privateKey || '');
        this.syncLocationFieldFromParts();
        EditData.weather.location = this.el.inputLocation.value.trim();
        SecretVault.remember('weather:location', EditData.weather.location);
        EditData.weather.realLocation = this.el.inputRealLocation.value.trim();
        const weatherRefreshMinutes = Number(this.el.inputWeatherRefreshMinutes.value);
        if (!Number.isInteger(weatherRefreshMinutes) || weatherRefreshMinutes < 1 || weatherRefreshMinutes > 1440) {
            await Dialog.alert('天气刷新间隔须为 1 到 1440 分钟', '参数无效', 'warning');
            return false;
        }
        EditData.weatherRefreshMinutes = weatherRefreshMinutes;
        EditData.logLevel = ['DEBUG', 'INFO', 'WARN', 'ERROR'].includes(this.el.inputLogLevel?.value) ? this.el.inputLogLevel.value : 'WARN';
        EditData.experimentalCourseAdjust = this.el.inputExperimentalCourseAdjust?.checked === true;
        EditData.experimentalAutoClassMode = this.el.inputExperimentalAutoClassMode?.checked === true;
        EditData.uiScaleShortcuts = this.el.inputUiScaleShortcuts?.checked !== false;
        EditData.experimentalClassProgressHeight = normalizeClassProgressHeight(this.el.inputExperimentalClassProgressHeight?.value);
        EditData.settingsAlwaysOnTop = this.el.inputSettingsAlwaysOnTop?.checked === true;
        Logger.setMinLevel(EditData.logLevel);
        EditData.autoStart = this.el.inputAutoStart.checked;
        EditData.launchEnabled = this.el.inputLaunchEnabled?.checked === true;
        const launchTime = String(this.el.inputLaunchTime?.value || '').trim();
        if (EditData.launchEnabled && !/^([01]\d|2[0-3]):([0-5]\d)$/.test(launchTime)) {
            await Dialog.alert('请选择有效的开启时间', '参数无效', 'warning');
            return false;
        }
        EditData.launchTime = launchTime || '08:00';
        EditData.theme = this.el.inputTheme.value;
        if (this.el.inputProfileBottomText) EditData.customBottomText = this.el.inputProfileBottomText.value;
        EditData.countdownName = this.el.inputCountdownName.value.trim();
        EditData.countdownDate = this.el.inputCountdownDate.value;
        EditData.bottomFontSize = Math.max(8, Math.min(30, Number(this.el.inputBottomFontSize.value) || 10));
        EditData.courseFont = '';
        EditData.courseFontSize = Math.max(12, Math.min(32, Number(this.el.inputCourseFontSize.value) || 15));
        EditData.fontFamily = this.el.inputFontFamily.value || '';
        EditData.fontSizeScale = Math.max(80, Math.min(150, Number(this.el.inputFontSizeScale.value) || 100));
        EditData.uiScale = DisplaySettings.normalizeUiScale(this.el.inputUiScale.value);
        EditData.mainHeightPercent = normalizeMainHeightPercent(this.el.inputMainHeightPercent?.value);
        if (this.el.inputMainWindowWidth) {
            EditData.mainWindowWidth = DisplaySettings.normalizeWindowWidth(
                this.el.inputMainWindowWidth.value, DEFAULT_MAIN_WINDOW_WIDTH, APP_CONFIG.maxWindowWidth
            );
        }
        EditData.snapToTop = this.el.inputSnapToTop?.checked === true;
        EditData.alwaysOnTop = this.el.inputAlwaysOnTop?.checked === true;
        EditData.windowOpacity = normalizeWindowOpacity(this.el.inputWindowOpacity?.value);
        this.renderDragLockState();
        EditData.bottomColor = this.el.inputBottomColor.value || '#64748b';
        EditData.bottomAlign = this.getBottomAlign();
        EditData.bottomOffset = this.getBottomOffset();
        EditData.showWeather = this.el.inputProfileShowWeather?.checked !== false;
        EditData.showTimeline = this.el.inputProfileShowTimeline?.checked !== false;
        EditData.showClock = this.el.inputProfileShowClock?.checked === true;
        EditData.showDate = this.el.inputProfileShowDate?.checked === true;
        EditData.showCourseTime = this.el.inputProfileShowCourseTime?.checked !== false;
        EditData.showBottomText = this.el.inputProfileShowBottom?.checked !== false;
        EditData.showClockSeconds = this.el.inputProfileShowSeconds?.checked !== false;
        EditData.showNetwork = this.el.inputProfileShowNetwork?.checked !== false;
        EditData.showVolume = this.el.inputProfileShowVolume?.checked !== false;
        EditData.blockOrder = this.normalizeBlockOrder(this.blockOrderDraft || EditData.blockOrder);
        EditData.courseRotation.startDate = Schedule.getDateKey(Schedule.getMonday(this.el.cycleStartDate.value));
        if (!Array.isArray(EditData.subjects)) EditData.subjects = [];
        return true;
    },

    
    async saveSettings({ close = true } = {}) {
        if (!await this.collectSettingsForm()) return;
        if (close && WINDOW_MODE === 'main') {
            await this.closeSettings({ save: false });
        }
        const overlay = close ? document.getElementById('settings-save-overlay') : null;
        if (overlay) overlay.hidden = false;
        try {
            const autoStartError = await this.persistSettings({ trigger: close ? 'save-button' : 'apply-button', close: false });
            if (autoStartError) {
                await Dialog.alert(`其余配置已保存。\n${autoStartError.message || autoStartError}`, '开机自启设置失败', 'warning');
            }
        } catch (error) {
            void Logger.error('设置保存失败', { module: 'config', action: 'save' }, error);
            await Dialog.alert(`保存失败，请检查内容！\n${error.message}`, '保存失败', 'danger');
        } finally {
            if (overlay) overlay.hidden = true;
        }
    },

    renderDisplayProfileEditor() { },

    loadDisplayProfileForm() {
        this.el.inputProfileShowWeather.checked = EditData.showWeather !== false;
        this.el.inputProfileShowTimeline.checked = EditData.showTimeline !== false;
        if (this.el.inputProfileShowClock) this.el.inputProfileShowClock.checked = EditData.showClock === true;
        if (this.el.inputProfileShowDate) this.el.inputProfileShowDate.checked = EditData.showDate === true;
        if (this.el.inputProfileShowSeconds) this.el.inputProfileShowSeconds.checked = EditData.showClockSeconds !== false;
        if (this.el.inputProfileShowCourseTime) this.el.inputProfileShowCourseTime.checked = EditData.showCourseTime !== false;
        if (this.el.inputProfileShowBottom) this.el.inputProfileShowBottom.checked = EditData.showBottomText !== false;
        if (this.el.inputProfileShowNetwork) this.el.inputProfileShowNetwork.checked = EditData.showNetwork !== false;
        if (this.el.inputProfileShowVolume) this.el.inputProfileShowVolume.checked = EditData.showVolume !== false;
        ToggleSwitch.syncAll();
    },

    collectDisplayToggles() {
        EditData.showWeather = this.el.inputProfileShowWeather?.checked !== false;
        EditData.showTimeline = this.el.inputProfileShowTimeline?.checked !== false;
        EditData.showClock = this.el.inputProfileShowClock?.checked === true;
        EditData.showDate = this.el.inputProfileShowDate?.checked === true;
        EditData.showClockSeconds = this.el.inputProfileShowSeconds?.checked !== false;
        EditData.showCourseTime = this.el.inputProfileShowCourseTime?.checked !== false;
        EditData.showBottomText = this.el.inputProfileShowBottom?.checked !== false;
        EditData.showNetwork = this.el.inputProfileShowNetwork?.checked !== false;
        EditData.showVolume = this.el.inputProfileShowVolume?.checked !== false;
    },

    previewDisplayProfileTheme(theme) {
        this.previewedProfileTheme = theme || EditData?.theme || 'default';
        UI.applyTheme(this.previewedProfileTheme);
    },

    temporaryModeActive: false,
    temporaryDate: '',
    temporaryMode: 'full',
    temporarySelectedIndex: null,

    enterTemporaryCourseView() {
        if (!EditData.courseOverrides || typeof EditData.courseOverrides !== 'object') EditData.courseOverrides = {};
        this.temporaryModeActive = true;
        const today = Schedule.getDateKey(new Date());
        const date = EditData.courseOverrides[today] ? today : Schedule.getDateKey(new Date());
        this.setTemporaryDate(date);
        this.el.viewMain?.querySelector('#tab-courses')?.classList.add('temporary-mode');
        if (this.el.btnTemporaryCourses) this.el.btnTemporaryCourses.setAttribute('aria-expanded', 'true');
        if (this.el.temporaryCourseView) this.el.temporaryCourseView.hidden = false;
    },

    exitTemporaryCourseView() {
        this.temporaryModeActive = false;
        this.temporarySelectedIndex = null;
        this.el.viewMain?.querySelector('#tab-courses')?.classList.remove('temporary-mode');
        if (this.el.btnTemporaryCourses) this.el.btnTemporaryCourses.setAttribute('aria-expanded', 'false');
        if (this.el.temporaryCourseView) this.el.temporaryCourseView.hidden = true;
        this.renderCourseList();
    },

    setTemporaryDate(date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return;
        this.temporaryDate = date;
        if (this.el.inputTemporaryDate) {
            this.el.inputTemporaryDate.value = date;
            CustomDatePicker.syncAll();
        }
        const existing = EditData.courseOverrides?.[date];
        this.temporaryMode = existing?.mode === 'single' ? 'single' : 'full';
        if (!existing) this.ensureTemporaryOverride(this.temporaryMode);
        this.renderTemporaryCourseView();
    },

    shiftTemporaryDate(offset) {
        if (!this.temporaryDate) this.temporaryDate = Schedule.getDateKey(new Date());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(this.temporaryDate)) return;
        const [year, month, day] = this.temporaryDate.split('-').map(Number);
        const date = new Date(year, month - 1, day);
        date.setDate(date.getDate() + offset);
        this.setTemporaryDate(Schedule.getDateKey(date));
    },

    ensureTemporaryOverride(mode = this.temporaryMode) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(this.temporaryDate)) return null;
        if (!EditData.courseOverrides || typeof EditData.courseOverrides !== 'object') EditData.courseOverrides = {};
        const resolved = Schedule.resolveCourses(this.temporaryDate, { ...EditData, courseOverrides: {} });
        const existing = EditData.courseOverrides[this.temporaryDate];
        if (!existing) {
            const override = CourseOverride.ensure(EditData.courseOverrides, this.temporaryDate, resolved, mode);
            override.mode = mode;
            override.courses = JSON.parse(JSON.stringify(resolved.courses || []));
            override.courses.forEach((course) => { delete course.overridden; });
            return override;
        }
        if (existing.mode === mode) return existing;
        existing.mode = mode;
        existing.courses = JSON.parse(JSON.stringify(resolved.courses || []));
        existing.courses.forEach((course) => { delete course.overridden; });
        return existing;
    },

    setTemporaryMode(mode) {
        if (!['full', 'single'].includes(mode)) return;
        this.temporaryMode = mode;
        this.temporarySelectedIndex = null;
        const override = this.ensureTemporaryOverride(mode);
        if (mode === 'full') override?.courses?.forEach((course) => { delete course.overridden; });
        this.markSettingsDirty();
        this.renderTemporaryCourseView();
    },

    clearTemporaryCourse() {
        if (!this.temporaryDate) return;
        CourseOverride.remove(EditData.courseOverrides, this.temporaryDate);
        this.temporarySelectedIndex = null;
        this.markSettingsDirty();
        this.renderTemporaryCourseView();
    },

    addTemporaryCourse() {
        const override = this.ensureTemporaryOverride(this.temporaryMode);
        if (!override) return;
        override.courses.push({ start: '08:00', end: '08:45', course: '' });
        if (this.temporaryMode === 'single') override.courses[override.courses.length - 1].overridden = true;
        this.temporarySelectedIndex = override.courses.length - 1;
        this.markSettingsDirty();
        this.renderTemporaryCourseView();
    },

    renderTemporaryCourseView() {
        if (!this.temporaryModeActive) return;
        if (this.el.temporaryCourseView) this.el.temporaryCourseView.hidden = false;
        if (this.el.temporaryCourseDateLabel) {
            const resolved = Schedule.resolveCourses(this.temporaryDate, { ...EditData, courseOverrides: {} });
            this.el.temporaryCourseDateLabel.textContent = `${CustomDatePicker.formatDate(this.temporaryDate)} · ${DAY_MAP[resolved.day] || ''}`;
        }
        this.el.btnTemporaryFull?.classList.toggle('active', this.temporaryMode === 'full');
        this.el.btnTemporarySingle?.classList.toggle('active', this.temporaryMode === 'single');
        this.renderTemporaryCourseList();
    },

    renderTemporaryCourseList() {
        const list = this.el.temporaryCourseList;
        if (!list) return;
        list.innerHTML = '';
        const override = EditData.courseOverrides?.[this.temporaryDate];
        const regular = Schedule.resolveCourses(this.temporaryDate, { ...EditData, courseOverrides: {} }).courses || [];
        const courses = override?.courses?.length ? override.courses : regular;
        if (!courses.length) {
            const empty = document.createElement('div');
            empty.className = 'course-empty-state';
            empty.innerHTML = '<b>该日暂无课程</b><span>点击“添加课程”创建临时安排</span>';
            list.appendChild(empty);
            return;
        }
        courses.forEach((course, index) => {
            const row = document.createElement('div');
            row.className = 'course-item';
            row.classList.toggle('selected', this.temporarySelectedIndex === index);
            row.dataset.courseIndex = String(index);
            row.addEventListener('click', () => {
                if (this.temporarySelectedIndex === index) return;
                this.temporarySelectedIndex = index;
                this.renderTemporaryCourseList();
            });
            if (this.temporarySelectedIndex === index) {
                row.appendChild(this.createCourseEditForm(course, index));
                const timePanel = document.createElement('div');
                timePanel.className = 'course-time-panel';
                timePanel.appendChild(this.createCourseTimeRangeEditor(course));
                row.appendChild(timePanel);
                if (this.temporaryMode === 'single') {
                    const switchWrap = document.createElement('div');
                    switchWrap.className = 'course-editor-switches';
                    const switchButton = document.createElement('button');
                    switchButton.type = 'button';
                    switchButton.className = 'course-override-switch';
                    switchButton.setAttribute('role', 'switch');
                    switchButton.setAttribute('aria-checked', course.overridden === true ? 'true' : 'false');
                    switchButton.append(document.createTextNode('调课'));
                    switchButton.addEventListener('click', (event) => {
                        event.stopPropagation();
                        course.overridden = course.overridden !== true;
                        switchButton.setAttribute('aria-checked', course.overridden ? 'true' : 'false');
                        this.markSettingsDirty();
                    });
                    switchWrap.appendChild(switchButton);
                    row.appendChild(switchWrap);
                }
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn-delete';
                remove.textContent = '×';
                remove.title = '删除课程';
                remove.addEventListener('click', (event) => {
                    event.stopPropagation();
                    courses.splice(index, 1);
                    this.temporarySelectedIndex = null;
                    this.markSettingsDirty();
                    this.renderTemporaryCourseList();
                });
                row.appendChild(remove);
            } else {
                const name = document.createElement('span');
                name.className = 'course-name-summary';
                name.textContent = `${index + 1}. ${course.course || '未设置课程'}`;
                const time = document.createElement('span');
                time.className = 'course-time-summary';
                time.textContent = `${course.start || '--:--'}–${course.end || '--:--'}`;
                row.append(name, time);
                if (course.overridden === true) {
                    const tag = document.createElement('span');
                    tag.className = 'course-adjusted-tag';
                    tag.textContent = '调课';
                    row.appendChild(tag);
                }
            }
            list.appendChild(row);
        });
    },

    getSelectedCourseOverride() {
        return EditData.courseOverrides?.[CurrentOverrideDate] || null;
    },

    getEditCoursesForDay(day) {
        if (!day) return null;
        if (CurrentOverrideDate) {
            if (!EditData.courseOverrides[CurrentOverrideDate]) {
                const resolved = Schedule.resolveCourses(CurrentOverrideDate, EditData);
                CourseOverride.ensure(EditData.courseOverrides, CurrentOverrideDate, resolved, 'full');
            }
            const override = EditData.courseOverrides[CurrentOverrideDate];
            if (!Array.isArray(override.courses)) override.courses = [];
            return override.courses;
        }
        if (!EditData.courses) EditData.courses = {};
        let weekCourses = EditData.courses;
        if (CurrentEditWeek > 1) {
            if (!EditData.courseRotation) EditData.courseRotation = { weeks: [] };
            if (!Array.isArray(EditData.courseRotation.weeks)) EditData.courseRotation.weeks = [];
            while (EditData.courseRotation.weeks.length < CurrentEditWeek - 1) {
                EditData.courseRotation.weeks.push({});
            }
            weekCourses = EditData.courseRotation.weeks[CurrentEditWeek - 2];
        }
        if (!Array.isArray(weekCourses[day])) weekCourses[day] = [];
        return weekCourses[day];
    },

    renderCourseCycleSelector() {
        if (!this.el.cycleWeekSelector) return;
        this.el.cycleWeekSelector.innerHTML = '';
        const weekCount = (EditData.courseRotation?.weeks?.length || 0) + 1;
        for (let week = 1; week <= weekCount; week += 1) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `day-btn ${CurrentEditWeek === week ? 'active' : ''}`;
            button.textContent = weekCount === 2 ? (week === 1 ? 'A周' : 'B周') : `第${week}周`;
            button.addEventListener('click', () => {
                CurrentEditWeek = week;
                CurrentEditCourseIndex = null;
                if (this.getSelectedCourseOverride()?.mode === 'full') {
                    CurrentOverrideDate = '';
                }
                this.renderCourseCycleSelector();
                this.renderDaySelector();
                this.renderCourseList();
            });
            this.el.cycleWeekSelector.appendChild(button);
        }
        this.el.cycleWeekSelector.hidden = weekCount <= 1;
    },

    ensureCourseOverride(mode = 'single') {
        if (!CurrentOverrideDate) return null;
        const existing = EditData.courseOverrides[CurrentOverrideDate];
        if (existing?.mode === 'full') return existing;
        const resolved = Schedule.resolveCourses(CurrentOverrideDate, EditData);
        return CourseOverride.ensure(EditData.courseOverrides, CurrentOverrideDate, resolved, mode);
    },

    getSelectedEditDate(week = CurrentEditWeek) {
        const dayKeys = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
        const dayIndex = dayKeys.indexOf(CurrentEditDay);
        if (dayIndex < 0) return '';
        const anchor = Schedule.getMonday(EditData.courseRotation?.startDate || new Date());
        anchor.setDate(anchor.getDate() + ((week - 1) * 7) + dayIndex);
        return Schedule.getDateKey(anchor);
    },

    startFullDayTemporarySchedule() {
        const date = CurrentOverrideDate || this.getSelectedEditDate();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            void Dialog.alert('请先选择要调课的日期', '参数无效', 'warning');
            return;
        }
        const regular = Schedule.resolveCourses(date, { ...EditData, courseOverrides: {} });
        const override = CourseOverride.ensure(EditData.courseOverrides, date, regular, 'full');
        override.mode = 'full';
        override.courses = JSON.parse(JSON.stringify(regular.courses || []));
        override.courses.forEach((course) => { delete course.overridden; });
        CurrentOverrideDate = date;
        CurrentEditDay = regular.day;
        CurrentEditWeek = regular.week;
        CurrentEditCourseIndex = null;
        this.markSettingsDirty();
        this.renderDaySelector();
        this.renderCourseCycleSelector();
        this.renderCourseList();
    },

    deleteFullDayTemporarySchedule() {
        if (!CurrentOverrideDate) return;
        const override = this.getSelectedCourseOverride();
        if (override?.mode !== 'full') return;
        const date = CurrentOverrideDate;
        const resolved = Schedule.resolveCourses(date, { ...EditData, courseOverrides: {} });
        CourseOverride.remove(EditData.courseOverrides, date);
        CurrentOverrideDate = '';
        CurrentEditDay = resolved.day;
        CurrentEditWeek = resolved.week;
        CurrentEditCourseIndex = null;
        this.markSettingsDirty();
        this.renderDaySelector();
        this.renderCourseCycleSelector();
        this.renderCourseList();
    },

    
    toggleCourseOverride(courseIndex, enabled) {
        if (EditData.experimentalCourseAdjust !== true) return;
        if (enabled && !CurrentOverrideDate) {
            const date = this.getSelectedEditDate();
            if (!date) return;
            CurrentOverrideDate = date;
            const resolved = Schedule.resolveCourses(date, EditData);
            CurrentEditDay = resolved.day;
            CurrentEditWeek = resolved.week;
            const overrideCourses = this.ensureCourseOverride('single').courses;
            courseIndex = Math.min(courseIndex, overrideCourses.length - 1);
            if (courseIndex < 0) {
                CurrentOverrideDate = '';
                return;
            }
        }
        if (this.getSelectedCourseOverride()?.mode === 'full') return;
        const courses = this.getEditCoursesForDay(CurrentEditDay);
        if (!courses || !courses[courseIndex]) return;
        const course = courses[courseIndex];
        if (enabled) {
            const override = this.ensureCourseOverride();
            if (!override) return;
            const target = override.courses[courseIndex];
            if (target) target.overridden = true;
            const label = target?.course || course.course || '未命名课程';
            this.showUndoToast(`已将「${label}」标记为 ${CustomDatePicker.formatDate(CurrentOverrideDate)} 调课`, () => {
                const current = this.getSelectedCourseOverride();
                if (current?.courses?.[courseIndex]) current.courses[courseIndex].overridden = false;
                this.renderCourseList();
                this.markSettingsDirty();
            });
        } else {
            const removed = this.getSelectedCourseOverride();
            const previous = removed?.courses?.[courseIndex]?.overridden;
            const label = removed?.courses?.[courseIndex]?.course || course.course || '未命名课程';
            if (removed?.courses?.[courseIndex]) removed.courses[courseIndex].overridden = false;
            const date = CurrentOverrideDate;
            const undoExitedOverride = this.exitOverrideModeIfEmpty();
            this.showUndoToast(`已取消「${label}」的调课`, () => {
                if (undoExitedOverride && !CurrentOverrideDate) {
                    const resolved = Schedule.resolveCourses(date, { ...EditData, courseOverrides: {} });
                    CurrentOverrideDate = date;
                    CurrentEditDay = resolved.day;
                    CurrentEditWeek = resolved.week;
                    CourseOverride.ensure(EditData.courseOverrides, date, { courses: JSON.parse(JSON.stringify(resolved.courses || [])) });
                }
                if (EditData.courseOverrides?.[date]?.courses?.[courseIndex]) {
                    EditData.courseOverrides[date].courses[courseIndex].overridden = previous !== false;
                }
                this.renderCourseList();
                this.markSettingsDirty();
            });
        }
        this.renderCourseList();
        this.markSettingsDirty();
    },

    exitOverrideModeIfEmpty() {
        if (!CurrentOverrideDate) return false;
        const override = this.getSelectedCourseOverride();
        const hasAdjusted = (override?.courses || []).some((course) => course?.overridden === true);
        if (hasAdjusted) return false;
        CourseOverride.remove(EditData.courseOverrides, CurrentOverrideDate);
        CurrentOverrideDate = '';
        CurrentEditCourseIndex = null;
        this.renderDaySelector();
        this.renderCourseCycleSelector();
        return true;
    },

    renderCourseModeControls() {
        this.el.cycleWeekSelector.hidden = Boolean(CurrentOverrideDate)
            || (EditData.courseRotation?.weeks?.length || 0) === 0;
        CustomSelect.sync('input-cycle-week-count');
    },

    async updateCourseRotationWeekCount() {
        const oldWeeks = EditData.courseRotation.weeks;
        const nextCount = Math.max(1, Math.min(8, Number(this.el.cycleWeekCount.value) || 1));
        const nextWeeks = nextCount - 1;
        if (nextWeeks < oldWeeks.length) {
            const removedWeeks = oldWeeks.slice(nextWeeks);
            const hasCourses = removedWeeks.some((week) => Object.values(week || {}).some((courses) => courses?.length));
            if (hasCourses && !await Dialog.confirm('缩短周期会删除被移除轮换周的课程，是否继续？', { title: '缩短轮换周期', confirmText: '删除并缩短' })) {
                this.el.cycleWeekCount.value = String(oldWeeks.length + 1);
                CustomSelect.sync('input-cycle-week-count');
                return;
            }
            oldWeeks.length = nextWeeks;
        } else {
            while (oldWeeks.length < nextWeeks) oldWeeks.push({});
        }
        CurrentEditWeek = Math.min(CurrentEditWeek, nextCount);
        this.renderCourseCycleSelector();
        this.renderCourseList();
        this.markSettingsDirty();
    },

    updateCourseRotationStartDate() {
        const monday = Schedule.getDateKey(Schedule.getMonday(this.el.cycleStartDate.value));
        this.el.cycleStartDate.value = monday;
        EditData.courseRotation.startDate = monday;
        this.markSettingsDirty();
    },

    renderDaySelector() {
        this.el.daySelector.innerHTML = '';
        this.el.daySelector.hidden = false;
        Object.keys(DAY_MAP).forEach(dayKey => {
            const date = this.getSelectedEditDateForDay(dayKey);
            const fullTemporary = EditData.courseOverrides?.[date]?.mode === 'full';
            const isActiveTemporary = fullTemporary && dayKey === CurrentEditDay && this.getSelectedCourseOverride()?.mode === 'full';

            const button = document.createElement('button');
            button.type = 'button';
            button.className = `day-btn ${dayKey === CurrentEditDay ? 'active' : ''}`;
            button.textContent = isActiveTemporary ? `${DAY_MAP[dayKey]} 临时` : DAY_MAP[dayKey];
            if (isActiveTemporary) button.classList.add('temporary-active');
            button.addEventListener('click', () => this.selectEditDay(dayKey));
            this.el.daySelector.appendChild(button);
        });
        this.syncFullDayTemporaryToggle();
    },

    getSelectedEditDateForDay(dayKey) {
        const dayIndex = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(dayKey);
        if (dayIndex < 0) return '';
        const anchor = Schedule.getMonday(EditData.courseRotation?.startDate || new Date());
        anchor.setDate(anchor.getDate() + ((CurrentEditWeek - 1) * 7) + dayIndex);
        return Schedule.getDateKey(anchor);
    },

    syncFullDayTemporaryToggle() {
        if (!this.el.inputFullTempToggle) return;
        const enabled = EditData.experimentalCourseAdjust === true;
        const date = this.getSelectedEditDateForDay(CurrentEditDay);
        const toggleLabel = this.el.inputFullTempToggle.closest('label');
        if (toggleLabel) toggleLabel.hidden = !enabled;
        this.el.inputFullTempToggle.checked = enabled
            && EditData.courseOverrides?.[date]?.mode === 'full'
            && CurrentOverrideDate === date;
        this.el.inputFullTempToggle.disabled = !enabled || !date;
    },

    syncFullDayAdjustmentControls() {
        if (this.el.inputFullTempToggle) {
            const toggleLabel = this.el.inputFullTempToggle.closest('label');
            if (toggleLabel) toggleLabel.hidden = EditData.experimentalCourseAdjust !== true;
        }
        this.syncFullDayTemporaryToggle();
    },

    deleteFullDayTemporaryScheduleForDay(dayKey) {
        const date = this.getSelectedEditDateForDay(dayKey);
        if (!date) return;
        if (EditData.courseOverrides?.[date]?.mode === 'full') {
            delete EditData.courseOverrides[date];
        }
        CurrentOverrideDate = '';
        this.markSettingsDirty();
        this.renderDaySelector();
        this.renderCourseCycleSelector();
        this.renderCourseList();
    },

    startFullDayTemporaryScheduleForDay(dayKey) {
        if (EditData.experimentalCourseAdjust !== true) return;
        const date = this.getSelectedEditDateForDay(dayKey);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
        const regular = Schedule.resolveCourses(date, { ...EditData, courseOverrides: {} });
        const existing = EditData.courseOverrides?.[date];
        if (existing?.mode !== 'full') {
            const override = CourseOverride.ensure(EditData.courseOverrides, date, regular, 'full');
            override.mode = 'full';
            override.courses = JSON.parse(JSON.stringify(regular.courses || []));
            override.courses.forEach((course) => { delete course.overridden; });
        }
        CurrentOverrideDate = date;
        CurrentEditDay = dayKey;
        CurrentEditWeek = regular.week;
        CurrentEditCourseIndex = null;
        this.markSettingsDirty();
        this.renderCourseCycleSelector();
        this.renderDaySelector();
        this.renderCourseList();
        this.syncFullDayAdjustmentControls();
    },

    selectEditDay(dayKey) {
        const date = this.getSelectedEditDateForDay(dayKey);
        const override = EditData.courseOverrides?.[date];
        if (override?.mode === 'full') {
            CurrentOverrideDate = date;
        } else {
            CurrentOverrideDate = '';
        }
        CurrentEditDay = dayKey;
        CurrentEditCourseIndex = null;
        this.renderDaySelector();
        this.renderCourseCycleSelector();
        this.renderCourseList();
        this.syncFullDayAdjustmentControls();
    },

    toggleCourseMore(force) {
        const panel = this.el?.courseMorePanel;
        if (!panel) return;
        const next = typeof force === 'boolean' ? force : panel.hidden;
        panel.hidden = !next;
        this.el.btnCourseMore?.setAttribute('aria-expanded', next ? 'true' : 'false');
    },

    createCourseEditForm(course, courseIndex, replacedCourse = null) {
        const form = document.createElement('div');
        form.className = 'course-editor-form';
        const subjectMenu = document.createElement('details');
        subjectMenu.className = 'course-subject-menu';
        subjectMenu.id = `course-subject-menu-${courseIndex}`;
        const menuTrigger = document.createElement('summary');
        menuTrigger.className = 'course-subject-menu-trigger';
        menuTrigger.textContent = course.course || '选择课程名称';
        menuTrigger.setAttribute('aria-label', `选择课程名称，当前为${course.course || '未设置'}`);

        const subjectOptions = document.createElement('div');
        subjectOptions.className = 'course-subject-options';
        const subjects = Array.isArray(EditData.subjects) && EditData.subjects.length
            ? [...new Set(EditData.subjects)]
            : ['语文', '数学', '英语'];
        if (course.course && !subjects.includes(course.course)) subjects.push(course.course);
        subjects.forEach((subject) => {
            const subjectButton = document.createElement('button');
            subjectButton.type = 'button';
            subjectButton.className = 'course-subject-option';
            subjectButton.textContent = subject;
            subjectButton.classList.toggle('active', course.course === subject);
            subjectButton.addEventListener('click', (event) => {
                event.stopPropagation();
                const previous = course.course;
                course.course = subject;
                this.applyCourseSubjectChange(courseIndex, course, previous);
            });
            subjectOptions.appendChild(subjectButton);
        });

        const customButton = document.createElement('button');
        customButton.type = 'button';
        customButton.className = 'course-subject-option course-custom-button';
        customButton.textContent = '自定义';
        customButton.addEventListener('click', (event) => {
            event.stopPropagation();
            subjectOptions.innerHTML = '';
            const customInput = document.createElement('input');
            customInput.type = 'text';
            customInput.className = 'course-custom-input';
            customInput.placeholder = '输入自定义课程名称';
            customInput.value = course.course || '';
            AutoFillGuard.apply(customInput);
            customInput.addEventListener('click', (inputEvent) => inputEvent.stopPropagation());
            const confirmButton = document.createElement('button');
            confirmButton.type = 'button';
            confirmButton.className = 'course-custom-confirm';
            confirmButton.textContent = '确定';
            confirmButton.addEventListener('click', (confirmEvent) => {
                confirmEvent.stopPropagation();
                const customName = customInput.value.trim();
                if (!customName) return;
                const previous = course.course;
                course.course = customName;
                if (!Array.isArray(EditData.subjects)) EditData.subjects = [];
                if (!EditData.subjects.includes(customName)) EditData.subjects.push(customName);
                this.renderSubjectList();
                this.applyCourseSubjectChange(courseIndex, course, previous);
            });
            subjectOptions.append(customInput, confirmButton);
            customInput.focus();
            customInput.setSelectionRange(customInput.value.length, customInput.value.length);
        });
        subjectOptions.appendChild(customButton);
        subjectMenu.append(menuTrigger, subjectOptions);

        const editorHint = document.createElement('p');
        editorHint.className = 'course-editor-hint';
        editorHint.textContent = '选择课程名称；拖动时间滑块调整时间，最后保存设置';
        form.append(subjectMenu, editorHint);
        const replacedLabel = this.createReplacedCourseLabel(replacedCourse);
        if (replacedLabel) form.insertBefore(replacedLabel, editorHint);
        return form;
    },

    toggleBulkMode(enabled = !this.bulkMode) {
        this.bulkMode = Boolean(enabled);
        this.bulkSelected = new Set();
        if (this.el.courseList) this.el.courseList.classList.toggle('bulk-mode', this.bulkMode);
        if (this.el.courseBulkBar) this.el.courseBulkBar.hidden = !this.bulkMode;
        if (this.el.btnBulkMode) this.el.btnBulkMode.textContent = this.bulkMode ? '退出批量' : '批量管理';
        CurrentEditCourseIndex = null;
        this.renderCourseList();
    },

    syncBulkBar(total) {
        const count = this.bulkSelected.size;
        if (this.el.inputBulkSelectAll) {
            this.el.inputBulkSelectAll.checked = total > 0 && count >= total;
            this.el.inputBulkSelectAll.indeterminate = count > 0 && count < total;
            this.el.inputBulkSelectAll.disabled = total === 0;
        }
        if (this.el.courseBulkCount) {
            this.el.courseBulkCount.textContent = count ? `已选 ${count} / ${total} 节` : `未选择课程（共 ${total} 节）`;
        }
        [this.el.btnBulkDelete, this.el.btnBulkRename].forEach((button) => {
            if (button) button.disabled = count === 0;
        });
    },

    toggleBulkSelectAll() {
        const courses = this.getEditCoursesForDay(CurrentEditDay) || [];
        this.bulkSelected = CourseBulk.toggleAll(this.bulkSelected, courses.length);
        this.renderCourseList();
    },

    toggleBulkSelect(index) {
        this.bulkSelected = CourseBulk.toggle(this.bulkSelected, index);
        this.renderCourseList();
    },

    async bulkDeleteCourses() {
        const courses = this.getEditCoursesForDay(CurrentEditDay);
        if (!courses || !this.bulkSelected.size) return;
        const count = this.bulkSelected.size;
        const confirmed = await Dialog.confirm(`删除当前列表中的 ${count} 节课程？此操作会立即生效`, {
            title: '批量删除课程', confirmText: `删除 ${count} 节`
        });
        if (!confirmed) return;
        const kept = CourseBulk.removeAt(courses, [...this.bulkSelected]);
        courses.length = 0;
        courses.push(...kept);
        this.bulkSelected = new Set();
        this.renderCourseList();
        this.markSettingsDirty();
    },

    async bulkRenameCourses() {
        const courses = this.getEditCoursesForDay(CurrentEditDay);
        if (!courses || !this.bulkSelected.size) return;
        const subjects = Array.isArray(EditData.subjects) ? EditData.subjects.filter(Boolean) : [];
        const subjectText = subjects.slice(0, 8).map((name) => `<option value="${this.escapeHtml(name)}"></option>`).join('');
        const selected = await Dialog.show({
            title: `批量改名称（${this.bulkSelected.size} 节）`,
            html: `<label for="bulk-rename-input">新课程名称</label><input id="bulk-rename-input" class="settings-pin-entry" type="text" maxlength="40" placeholder="例如：自习" list="bulk-rename-options" autocomplete="off"><datalist id="bulk-rename-options">${subjectText}</datalist>`,
            buttons: [
                { text: '取消', value: false },
                { text: '应用', value: true, primary: true }
            ]
        });
        if (selected !== true) return;
        const name = document.getElementById('bulk-rename-input')?.value.trim() || '';
        if (!name) {
            await Dialog.alert('请输入新的课程名称', '信息不完整', 'warning');
            return;
        }
        const renamed = CourseBulk.renameMany(courses, [...this.bulkSelected], name);
        courses.length = 0;
        courses.push(...renamed);
        this.bulkSelected = new Set();
        this.renderCourseList();
        this.markSettingsDirty();
    },

    createCourseActionButtons(course, index) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-delete';
        remove.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
        remove.title = '删除课程';
        remove.setAttribute('aria-label', `删除${course.course || '未命名课程'}`);
        remove.addEventListener('click', (event) => {
            event.stopPropagation();
            this.deleteCourseWithUndo(courses, index);
        });
        return [remove];
    },
    createCourseOverrideToggle(course, index) {
        if (EditData.experimentalCourseAdjust !== true) return null;
        const wrapper = document.createElement('div');
        wrapper.className = 'course-editor-switches';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'course-override-switch';
        button.setAttribute('role', 'switch');
        button.setAttribute('aria-checked', course.overridden === true ? 'true' : 'false');
        button.setAttribute('aria-label', '调课');
        const track = document.createElement('span');
        track.className = 'course-override-switch-track';
        const knob = document.createElement('span');
        knob.className = 'course-override-switch-knob';
        track.appendChild(knob);
        button.append(track, document.createTextNode('调课'));
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            if (button.disabled) return;
            this.playOverrideSwitchAnimation(button);
            this.toggleCourseOverride(index, button.getAttribute('aria-checked') !== 'true');
        });
        wrapper.appendChild(button);
        return wrapper;
    },

    playOverrideSwitchAnimation(button) {
        button.classList.remove('is-switching');
        void button.offsetWidth;
        button.classList.add('is-switching');
        setTimeout(() => button.classList.remove('is-switching'), 260);
    },

    
    
    applyCourseSubjectChange(courseIndex, course, previous) {
        if (this.temporaryModeActive && this.temporaryMode === 'single') {
            course.overridden = true;
            const override = EditData.courseOverrides?.[this.temporaryDate];
            if (override?.courses?.[courseIndex]) override.courses[courseIndex].overridden = true;
        }
        const menu = document.getElementById(`course-subject-menu-${courseIndex}`);
        const trigger = menu?.querySelector('.course-subject-menu-trigger');
        if (trigger) {
            trigger.textContent = course.course || '选择课程名称';
            trigger.setAttribute('aria-label', `选择课程名称，当前为${course.course || '未设置'}`);
        }
        menu?.querySelectorAll('.course-subject-option').forEach((option) => {
            if (option.classList.contains('course-custom-button')) return;
            option.classList.toggle('active', option.textContent === course.course);
        });
        if (menu && menu.open) menu.open = false;
        if (previous !== course.course && this.el.courseList) {
            const row = this.el.courseList.querySelector(`.course-item[data-course-index="${courseIndex}"]`);
            row?.classList.remove('is-adjusted');
        }
        this.updateCourseCardText(courseIndex);
        this.markSettingsDirty();
    },

    updateCourseCardText(index) {
        const row = this.el.courseList?.querySelector(`.course-item[data-course-index="${index}"]`);
        if (!row || row.classList.contains('selected')) return;
        this.populateCourseCard(row, index);
    },

    
    deleteCourseWithUndo(courses, index) {
        const [removed] = courses.splice(index, 1);
        if (!removed) return;
        this.bulkSelected = new Set();
        CurrentEditCourseIndex = null;
        this.renderCourseList();
        this.markSettingsDirty();
        this.showUndoToast(`已删除「${removed.course || '未命名课程'}」`, () => {
            const target = this.getEditCoursesForDay(CurrentEditDay);
            if (!target) return;
            const position = Math.min(index, target.length);
            target.splice(position, 0, removed);
            this.renderCourseList();
            this.markSettingsDirty();
        });
    },

    
    showUndoToast(message, onUndo) {
        const host = this.el.courseDaySummary?.parentElement;
        if (!host || typeof onUndo !== 'function') return;
        host.querySelector('.course-undo-toast')?.remove();
        const toast = document.createElement('span');
        toast.className = 'course-undo-toast';
        toast.textContent = `${message} `;
        const undo = document.createElement('button');
        undo.type = 'button';
        undo.className = 'course-undo-action';
        undo.textContent = '撤销';
        undo.addEventListener('click', (event) => {
            event.stopPropagation();
            toast.remove();
            onUndo();
        });
        toast.appendChild(undo);
        host.appendChild(toast);
        setTimeout(() => toast.remove(), 5000);
    },

    showToast(message, type = 'info') {
        if (!message) return;
        const host = this.getToastHost();
        const toast = document.createElement('div');
        toast.className = `app-toast app-toast-${type}`;
        toast.textContent = message;
        host.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add('show'));
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 200);
        }, 3200);
    },

    getToastHost() {
        let host = document.getElementById('app-toast-host');
        if (!host) {
            host = document.createElement('div');
            host.id = 'app-toast-host';
            document.body.appendChild(host);
        }
        return host;
    },

    createTimelineOriginalHint(course, current = null) {
        if (!course) return null;
        if (current) {
            const timeSame = (course.start || '') === (current.start || '') && (course.end || '') === (current.end || '');
            if (timeSame && (course.course || '') === (current.course || '')) return null;
        }
        const hint = document.createElement('div');
        hint.className = 'time-node-original';
        hint.textContent = course.start || '--:--';
        hint.title = `原课程：${course.start || '--:--'}-${course.end || '--:--'} ${course.course || '无'}`;
        return hint;
    },

    createTimelineOverrideTag() {
        const tag = document.createElement('span');
        tag.className = 'time-node-override-tag';
        tag.textContent = '调课';
        tag.title = '调课课程';
        return tag;
    },

    createAdjustedTag() {
        const tag = document.createElement('span');
        tag.className = 'course-adjusted-tag';
        tag.textContent = '调课';
        tag.title = `调课：仅 ${CustomDatePicker.formatDate(CurrentOverrideDate)} 生效`;
        tag.setAttribute('aria-label', tag.title);
        return tag;
    },

    createReplacedCourseLabel(course) {
        if (!course) return null;
        const label = document.createElement('span');
        label.className = 'course-replaced-label';
        label.textContent = `${course.course || '未设置课程'} ${course.start || '--:--'}–${course.end || '--:--'}`;
        label.title = `原课程：${course.course || '未设置课程'} ${course.start || '--:--'}–${course.end || '--:--'}`;
        return label;
    },

    buildRegularCourses() {
        if (!CurrentOverrideDate) return null;
        return Schedule.resolveCourses(CurrentOverrideDate, { ...EditData, courseOverrides: {} }).courses || [];
    },

    mapReplacedCourses(courses, adjustedFlags, regularCourses) {
        const map = new Map();
        if (!adjustedFlags || !adjustedFlags.some(Boolean)) return map;
        const queue = CourseOverride.unmatchedRegular(courses, regularCourses)
            .slice()
            .sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
        adjustedFlags.forEach((isAdjusted, index) => {
            if (isAdjusted && queue.length) map.set(index, queue.shift());
        });
        return map;
    },

    /** 构建课程起止时间滑条（触控 / 鼠标 / 键盘通用） */
    createCourseTimeRangeEditor(course) {
        const MIN_COURSE_TIME = 360;
        const MAX_COURSE_TIME = 1410;
        const COURSE_TIME_STEP = 5;
        const timeToMinutes = (value, fallback) => {
            const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
            return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
        };
        const minutesToTime = (minutes) => {
            const normalized = Math.max(MIN_COURSE_TIME, Math.min(MAX_COURSE_TIME, minutes));
            return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
        };
        const snapMinutes = (minutes) => Math.max(
            MIN_COURSE_TIME,
            Math.min(MAX_COURSE_TIME, MIN_COURSE_TIME + Math.round((minutes - MIN_COURSE_TIME) / COURSE_TIME_STEP) * COURSE_TIME_STEP)
        );
        const slider = TouchSlider.create({
            min: MIN_COURSE_TIME,
            max: MAX_COURSE_TIME,
            step: COURSE_TIME_STEP,
            start: snapMinutes(timeToMinutes(course.start, 480)),
            end: snapMinutes(timeToMinutes(course.end, 525)),
            formatTime: minutesToTime,
            parseTime: (value, fallback) => timeToMinutes(value, fallback),
            onChange: (nextStart, nextEnd) => {
                course.start = minutesToTime(nextStart);
                course.end = minutesToTime(nextEnd);
                if (this.temporaryModeActive && this.temporaryMode === 'single') course.overridden = true;
                this.markSettingsDirty();
            }
        });
        return slider.element;
    },

    renderCourseList() {
        this.el.courseList.innerHTML = '';
        const courses = this.getEditCoursesForDay(CurrentEditDay);
        const regularCourses = this.buildRegularCourses();
        const adjustedFlags = regularCourses ? CourseOverride.diff(courses || [], regularCourses) : null;
        const replacedMap = regularCourses ? this.mapReplacedCourses(courses || [], adjustedFlags, regularCourses) : new Map();
        this.renderCourseModeControls();
        this.el.btnAddCourse.disabled = !courses;
        if (courses) this.bulkSelected = CourseBulk.prune(this.bulkSelected, courses.length);
        this.el.courseList.classList.toggle('bulk-mode', Boolean(this.bulkMode));
        this.el.courseBulkBar.hidden = !this.bulkMode;
        this.el.btnBulkMode.disabled = !courses;
        this.el.btnBulkMode.textContent = this.bulkMode ? '退出批量' : '批量管理';
        this.syncBulkBar(courses?.length || 0);
        const weekLabel = CurrentOverrideDate || !(EditData.courseRotation?.weeks?.length || 0)
            ? ''
            : `${EditData.courseRotation.weeks.length + 1 === 2 ? (CurrentEditWeek === 1 ? 'A周' : 'B周') : `第${CurrentEditWeek}周`} · `;
        const dateLabel = CurrentOverrideDate ? `${CustomDatePicker.formatDate(CurrentOverrideDate)} · ` : '';
        const isFullTemporary = this.getSelectedCourseOverride()?.mode === 'full';
        const dayLabel = isFullTemporary
            ? `${DAY_MAP[CurrentEditDay]} 临时`
            : `${weekLabel}${DAY_MAP[CurrentEditDay]}${CurrentOverrideDate ? ' 调课' : ''}`;
        this.el.courseDaySummary.textContent = `${dateLabel}${dayLabel} · ${courses?.length || 0} 节`;
        if (courses && CurrentEditCourseIndex !== null && CurrentEditCourseIndex >= courses.length) CurrentEditCourseIndex = null;
        if (!courses?.length) {
            const emptyState = document.createElement('div');
            emptyState.className = 'course-empty-state';
            emptyState.innerHTML = '<b>本日暂无课程</b><span>点击“添加课程”开始安排今天的课表</span>';
            this.el.courseList.appendChild(emptyState);
            return;
        }

        courses.forEach((course, index) => {
            const row = document.createElement('div');
            row.className = 'course-item';
            row.tabIndex = -1;
            row.title = course.note || '';
            row.classList.toggle('selected', CurrentEditCourseIndex === index);
            row.classList.toggle('bulk-checked', this.bulkSelected.has(index));
            row.dataset.courseIndex = String(index);
            row.addEventListener('click', (event) => {
                if (event.target.closest('button, input, textarea, select, details, .custom-select, .custom-date-picker, .course-time-panel')) return;
                if (this.bulkMode) {
                    this.toggleBulkSelect(index);
                    return;
                }
                CurrentEditCourseIndex = CurrentEditCourseIndex === index ? null : index;
                this.renderCourseList();
            });

            if (this.bulkMode) {
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.className = 'course-select-box';
                checkbox.checked = this.bulkSelected.has(index);
                checkbox.setAttribute('aria-label', `选择${course.course || '未命名课程'}`);
                checkbox.addEventListener('click', (event) => event.stopPropagation());
                checkbox.addEventListener('change', () => this.toggleBulkSelect(index));
                row.appendChild(checkbox);
            }

            const timeRangeEditor = CurrentEditCourseIndex === index ? this.createCourseTimeRangeEditor(course) : null;

            const subjectPanel = document.createElement('div');
            subjectPanel.className = 'course-subject-panel';
            const [btnDelete] = this.createCourseActionButtons(course, index);

            let isAdjusted = Boolean(adjustedFlags?.[index]);
            if (isAdjusted) row.classList.add('is-adjusted');

            const timePanel = document.createElement('div');
            timePanel.className = 'course-time-panel';
            if (timeRangeEditor) timePanel.appendChild(timeRangeEditor);

            if (CurrentEditCourseIndex === index) {
                const replaced = replacedMap.get(index);
                const editForm = this.createCourseEditForm(course, index, replaced);
                if (this.getSelectedCourseOverride()?.mode === 'full') {
                    row.append(editForm, timePanel, btnDelete);
                } else {
                    const overrideToggle = this.createCourseOverrideToggle(course, index);
                    if (overrideToggle) row.append(editForm, timePanel, overrideToggle, btnDelete);
                    else row.append(editForm, timePanel, btnDelete);
                }
                if (isAdjusted) row.appendChild(this.createAdjustedTag());
                this.el.courseList.appendChild(row);
                return;
            }

            let compactTime = null;
            let compactName = null;
            if (CurrentEditCourseIndex !== index) {
                compactName = document.createElement('span');
                compactName.className = 'course-name-summary';
                compactName.textContent = `${index + 1}. ${course.course || '未设置课程'}`;
                compactName.tabIndex = 0;
                compactName.setAttribute('role', 'button');
                compactName.title = '点击编辑课程';
                compactName.addEventListener('click', (event) => {
                    event.stopPropagation();
                    CurrentEditCourseIndex = index;
                    this.renderCourseList();
                });
                compactName.addEventListener('keydown', (event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    CurrentEditCourseIndex = index;
                    this.renderCourseList();
                });
                compactTime = document.createElement('span');
                compactTime.className = 'course-time-summary';
                compactTime.textContent = `${course.start || '--:--'}–${course.end || '--:--'}`;
                compactTime.tabIndex = 0;
                compactTime.setAttribute('role', 'button');
                compactTime.title = '点击编辑课程';
                compactTime.addEventListener('click', (event) => {
                    event.stopPropagation();
                    CurrentEditCourseIndex = index;
                    this.renderCourseList();
                });
                compactTime.addEventListener('keydown', (event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    CurrentEditCourseIndex = index;
                    this.renderCourseList();
                });
                if (isAdjusted) {
                    const header = document.createElement('div');
                    header.className = 'course-subject-header';
                    const replacedLabel = this.createReplacedCourseLabel(replacedMap.get(index));
                    if (replacedLabel) header.appendChild(replacedLabel);
                    header.append(compactName, this.createAdjustedTag());
                    subjectPanel.append(header);
                } else {
                    subjectPanel.append(compactName);
                }
                subjectPanel.append(compactTime);
            }

            row.appendChild(subjectPanel);
            row.append(btnDelete);
            this.el.courseList.appendChild(row);
        });
    },

    populateCourseCard(card, index) {
        const courses = this.getEditCoursesForDay(CurrentEditDay);
        const course = courses?.[index] || { start: '--:--', end: '--:--', course: '未设置课程' };
        card.querySelector('.course-name-summary').textContent = `${index + 1}. ${course.course || '未设置课程'}`;
        card.querySelector('.course-time-summary').textContent = `${course.start || '--:--'}–${course.end || '--:--'}`;
    },

    renderSubjectList() {
        if (!Array.isArray(EditData.subjects)) {
            EditData.subjects = ['语文', '数学', '英语'];
        }
        this.el.subjectList.innerHTML = '';
        EditData.subjects.forEach((subject, subjectIndex) => {
            const item = document.createElement('span');
            item.className = 'subject-manager-item';
            const name = document.createElement('button');
            name.type = 'button';
            name.className = 'subject-manager-name';
            name.textContent = subject;
            name.addEventListener('click', () => {
                const courses = this.getEditCoursesForDay(CurrentEditDay);
                if (CurrentEditCourseIndex !== null && courses?.[CurrentEditCourseIndex]) {
                    courses[CurrentEditCourseIndex].course = subject;
                    this.updateCourseCardText(CurrentEditCourseIndex);
                    this.markSettingsDirty();
                }
            });
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'subject-manager-remove';
            remove.textContent = '×';
            remove.title = '删除课程名称';
            remove.addEventListener('click', () => {
                EditData.subjects.splice(subjectIndex, 1);
                this.renderSubjectList();
                this.markSettingsDirty();
            });
            item.append(name, remove);
            this.el.subjectList.appendChild(item);
        });
    },

    addSubject() {
        const subject = this.el.inputNewSubject.value.trim();
        if (!subject) return;
        if (!Array.isArray(EditData.subjects)) EditData.subjects = [];
        if (!EditData.subjects.includes(subject)) EditData.subjects.push(subject);
        this.el.inputNewSubject.value = '';
        this.renderSubjectList();
        this.markSettingsDirty();
    },

    addCourseRow() {
        const courses = this.getEditCoursesForDay(CurrentEditDay);
        if (!courses) return;
        courses.push({ start: '08:00', end: '08:45', course: '' });
        CurrentEditCourseIndex = courses.length - 1;
        setTimeout(() => { this.el.courseList.scrollTop = this.el.courseList.scrollHeight; }, 10);
        this.renderCourseList();
        this.markSettingsDirty();
    },

    timelineSignature: null,
    timelineFit: { mode: '', density: 0 },
    renderTimeline(courses, override = null, regularCourses = []) {
        const now = new Date();
        const adjustedFlags = override ? CourseOverride.diff(courses, regularCourses) : null;
        const replacedCourses = override && adjustedFlags?.some(Boolean)
            ? CourseOverride.unmatchedRegular(courses, regularCourses)
            : [];
        const replacedByIndex = new Map();
        if (replacedCourses.length) {
            const queue = replacedCourses.slice().sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
            adjustedFlags.forEach((isAdjusted, index) => {
                if (isAdjusted && queue.length) replacedByIndex.set(index, queue.shift());
            });
        }
        const courseSignature = JSON.stringify({ courses: courses || [], override: Boolean(override), adjusted: adjustedFlags, replaced: replacedCourses });
        const courseChanged = this.timelineSignature !== courseSignature;
        if (courseChanged) {
            this.timelineSignature = courseSignature;
            this.el.timeline.innerHTML = '';
        }        this.el.timeline.classList.remove('has-current-course');
        this.el.viewMain?.classList.remove('timeline-compact', 'timeline-condensed');
        this.timelineFit = { mode: '', density: 0 };

        if (!courses.length) {
            if (this.el.timeline.children.length === 1 && this.el.timeline.firstElementChild.classList.contains('empty')) return;
            const emptyNode = document.createElement('div');
            emptyNode.className = 'time-node empty';
            emptyNode.innerHTML = '<div class="time">--:--</div><div class="name">无</div>';
            this.el.timeline.appendChild(emptyNode);
            this.scheduleFitWindow();
            return;
        }

        courses.forEach((item, index) => {
            if (!item.start || !item.end) return;
            const [sH, sM] = item.start.split(':').map(Number);
            const [eH, eM] = item.end.split(':').map(Number);
            const startTime = new Date(now);
            startTime.setHours(sH, sM, 0, 0);
            const displayEndTime = new Date(now);
            displayEndTime.setHours(eH, eM, 0, 0);
            const actualEndTime = new Date(displayEndTime.getTime());

            if (actualEndTime < startTime) {
                actualEndTime.setDate(actualEndTime.getDate() + 1);
                displayEndTime.setDate(displayEndTime.getDate() + 1);
            }

            let statusClass = 'upcoming';
            let displayName = item.course || '无';
            const endingAnimationStart = new Date(actualEndTime.getTime() - 60 * 1000);
            if (now >= actualEndTime) statusClass = 'done';
            else if (now >= endingAnimationStart && now < actualEndTime) statusClass = 'ending';
            else if (now >= startTime && now < actualEndTime) statusClass = 'now';

            if (statusClass === 'now' || statusClass === 'ending') {
                this.el.timeline.classList.add('has-current-course');
            }

            const existingNode = !courseChanged ? this.el.timeline.children[index] : null;
            const el = existingNode || document.createElement('div');
            const displayTime = statusClass === 'now' || statusClass === 'ending'
                ? `${item.start}-${String(actualEndTime.getHours()).padStart(2, '0')}:${String(actualEndTime.getMinutes()).padStart(2, '0')}`
                : item.start;
            const previousStatus = el.dataset.status || '';
            const isAdjustedCourse = Boolean(adjustedFlags?.[index]);
            el.className = `time-node ${statusClass}${isAdjustedCourse ? ' override-course' : ''}`;
            el.dataset.status = statusClass;
            el.setAttribute('aria-current', statusClass === 'now' || statusClass === 'ending' ? 'true' : 'false');
            if (statusClass === 'now' || statusClass === 'ending') {
                const totalMs = actualEndTime - startTime;
                const elapsedMs = now - startTime;
                const progress = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
                el.style.setProperty('--course-progress', `${(progress * 100).toFixed(2)}%`);
            } else {
                el.style.removeProperty('--course-progress');
            }
            if (!existingNode) {
                el.style.animationDelay = `${Math.min(index * 45, 360)}ms`;
                const time = document.createElement('div');
                time.className = 'time';
                time.textContent = displayTime;
                const name = document.createElement('div');
                name.className = 'name';
                const nameText = document.createElement('span');
                nameText.className = 'name-text';
                nameText.textContent = displayName;
                name.appendChild(nameText);
                name.title = item.note ? `${displayName}\n${item.note}` : displayName;
                if (isAdjustedCourse) name.appendChild(this.createTimelineOverrideTag());
                const replaced = isAdjustedCourse ? replacedByIndex.get(index) : null;
                const hintEl = replaced ? this.createTimelineOriginalHint(replaced, item) : null;
                if (hintEl) name.insertBefore(hintEl, name.firstChild);
                el.append(time, name);
                this.el.timeline.appendChild(el);
            } else {
                el.querySelector('.time').textContent = displayTime;
                const nameEl = el.querySelector('.name');
                const nameTextEl = nameEl.querySelector('.name-text');
                if (nameTextEl) nameTextEl.textContent = displayName;
                else nameEl.textContent = displayName;
                nameEl.title = item.note ? `${displayName}\n${item.note}` : displayName;
                let tag = nameEl.querySelector('.time-node-override-tag');
                if (isAdjustedCourse && !tag) {
                    tag = this.createTimelineOverrideTag();
                    nameEl.appendChild(tag);
                }
                if (!isAdjustedCourse && tag) tag.remove();
                const previousHint = nameEl.querySelector('.time-node-original');
                const nextHint = isAdjustedCourse ? replacedByIndex.get(index) : null;
                const hintEl = nextHint ? this.createTimelineOriginalHint(nextHint, item) : null;
                if (!hintEl && previousHint) previousHint.remove();
                if (hintEl) {
                    if (previousHint) previousHint.replaceWith(hintEl);
                    else nameEl.insertBefore(hintEl, nameEl.firstChild);
                }
                if (previousStatus !== statusClass && ['now', 'ending', 'done'].includes(statusClass)) {
                    el.classList.remove('course-state-entered');
                    void el.offsetWidth;
                    el.classList.add('course-state-entered');
                }
            }
        });
        this.scheduleFitWindow();
    },

    weatherSignature: null,
    ignoredWarningKeywords: ['森林火警', '森林火灾', 'forest fire'],
    shouldIgnoreWarning(text) {
        const value = String(text || '').toLowerCase();
        return this.ignoredWarningKeywords.some(keyword => value.includes(keyword.toLowerCase()));
    },
    getWarningColor(warning) {
        const colorCode = String(warning?.color || '').trim().toLowerCase();
        const severity = String(warning?.severity || '').trim().toLowerCase();
        const level = `${colorCode} ${severity}`;

        if (/^#[a-f0-9]{6}$/i.test(colorCode)) return colorCode;
        if (level.includes('extreme') || level.includes('red') || level.includes('red level') || level.includes('红')) return '#B91C1C';
        if (level.includes('severe') || level.includes('orange') || level.includes('orange level') || level.includes('橙')) return '#C2410C';
        if (level.includes('moderate') || level.includes('yellow') || level.includes('yellow level') || level.includes('黄')) return '#A16207';
        if (level.includes('minor') || level.includes('blue') || level.includes('blue level') || level.includes('蓝')) return '#1D4ED8';
        return '#B91C1C';
    },
    escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },
    renderWeather(weather, warning) {
        const w = weather || { temp: "--°", desc: "无数据", wind: '' };
        const hasWarning = Boolean(warning?.hasWarning);
        let warnHtml = '';
        if (hasWarning) {
            const color = this.getWarningColor(warning);
            const headline = this.escapeHtml(warning.headline);
            const event = this.escapeHtml(warning.event);
            warnHtml = `<div class="weather-warning" style="--warning-color: ${color}" role="status">${ICONS.warn}<span>${event}</span></div>`;
        }
        const weatherSignature = JSON.stringify({ weather: w, warning });
        const changed = this.weatherSignature !== weatherSignature;
        this.weatherSignature = weatherSignature;
        this.el.weather.classList.toggle('no-warning', !hasWarning);
        const widgetContent = this.el.weather.closest('.widget-content');
        if (widgetContent) widgetContent.classList.toggle('no-warning', !hasWarning);        this.el.weather.innerHTML = `
            <div class="weather-main">
                <div class="weather-icon">${ICONS.weather}</div>
                <div class="weather-temp">${w.temp}</div>
                <div class="weather-details">
                    <div class="weather-desc">${this.escapeHtml(w.desc)}</div>
                    <div class="weather-wind">${this.escapeHtml(w.wind || '')}</div>
                </div>
            </div>
            ${warnHtml}
        `;
        this.renderCustomBottomInfo();
        this.applyWeatherExtraWidth(0);
        this.scheduleFitWindow();
        return changed;
    }
};

const App = {
    trayInitialized: false,
    shuttingDown: false,
    shutdownPromise: null,
    courseRefreshTimer: null,
    weatherRefreshTimer: null,
    weatherRefreshInFlight: null,
    nextWeatherRefreshAt: null,
    childEventsBound: false,
    configSignature: null,
    reloadingConfig: false,
    async ensureElevated() {
        if (window.NL_OS !== 'Windows') return true;
        return true;
    },
    async getConfigSignature() {
        return await Store.getConfigSignature();
    },
    async reloadConfigIfChanged(force = false) {
        if (this.reloadingConfig) return;
        const signature = await this.getConfigSignature();
        if (!force && (!signature || signature === this.configSignature)) return;
        this.reloadingConfig = true;
        try {
            await Store.init();
            this.configSignature = signature;
            mainWindowHeightPercent = normalizeMainHeightPercent(AppData.mainHeightPercent);
            APP_CONFIG.windowSize.width = UI.computeMainWindowWidth();
            APP_CONFIG.windowSize.height = computeMainWindowHeight();
            UI.applyFontStyles();
            UI.applyActiveDisplayProfile(true);
            UI.applyWindowOpacity(AppData.windowOpacity);
            await UI.applyAlwaysOnTop(AppData.alwaysOnTop);
            UI.renderDragLockState();
            await UI.setWindowDragRegion(WINDOW_MODE === 'main' ? 'main' : 'settings');
            const settingsOpen = UI.el.viewMain?.classList.contains('settings-open');
            if (settingsOpen) UI.syncScaledViewBounds();
            else await UI.positionWindow(APP_CONFIG.windowSize, APP_CONFIG.topOffset);
            TrayHost.scheduleUpdate();
            this.refreshCourses();
            this.scheduleNextWeatherRefresh();
            this.scheduleLaunchTime();
            await this.refreshWeather();
        } catch (error) {
            void Logger.warn('重新加载配置失败', { module: 'config', action: 'reload' }, error);
        } finally {
            this.reloadingConfig = false;
        }
    },
    launchTimer: null,
    launchTimeReached() {
        if (AppData.launchEnabled !== true) return true;
        const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(AppData.launchTime || ''));
        if (!match) return true;
        const now = new Date();
        return now.getHours() > Number(match[1]) ||
            (now.getHours() === Number(match[1]) && now.getMinutes() >= Number(match[2]));
    },
    scheduleLaunchTime() {
        clearTimeout(this.launchTimer);
        if (AppData.launchEnabled !== true) {
            UI.windowVisible = true;
            return;
        }
        const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(AppData.launchTime || ''));
        if (!match) return;
        const now = new Date();
        const target = new Date(now);
        target.setHours(Number(match[1]), Number(match[2]), 0, 0);
        if (target <= now) {
            target.setDate(target.getDate() + 1);
            UI.windowVisible = true;
        } else {
            UI.windowVisible = false;
            try { void Neutralino.window.hide(); } catch (error) { }
        }
        this.launchTimer = setTimeout(() => {
            UI.windowVisible = true;
            void UI.showMainWindow();
            this.scheduleLaunchTime();
        }, Math.max(1, target.getTime() - now.getTime()));
    },
    async bindChildWindowEvents() {
        if (this.childEventsBound) return;
        this.childEventsBound = true;
        await Neutralino.events.on('cb:config-updated', async () => {
            await this.reloadConfigIfChanged(true);
        });
        await Neutralino.events.on('cb:open-settings', async (event) => {
            const tab = event?.detail?.tab || 'weather';
            await WindowManager.openSettings({ tab });
        });
        window.addEventListener('focus', () => {
            void this.reloadConfigIfChanged();
        });
    },
    async init() {
        try {
            await Logger.init();
            await Logger.startupInfo('启动阶段：权限与实例检查', { module: 'lifecycle', action: 'startup-access-check' });
            if (!(await App.ensureElevated())) return;
            await Logger.startupInfo('启动阶段：配置加载', { module: 'lifecycle', action: 'startup-config-load' });
            await Store.init();
            await Logger.startupInfo('启动阶段：配置加载完成', {
                module: 'lifecycle',
                action: 'startup-config-loaded',
                context: {
                    logLevel: AppData.logLevel || 'WARN',
                    onboardingCompleted: AppData.onboardingCompleted === true,
                    courseCount: Object.values(AppData.courses || {}).reduce((total, courses) => total + (Array.isArray(courses) ? courses.length : 0), 0)
                }
            });
            Logger.setMinLevel(['DEBUG', 'INFO', 'WARN', 'ERROR'].includes(AppData.logLevel) ? AppData.logLevel : 'WARN');
            if (typeof AppData.experimentalCourseAdjust !== 'boolean') AppData.experimentalCourseAdjust = false;
            if (typeof AppData.experimentalAutoClassMode !== 'boolean') AppData.experimentalAutoClassMode = false;
            AppData.experimentalClassProgressHeight = normalizeClassProgressHeight(AppData.experimentalClassProgressHeight);
            document.documentElement.style.setProperty('--class-progress-height', `${AppData.experimentalClassProgressHeight}px`);
            this.configSignature = await this.getConfigSignature();
            await this.bindChildWindowEvents();
            await Logger.startupInfo('启动阶段：窗口与托盘初始化', { module: 'lifecycle', action: 'startup-ui-init' });
            mainWindowHeightPercent = normalizeMainHeightPercent(AppData.mainHeightPercent);
            APP_CONFIG.windowSize.width = UI.computeMainWindowWidth();
            APP_CONFIG.windowSize.height = computeMainWindowHeight();
            await UI.positionWindow(APP_CONFIG.windowSize, APP_CONFIG.topOffset);
            UI.applyWindowOpacity(AppData.windowOpacity);
            await UI.applyAlwaysOnTop(AppData.alwaysOnTop);
            UI.activeDisplayProfileKey = null;
            UI.applyFontStyles();
            UI.applyActiveDisplayProfile(true);
            await UI.initTray();
            this.trayInitialized = UI.trayBound;
            await Logger.startupInfo('启动阶段：窗口与托盘初始化完成', {
                module: 'lifecycle',
                action: 'startup-ui-ready',
                context: { trayInitialized: this.trayInitialized, windowWidth: APP_CONFIG.windowSize.width, windowHeight: APP_CONFIG.windowSize.height }
            });
            this.refreshCourses();
            UI.renderCustomBottomInfo();
            this.startRefreshTimers();
            this.scheduleLaunchTime();
            await this.revealMainWindow();
            await Logger.startupInfo('启动阶段：主窗口显示完成', { module: 'lifecycle', action: 'startup-window-visible', context: { windowVisible: UI.windowVisible === true } });
            void this.refreshWeather();
            void Updater.renderRecentReleases();
            Updater.scheduleStartupCheck();
            if (AppData.onboardingCompleted !== true) {
                await Onboarding.openWindow();
            }
            await Logger.startupInfo('启动完成', { module: 'lifecycle', action: 'startup-complete', context: { ready: true } });
        } catch (error) {
            try {
                await Logger.startupError('应用初始化失败', { module: 'lifecycle', action: 'startup-failed' }, error);
            } catch (logError) { }
            throw error;
        } finally {
            UI.revealBootView();
        }
    },

    async revealMainWindow() {
        UI.revealBootView();
        if (!this.launchTimeReached()) {
            UI.windowVisible = false;
            try { await Neutralino.window.hide(); } catch (error) { }
            return;
        }
        UI.windowVisible = true;
        try {
            await UI.positionWindow(APP_CONFIG.windowSize, APP_CONFIG.topOffset);
            await Neutralino.window.show();
            await UI.applyAlwaysOnTop(AppData.alwaysOnTop);
            await Neutralino.window.focus();
        } catch (error) {
            void Logger.error('显示主窗口失败', { module: 'window', action: 'reveal-main' }, error);
        }
    },
    refreshCourses() {
        try {
            UI.applyActiveDisplayProfile();
            const schedule = Schedule.resolveCourses(new Date(), AppData);
            const courses = schedule.courses;
            const regularCourses = schedule.override
                ? Schedule.resolveCourses(schedule.dateKey, { ...AppData, courseOverrides: {} }).courses
                : [];
            UI.renderTimeline(courses, schedule.override, regularCourses);
            UI.renderCustomBottomInfo();
        } catch (error) {
            void Logger.error('课程刷新失败', { module: 'course', action: 'refresh' }, error);
        }
    },
    startRefreshTimers() {
        clearInterval(this.courseRefreshTimer);
        clearInterval(this.weatherRefreshTimer);
        this.courseRefreshTimer = setInterval(() => this.refreshCourses(), 5000);
        this.scheduleNextWeatherRefresh();
        SystemMonitor.start();
    },
    scheduleNextWeatherRefresh() {
        clearInterval(this.weatherRefreshTimer);
        const configuredMinutes = Number(AppData.weatherRefreshMinutes);
        const weatherRefreshMinutes = Number.isFinite(configuredMinutes) && configuredMinutes >= 1
            ? configuredMinutes
            : 10;
        this.nextWeatherRefreshAt = Date.now() + weatherRefreshMinutes * 60 * 1000;
        this.weatherRefreshTimer = setInterval(() => this.refreshWeather(), weatherRefreshMinutes * 60 * 1000);
    },
    async shutdown(source = 'unknown') {
        if (this.shutdownPromise) {
            void Logger.info('忽略重复退出请求', { module: 'lifecycle', action: 'shutdown-duplicate', context: { source } });
            return this.shutdownPromise;
        }
        this.shuttingDown = true;
        this.shutdownPromise = (async () => {
            void Logger.info('开始退出应用', { module: 'lifecycle', action: 'shutdown-start', context: { source } });
            try { Dialog.close(null); } catch (error) { }
            UI.stopClock();
            SystemMonitor.stop();
            clearInterval(this.courseRefreshTimer);
            clearInterval(this.weatherRefreshTimer);
            clearTimeout(UI.fitWidthTimer);
            clearTimeout(UI.weatherRemeasureTimer);
            clearTimeout(this.launchTimer);
            UI.windowTransitionToken += 1;
            await TrayHost.stop();
            await Logger.info('应用退出', { module: 'lifecycle', action: 'shutdown', context: { source } });
            await Neutralino.app.exit();
        })();
        try {
            await this.shutdownPromise;
        } catch (error) {
            this.shuttingDown = false;
            this.shutdownPromise = null;
            await Logger.error('应用退出失败', { module: 'lifecycle', action: 'shutdown', context: { source } }, error);
            throw error;
        }
    },
    async refreshWeather() {
        if (this.weatherRefreshInFlight) return this.weatherRefreshInFlight;
        this.weatherRefreshInFlight = Logger.measure('天气刷新', async () => {
            const weatherData = await API.fetchWeather();
            const changed = UI.renderWeather(weatherData.weather, weatherData.warning);
            this.scheduleNextWeatherRefresh();
            if (changed) {
                UI.el.refreshHint.classList.add('active');
                setTimeout(() => UI.el.refreshHint.classList.remove('active'), 650);
            }
            return changed;
        }, { module: 'weather', context: { configuredMinutes: AppData.weatherRefreshMinutes || 10 } });
        try {
            return await this.weatherRefreshInFlight;
        } finally {
            this.weatherRefreshInFlight = null;
        }
    },
    async refreshAll() {
        const courseBefore = UI.timelineSignature;
        this.refreshCourses();
        const courseChanged = courseBefore !== UI.timelineSignature;
        const weatherChanged = await this.refreshWeather();
        return courseChanged || weatherChanged;
    }
};

window.onload = async () => {
    clearInterval(bootLogRetry);
    void writeBootLog('浏览器窗口加载完成', null, {
        href: window.location.href,
        dataPathReady: typeof window.NL_DATAPATH === 'string' && window.NL_DATAPATH.length > 0,
        windowMode: new URLSearchParams(window.location.search).get('window') || 'main'
    });
    AutoFillGuard.init();
    if (WINDOW_MODE === 'main') {
        try {
            await Logger.init();
            await UI.init();
            await App.init();
        } catch (error) {
            try {
                await Logger.startupError('主窗口启动失败', { module: 'lifecycle', action: 'startup-failed' }, error);
            } catch (logError) { }
            UI.revealBootView();
        } finally {
            UI.revealBootView();
        }
        return;
    }
    try {
        await Logger.init();
        await UI.init();
        await Store.init();
        UI.applyFontStyles();
        UI.applyTheme(UI.getEffectiveDisplayConfig().theme);
        if (WINDOW_MODE === 'onboarding') {
            await Onboarding.startStandalone({ returnTab: WINDOW_PARAMS.get('tab') });
            UI.revealBootView();
        }
    } finally {
        UI.revealBootView();
    }
};