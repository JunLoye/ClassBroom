const CourseOverride = (() => {
    function courseKey(course) {
        return JSON.stringify([course?.start || '', course?.end || '', course?.course || '']);
    }

    function diff(overrideCourses, regularCourses) {
        const remaining = new Map();
        (Array.isArray(regularCourses) ? regularCourses : []).forEach((course) => {
            const key = courseKey(course);
            remaining.set(key, (remaining.get(key) || 0) + 1);
        });
        return (Array.isArray(overrideCourses) ? overrideCourses : []).map((course) => {
            if (course?.overridden !== true) return false;
            const key = courseKey(course);
            const matched = remaining.get(key) || 0;
            if (matched > 0) remaining.set(key, matched - 1);
            return true;
        });
    }

    function unmatchedRegular(overrideCourses, regularCourses) {
        const remaining = new Map();
        (Array.isArray(regularCourses) ? regularCourses : []).forEach((course) => {
            const key = courseKey(course);
            remaining.set(key, (remaining.get(key) || 0) + 1);
        });
        (Array.isArray(overrideCourses) ? overrideCourses : []).forEach((course) => {
            const key = courseKey(course);
            const matched = remaining.get(key) || 0;
            if (matched > 0) remaining.set(key, matched - 1);
        });
        return (Array.isArray(regularCourses) ? regularCourses : []).filter((course) => {
            const key = courseKey(course);
            const left = remaining.get(key) || 0;
            if (left <= 0) return false;
            remaining.set(key, left - 1);
            return true;
        });
    }

    function ensure(courseOverrides, date, resolved, mode = 'single') {
        if (courseOverrides[date]) {
            if (courseOverrides[date].mode !== 'full') courseOverrides[date].mode = mode;
            return courseOverrides[date];
        }
        const override = {
            mode,
            courses: JSON.parse(JSON.stringify(resolved?.courses || []))
        };
        courseOverrides[date] = override;
        return override;
    }

    function remove(courseOverrides, date) {
        if (!courseOverrides[date]) return false;
        delete courseOverrides[date];
        return true;
    }

    return { ensure, remove, diff, unmatchedRegular, courseKey };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CourseOverride;
if (typeof globalThis !== 'undefined') globalThis.CourseOverride = CourseOverride;