const TouchSlider = (() => {
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

    function normalizeTimeText(text) {
        const raw = String(text == null ? '' : text).trim();
        const digits = raw.replace(/\D/g, '').slice(0, 4);
        if (digits.length === 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
        if (digits.length === 3) return `0${digits.slice(0, 1)}:${digits.slice(1)}`;
        return raw;
    }

    function create(options = {}) {
        const min = Number.isFinite(options.min) ? options.min : 360;
        const max = Number.isFinite(options.max) ? options.max : 1410;
        const step = Math.max(1, Number.isFinite(options.step) ? options.step : 5);
        const formatTime = typeof options.formatTime === 'function'
            ? options.formatTime
            : (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
        const parseTime = typeof options.parseTime === 'function' ? options.parseTime : null;
        const emit = typeof options.onChange === 'function' ? options.onChange : () => { };
        const snap = (value) => clamp(min + Math.round((value - min) / step) * step, min, max);

        let start = snap(Number(options.start) || min);
        let end = snap(Number(options.end) || min + step);
        if (end - start < step) end = Math.min(max, start + step);

        const root = document.createElement('div');
        root.className = 'course-time-range';

        const labels = document.createElement('div');
        labels.className = 'course-time-range-labels';
        const startCell = document.createElement('div');
        startCell.className = 'course-range-value start';
        const endCell = document.createElement('div');
        endCell.className = 'course-range-value end';
        const durationCell = document.createElement('div');
        durationCell.className = 'course-range-duration';
        labels.append(startCell, durationCell, endCell);

        const track = document.createElement('div');
        track.className = 'course-time-range-track';
        track.tabIndex = 0;
        track.setAttribute('role', 'group');
        track.setAttribute('aria-label', '课程开始和结束时间');

        const rail = document.createElement('div');
        rail.className = 'course-time-range-rail';
        const fill = document.createElement('div');
        fill.className = 'course-time-range-fill';

        const makeThumb = (kind, label) => {
            const thumb = document.createElement('div');
            thumb.className = `course-time-range-thumb ${kind}`;
            thumb.tabIndex = 0;
            thumb.setAttribute('role', 'slider');
            thumb.setAttribute('aria-label', label);
            thumb.style.touchAction = 'none';
            return thumb;
        };
        const startThumb = makeThumb('start', '课程开始时间');
        const endThumb = makeThumb('end', '课程结束时间');
        track.append(rail, fill, startThumb, endThumb);

        const makeTimeField = (cell, caption, which) => {
            const label = document.createElement('span');
            label.textContent = caption;
            const input = document.createElement('input');
            input.type = 'text';
            input.inputMode = 'numeric';
            input.maxLength = 5;
            input.autocomplete = 'off';
            input.spellcheck = false;
            input.className = 'course-range-input';
            input.setAttribute('aria-label', caption);
            input.style.touchAction = 'manipulation';
            if (typeof AutoFillGuard !== 'undefined' && AutoFillGuard.apply) AutoFillGuard.apply(input);
            input.addEventListener('input', () => {
                input.value = input.value.replace(/[^\d:]/g, '').slice(0, 5);
            });
            input.addEventListener('focus', () => {
                setActive(which);
                input.select();
            });
            input.addEventListener('change', () => commitField(which));
            input.addEventListener('blur', () => commitField(which));
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    commitField(which);
                    input.blur();
                } else if (event.key === 'Escape') {
                    event.preventDefault();
                    syncInputs();
                    input.blur();
                } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    const current = parseTime ? parseTime(normalizeTimeText(input.value), which === 'start' ? start : end) : (which === 'start' ? start : end);
                    stepThumb(which, event.key === 'ArrowUp' ? step : -step, current);
                    syncInputs();
                }
            });
            cell.append(label, input);
            cell.addEventListener('click', (event) => {
                if (event.target === input) return;
                setActive(which);
                input.focus({ preventScroll: true });
            });
            return input;
        };

        const startInput = makeTimeField(startCell, '开始时间', 'start');
        const endInput = makeTimeField(endCell, '结束时间', 'end');

        let active = 'start';
        let dragPointerId = null;

        const setActive = (which) => {
            active = which;
            startCell.classList.toggle('active', which === 'start');
            endCell.classList.toggle('active', which === 'end');
        };

        const clampStart = (value) => clamp(value, min, end - step);
        const clampEnd = (value) => clamp(value, start + step, max);

        const syncInputs = () => {
            if (document.activeElement !== startInput) startInput.value = formatTime(start);
            if (document.activeElement !== endInput) endInput.value = formatTime(end);
        };

        const render = () => {
            start = clampStart(start);
            end = clampEnd(end);
            const span = Math.max(1, max - min);
            track.style.setProperty('--range-start', `${(start - min) / span * 100}%`);
            track.style.setProperty('--range-end', `${(end - min) / span * 100}%`);
            startCell.classList.toggle('active', active === 'start');
            endCell.classList.toggle('active', active === 'end');
            syncInputs();
            durationCell.innerHTML = `<span>共计</span><b>${Math.max(0, end - start)} 分钟</b>`;
            startThumb.setAttribute('aria-valuemin', String(min));
            startThumb.setAttribute('aria-valuemax', String(end - step));
            startThumb.setAttribute('aria-valuenow', String(start));
            startThumb.setAttribute('aria-valuetext', formatTime(start));
            endThumb.setAttribute('aria-valuemin', String(start + step));
            endThumb.setAttribute('aria-valuemax', String(max));
            endThumb.setAttribute('aria-valuenow', String(end));
            endThumb.setAttribute('aria-valuetext', formatTime(end));
            emit(start, end);
        };

        const stepThumb = (which, delta, base) => {
            const current = Number.isFinite(base) ? base : (which === 'start' ? start : end);
            if (which === 'start') start = clampStart(snap(current + delta));
            else end = clampEnd(snap(current + delta));
            setActive(which);
            render();
        };

        const commitField = (which) => {
            const input = which === 'start' ? startInput : endInput;
            const fallback = which === 'start' ? start : end;
            const parsed = parseTime ? parseTime(normalizeTimeText(input.value), null) : null;
            const minutes = snap(parsed === null ? fallback : parsed);
            if (which === 'start') start = clampStart(minutes);
            else end = clampEnd(minutes);
            render();
        };

        const minutesAt = (clientX) => {
            const rect = track.getBoundingClientRect();
            const ratio = rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) : 0;
            return snap(min + ratio * (max - min));
        };

        const moveActiveTo = (clientX) => {
            const minutes = minutesAt(clientX);
            if (active === 'start') start = clampStart(minutes);
            else end = clampEnd(minutes);
            render();
        };

        const beginPointer = (event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return false;
            dragPointerId = event.pointerId;
            return true;
        };
        const endPointer = (event, target) => {
            if (dragPointerId !== event.pointerId) return;
            if (target && target.hasPointerCapture && target.hasPointerCapture(event.pointerId)) {
                target.releasePointerCapture(event.pointerId);
            }
            dragPointerId = null;
        };

        track.addEventListener('pointerdown', (event) => {
            if (event.target === startThumb || event.target === endThumb) return;
            event.stopPropagation();
            event.preventDefault();
            const minutes = minutesAt(event.clientX);
            setActive(Math.abs(minutes - start) <= Math.abs(minutes - end) ? 'start' : 'end');
            moveActiveTo(event.clientX);
            if (beginPointer(event)) {
                try { track.setPointerCapture(event.pointerId); } catch (error) { }
            }
            track.focus({ preventScroll: true });
        });
        track.addEventListener('pointermove', (event) => {
            if (dragPointerId !== event.pointerId) return;
            event.preventDefault();
            moveActiveTo(event.clientX);
        });
        track.addEventListener('pointerup', (event) => endPointer(event, track));
        track.addEventListener('pointercancel', (event) => endPointer(event, track));
        track.addEventListener('keydown', (event) => {
            const deltas = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -step * 5, PageUp: step * 5 };
            if (event.key === 'Home' || event.key === 'End') {
                event.preventDefault();
                if (active === 'start') start = event.key === 'Home' ? min : end - step;
                else end = event.key === 'End' ? max : start + step;
                render();
                return;
            }
            if (!(event.key in deltas)) return;
            event.preventDefault();
            stepThumb(active, deltas[event.key]);
        });

        const bindThumb = (thumb, which) => {
            thumb.addEventListener('pointerdown', (event) => {
                event.stopPropagation();
                event.preventDefault();
                setActive(which);
                if (!beginPointer(event)) return;
                try { thumb.setPointerCapture(event.pointerId); } catch (error) { }
                thumb.focus({ preventScroll: true });
            });
            thumb.addEventListener('pointermove', (event) => {
                if (dragPointerId !== event.pointerId) return;
                event.preventDefault();
                moveActiveTo(event.clientX);
            });
            thumb.addEventListener('pointerup', (event) => endPointer(event, thumb));
            thumb.addEventListener('pointercancel', (event) => endPointer(event, thumb));
            thumb.addEventListener('keydown', (event) => {
                const deltas = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -step * 5, PageUp: step * 5 };
                if (event.key === 'Home' || event.key === 'End') {
                    event.preventDefault();
                    if (which === 'start') start = event.key === 'Home' ? min : end - step;
                    else end = event.key === 'End' ? max : start + step;
                    setActive(which);
                    render();
                    return;
                }
                if (!(event.key in deltas)) return;
                event.preventDefault();
                stepThumb(which, deltas[event.key]);
            });
        };
        bindThumb(startThumb, 'start');
        bindThumb(endThumb, 'end');

        render();
        root.append(labels, track);

        return {
            element: root,
            getRange: () => ({ start, end }),
            setRange: (nextStart, nextEnd) => {
                start = snap(Number(nextStart));
                end = snap(Number(nextEnd));
                render();
            },
            focus: () => startThumb.focus({ preventScroll: true })
        };
    }

    return { create, normalizeTimeText };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TouchSlider;
if (typeof globalThis !== 'undefined') globalThis.TouchSlider = TouchSlider;
