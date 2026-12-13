const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;

const WeatherWarning = {
    ignoredKeywords: ['森林火警', '森林火灾', 'forest fire'],

    shouldIgnore(text) {
        const value = String(text || '').toLowerCase();
        return this.ignoredKeywords.some((keyword) => value.includes(keyword.toLowerCase()));
    },

    find(items, getText) {
        if (!Array.isArray(items)) return null;
        return items.find((item) => !this.shouldIgnore(getText(item))) || null;
    },

    normalize(item, source) {
        if (!item) return null;
        if (source === 'qweather') {
            return {
                hasWarning: true,
                event: item.eventType?.name || item.headline || '预警',
                headline: item.headline || '',
                severity: item.severity || 'unknown',
                color: item.color?.code || 'unknown'
            };
        }
        return {
            hasWarning: true,
            event: item.event || item.headline || '预警',
            headline: item.headline || item.desc || '',
            severity: item.severity || 'unknown',
            color: 'unknown'
        };
    }
};

const WeatherService = {
    cache: null,

    base64url(source) {
        let encoded = btoa(String.fromCharCode.apply(null, new Uint8Array(source)));
        return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },

    async importPrivateKey(pem) {
        const cleanPem = pem.replace(/-----BEGIN PRIVATE KEY-----/g, '').replace(/-----END PRIVATE KEY-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
        const binaryDerString = atob(cleanPem);
        const binaryDer = new Uint8Array(binaryDerString.length);
        for (let i = 0; i < binaryDerString.length; i++) binaryDer[i] = binaryDerString.charCodeAt(i);
        return await window.crypto.subtle.importKey('pkcs8', binaryDer.buffer, { name: 'Ed25519' }, false, ['sign']);
    },

    async generateJWT(jwtConfig, privateKey = SecretVault.recall('jwt:privateKey')) {
        const header = { alg: 'EdDSA', kid: jwtConfig.kid };
        const iat = Math.floor(Date.now() / 1000) - 30;
        const exp = iat + 900;
        const payload = { sub: jwtConfig.sub, iss: jwtConfig.iss, iat, exp };
        const encodedHeader = this.base64url(new TextEncoder().encode(JSON.stringify(header)));
        const encodedPayload = this.base64url(new TextEncoder().encode(JSON.stringify(payload)));
        const dataToSign = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
        if (!privateKey) throw new Error('私钥不可用');
        const cryptoKey = await this.importPrivateKey(privateKey);
        const signature = await window.crypto.subtle.sign({ name: 'Ed25519' }, cryptoKey, dataToSign);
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
            const latest = !data.metadata?.zeroResult
                ? WeatherWarning.find(data.alerts, (item) => item?.eventType?.name || item?.headline)
                : null;
            warning = WeatherWarning.normalize(latest, 'qweather');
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
        const latest = WeatherWarning.find(data.alerts?.alert, (item) => item?.event || item?.headline);
        return {
            weather: { temp: Number.isFinite(Number(current.temp_c)) ? `${Math.round(current.temp_c)}°` : '--°', desc: current.condition?.text || '未知', wind },
            warning: WeatherWarning.normalize(latest, 'weatherapi')
        };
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

    getCacheKey(config) {
        return `${config.provider || 'qweather'}:${config.location || ''}:${config.apiHost || ''}`;
    },

    async fetchWeather(config = Store.getWeatherConfig()) {
        if (!config.location) return this.notConfigured();
        const cacheKey = this.getCacheKey(config);
        try {
            const provider = config.provider || 'qweather';
            let data;
            if (provider === 'openMeteo') data = await this.fetchOpenMeteo(config);
            else if (provider === 'weatherApi') data = await this.fetchWeatherApi(config);
            else if (provider === 'openWeatherMap') data = await this.fetchOpenWeatherMap(config);
            else data = await this.fetchQWeather(config);
            this.cache = { key: cacheKey, at: Date.now(), data };
            return data;
        } catch (error) {
            void Logger.warn('天气服务请求失败', { module: 'weather', action: 'fetch', context: { provider: config.provider || 'qweather', cacheAvailable: Boolean(this.cache) } }, error);
            if (this.cache?.key === cacheKey && Date.now() - this.cache.at < WEATHER_CACHE_TTL_MS) {
                return this.cache.data;
            }
            if (this.cache?.key === cacheKey) this.cache = null;
            return { weather: { temp: 'ERR', desc: '天气获取失败', wind: '' }, warning: null };
        }
    }
};

const API = WeatherService;
