const TimeRange = (() => {
    function pickThumb({ pointerMinutes, startMinutes, endMinutes }) {
        const pointer = Number(pointerMinutes);
        const start = Number(startMinutes);
        const end = Number(endMinutes);
        if (!Number.isFinite(pointer) || !Number.isFinite(start) || !Number.isFinite(end)) return 'start';
        if (start === end) return pointer > start ? 'end' : 'start';
        const toStart = Math.abs(pointer - start);
        const toEnd = Math.abs(pointer - end);
        return toStart <= toEnd ? 'start' : 'end';
    }

    function clampRange({ startMinutes, endMinutes, step = 5, min = 360, max = 1410 }) {
        let start = Number.isFinite(Number(startMinutes)) ? Number(startMinutes) : min;
        let end = Number.isFinite(Number(endMinutes)) ? Number(endMinutes) : start + step;
        start = Math.max(min, Math.min(start, max - step));
        end = Math.max(start + step, Math.min(end, max));
        return { startMinutes: start, endMinutes: end };
    }

    function formatDuration(startMinutes, endMinutes) {
        const diff = Math.max(0, Number(endMinutes) - Number(startMinutes));
        if (!Number.isFinite(diff)) return '--';
        return `${diff} 分钟`;
    }

    return { pickThumb, clampRange, formatDuration };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TimeRange;
if (typeof globalThis !== 'undefined') globalThis.TimeRange = TimeRange;
