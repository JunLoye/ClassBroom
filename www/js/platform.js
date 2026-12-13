const escapePowerShellSingleQuoted = (value) => String(value).replace(/'/g, "''");

const TrayHost = (() => {
    const host = {
        bound: false,
        async start() { return false; },
        stop() { this.bound = false; },
        scheduleUpdate() { }
    };
    return host;
})();

const Startup = (() => {
    const startup = {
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
            if (result.exitCode !== 0) throw new Error(result.stdErr || result.stdOut || '写入 Windows 启动项失败');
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
    return startup;
})();

const WindowManager = (() => {
    const manager = {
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
                try { window.close(); } catch (closeError) { }
            }
        },
        async openSettings({ tab = null } = {}) {
            if (WINDOW_MODE !== 'main') return;
            await UI.openSettingsPanel(tab);
        }
    };
    return manager;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { TrayHost, Startup, WindowManager };
if (typeof globalThis !== 'undefined') {
    globalThis.TrayHost = TrayHost;
    globalThis.Startup = Startup;
    globalThis.WindowManager = WindowManager;
}
