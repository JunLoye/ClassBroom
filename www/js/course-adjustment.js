const CourseAdjustment = (() => {
    function enter(host) {
        if (!host.editData) return;
        if (!host.editData.courseOverrides || typeof host.editData.courseOverrides !== 'object') {
            host.editData.courseOverrides = {};
        }
        host.temporaryModeActive = true;
        const date = host.editData.courseOverrides[host.getTodayKey()]
            ? host.getTodayKey()
            : host.getTodayKey();
        setDate(host, date);
        host.el.viewMain?.querySelector('#tab-courses')?.classList.add('temporary-mode');
        if (host.el.btnTemporaryCourses) host.el.btnTemporaryCourses.setAttribute('aria-expanded', 'true');
        if (host.el.temporaryCourseView) host.el.temporaryCourseView.hidden = false;
    }

    function exit(host) {
        host.temporaryModeActive = false;
        host.temporarySelectedIndex = null;
        host.el.viewMain?.querySelector('#tab-courses')?.classList.remove('temporary-mode');
        if (host.el.btnTemporaryCourses) host.el.btnTemporaryCourses.setAttribute('aria-expanded', 'false');
        if (host.el.temporaryCourseView) host.el.temporaryCourseView.hidden = true;
        host.renderCourseList();
    }

    function setDate(host, date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return;
        host.temporaryDate = date;
        if (host.el.inputTemporaryDate) {
            host.el.inputTemporaryDate.value = date;
            host.customDatePickerSync();
        }
        const existing = host.editData.courseOverrides?.[date];
        host.temporaryMode = existing?.mode === 'single' ? 'single' : 'full';
        const [year, month] = date.split('-').map(Number);
        host.temporaryCalendarMonth = new Date(year, month - 1, 1);
        renderView(host);
    }

    function shiftDate(host, offset) {
        if (!host.temporaryDate) host.temporaryDate = host.getTodayKey();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(host.temporaryDate)) return;
        const [year, month, day] = host.temporaryDate.split('-').map(Number);
        const date = new Date(year, month - 1, day);
        date.setDate(date.getDate() + offset);
        setDate(host, host.scheduleGetDateKey(date));
    }

    function ensureOverride(host, mode = host.temporaryMode) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(host.temporaryDate)) return null;
        if (!host.editData.courseOverrides || typeof host.editData.courseOverrides !== 'object') {
            host.editData.courseOverrides = {};
        }
        const resolved = host.resolveCourses(host.temporaryDate, { courseOverrides: {} });
        const existing = host.editData.courseOverrides[host.temporaryDate];
        if (!existing) {
            const override = host.courseOverrideEnsure(host.editData.courseOverrides, host.temporaryDate, resolved, mode);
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
    }

    function setMode(host, mode) {
        if (!['full', 'single'].includes(mode)) return;
        host.temporaryMode = mode;
        host.temporarySelectedIndex = null;
        const override = ensureOverride(host, mode);
        if (mode === 'full') override?.courses?.forEach((course) => { delete course.overridden; });
        host.markSettingsDirty();
        renderView(host);
    }

    function clear(host) {
        if (!host.temporaryDate) return;
        if (!host.editData.courseOverrides?.[host.temporaryDate]) return;
        host.courseOverrideRemove(host.editData.courseOverrides, host.temporaryDate);
        host.temporarySelectedIndex = null;
        host.markSettingsDirty();
        renderView(host);
    }

    function addCourse(host) {
        const override = ensureOverride(host);
        if (!override) return;
        override.courses.push({ start: '08:00', end: '08:45', course: '' });
        if (host.temporaryMode === 'single') override.courses[override.courses.length - 1].overridden = true;
        host.temporarySelectedIndex = override.courses.length - 1;
        host.markSettingsDirty();
        renderView(host);
    }

    function renderView(host) {
        if (!host.temporaryModeActive) return;
        if (host.el.temporaryCourseView) host.el.temporaryCourseView.hidden = false;
        if (host.el.temporaryCourseDateLabel) {
            const resolved = host.resolveCourses(host.temporaryDate, { courseOverrides: {} });
            host.el.temporaryCourseDateLabel.textContent = `${host.formatDate(host.temporaryDate)} · ${host.dayMap[resolved.day] || ''}`;
        }
        host.el.btnTemporaryFull?.classList.toggle('active', host.temporaryMode === 'full');
        host.el.btnTemporarySingle?.classList.toggle('active', host.temporaryMode === 'single');
        if (host.el.btnTemporaryClear) {
            const hasOverride = Boolean(host.editData.courseOverrides?.[host.temporaryDate]);
            host.el.btnTemporaryClear.disabled = !hasOverride;
            host.el.btnTemporaryClear.title = hasOverride ? '删除当前日期的临时课表' : '当前日期没有可删除的临时课表';
        }
        renderCalendar(host);
        renderCourseList(host);
    }

    function renderCalendar(host) {
        const calendar = host.el.temporaryCalendar;
        if (!calendar) return;
        calendar.innerHTML = '';
        const viewDate = host.temporaryCalendarMonth || (host.temporaryDate
            ? host.parseDate(host.temporaryDate)
            : new Date());
        const year = viewDate.getFullYear();
        const month = viewDate.getMonth();

        const header = document.createElement('div');
        header.className = 'temporary-calendar-header';
        const previous = document.createElement('button');
        previous.type = 'button';
        previous.className = 'custom-date-nav';
        previous.textContent = '‹';
        previous.setAttribute('aria-label', '上个月');
        previous.addEventListener('click', () => {
            host.temporaryCalendarMonth = new Date(year, month - 1, 1);
            renderCalendar(host);
        });
        const monthLabel = document.createElement('span');
        monthLabel.className = 'temporary-calendar-month';
        monthLabel.textContent = `${year}年${month + 1}月`;
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'custom-date-nav';
        next.textContent = '›';
        next.setAttribute('aria-label', '下个月');
        next.addEventListener('click', () => {
            host.temporaryCalendarMonth = new Date(year, month + 1, 1);
            renderCalendar(host);
        });
        header.append(previous, monthLabel, next);

        const weekdays = document.createElement('div');
        weekdays.className = 'temporary-calendar-grid';
        ['一', '二', '三', '四', '五', '六', '日'].forEach((day) => {
            const label = document.createElement('span');
            label.className = 'temporary-calendar-weekday';
            label.textContent = day;
            weekdays.appendChild(label);
        });

        const days = document.createElement('div');
        days.className = 'temporary-calendar-grid';
        const firstDay = new Date(year, month, 1);
        const startOffset = (firstDay.getDay() + 6) % 7;
        const todayKey = host.dateKey(new Date());
        for (let index = 0; index < 42; index += 1) {
            const date = new Date(year, month, index - startOffset + 1);
            const dateKey = host.dateKey(date);
            const dayButton = document.createElement('button');
            dayButton.type = 'button';
            dayButton.className = 'temporary-calendar-day';
            dayButton.textContent = String(date.getDate());
            dayButton.setAttribute('aria-label', dateKey);
            dayButton.classList.toggle('outside', date.getMonth() !== month);
            dayButton.classList.toggle('today', dateKey === todayKey);
            dayButton.classList.toggle('selected', dateKey === host.temporaryDate);
            dayButton.classList.toggle('has-override', Boolean(host.editData.courseOverrides?.[dateKey]));
            dayButton.addEventListener('click', () => setDate(host, dateKey));
            days.appendChild(dayButton);
        }
        calendar.append(header, weekdays, days);
    }

    function renderCourseList(host) {
        host.renderTemporaryCourseList();
    }

    return { enter, exit, setDate, shiftDate, setMode, clear, addCourse, renderView, renderCalendar, ensureOverride };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CourseAdjustment;
if (typeof globalThis !== 'undefined') globalThis.CourseAdjustment = CourseAdjustment;
