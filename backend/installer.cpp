#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <knownfolders.h>
#include <shlwapi.h>
#include <algorithm>
#include <atomic>
#include <cerrno>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <tlhelp32.h>
#include <vector>

namespace fs = std::filesystem;

namespace {

constexpr wchar_t WINDOW_CLASS[] = L"ClassBroomInstallerWindow";
constexpr wchar_t APP_NAME[] = L"ClassBroom";
constexpr wchar_t APP_EXE[] = L"classbroom-win_x64.exe";
constexpr wchar_t HELPER_EXE[] = L"classbroom-crypto.exe";
constexpr wchar_t UNINSTALL_EXE[] = L"ClassBroomUninstall.exe";
constexpr wchar_t UNINSTALL_KEY[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ClassBroom";
constexpr wchar_t APP_COMPAT_KEY[] = L"Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers";
constexpr UINT WM_INSTALL_PROGRESS = WM_APP + 1;
constexpr UINT WM_INSTALL_COMPLETE = WM_APP + 2;
constexpr UINT TIMER_PROGRESS = 2;
constexpr std::uint64_t MAX_PACKAGE_SIZE = 1024ull * 1024ull * 1024ull;
constexpr COLORREF UI_BACKGROUND = RGB(245, 248, 247);
constexpr COLORREF COLOR_CARD = RGB(255, 255, 255);
constexpr COLORREF COLOR_INK = RGB(31, 48, 47);
constexpr COLORREF COLOR_MUTED = RGB(105, 124, 121);
constexpr COLORREF COLOR_TEAL = RGB(18, 91, 87);
constexpr COLORREF COLOR_TEAL_DARK = RGB(13, 69, 66);
constexpr COLORREF COLOR_LIME = RGB(194, 230, 151);
constexpr COLORREF COLOR_LINE = RGB(223, 232, 229);
constexpr COLORREF COLOR_ACCENT_RED = RGB(255, 139, 128);

HWND windowHandle = nullptr;
HWND pathEdit = nullptr;
HWND browseButton = nullptr;
HWND desktopCheck = nullptr;
HWND progressBar = nullptr;
HWND statusLabel = nullptr;
HWND installButton = nullptr;
HWND cancelButton = nullptr;
HWND backButton = nullptr;
HWND launchCheck = nullptr;
HWND windowCloseButton = nullptr;
HWND windowMinimizeButton = nullptr;
HICON applicationIcon = nullptr;
HICON smallApplicationIcon = nullptr;
HFONT bodyFont = nullptr;
HFONT titleFont = nullptr;
HFONT smallFont = nullptr;
HFONT buttonFont = nullptr;
HBRUSH checkBackgroundBrush = nullptr;
std::wstring installDirectory;
std::wstring applicationVersion = L"unknown";
std::wstring installStatus = L"开始菜单快捷方式会自动创建。";
std::wstring errorMessage;
std::mutex errorMutex;
std::thread installThread;
std::atomic<bool> installSucceeded{false};
bool installStarted = false;
bool showingGuidePage = true;
bool desktopShortcutSelected = false;
bool launchAfterInstall = true;
int targetProgress = 0;
int displayedProgress = 0;
UINT currentDpi = 96;
HWND hoveredButton = nullptr;

std::wstring getModulePath() {
    std::wstring path(32768, L'\0');
    const DWORD length = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    if (length == 0 || length >= path.size()) throw std::runtime_error("Unable to locate installer executable.");
    path.resize(length);
    return path;
}

std::wstring getExistingInstallDirectory() {
    HKEY key = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, UNINSTALL_KEY, 0, KEY_QUERY_VALUE | KEY_WOW64_64KEY, &key) != ERROR_SUCCESS) return {};
    wchar_t location[MAX_PATH * 4] = {};
    DWORD size = sizeof(location);
    DWORD type = 0;
    const LONG result = RegQueryValueExW(key, L"InstallLocation", nullptr, &type, reinterpret_cast<BYTE*>(location), &size);
    RegCloseKey(key);
    if (result == ERROR_SUCCESS && type == REG_SZ && location[0]) return location;
    return {};
}

std::wstring getDefaultInstallDirectory() {
    const std::wstring existing = getExistingInstallDirectory();
    if (!existing.empty()) return existing;
    PWSTR programFiles = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_ProgramFiles, KF_FLAG_DEFAULT, nullptr, &programFiles))) {
        return L"C:\\Program Files\\ClassBroom";
    }
    fs::path path(programFiles);
    CoTaskMemFree(programFiles);
    return (path / APP_NAME).wstring();
}

std::wstring utf8ToWide(const std::string& value) {
    if (value.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0);
    if (size <= 0) throw std::runtime_error("Invalid package path encoding.");
    std::wstring result(size, L'\0');
    MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), result.data(), size);
    return result;
}

std::string wideToUtf8(const std::wstring& value) {
    if (value.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) throw std::runtime_error("Unable to encode package path.");
    std::string result(size, '\0');
    WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), result.data(), size, nullptr, nullptr);
    return result;
}

void writeUint32(std::ostream& output, std::uint32_t value) {
    for (int index = 0; index < 4; ++index) output.put(static_cast<char>((value >> (index * 8)) & 0xff));
}

void writeUint64(std::ostream& output, std::uint64_t value) {
    for (int index = 0; index < 8; ++index) output.put(static_cast<char>((value >> (index * 8)) & 0xff));
}

std::uint32_t readUint32(std::istream& input) {
    std::uint32_t value = 0;
    for (int index = 0; index < 4; ++index) {
        const int byte = input.get();
        if (byte == EOF) throw std::runtime_error("The installer package is incomplete.");
        value |= static_cast<std::uint32_t>(static_cast<unsigned char>(byte)) << (index * 8);
    }
    return value;
}

std::uint64_t readUint64(std::istream& input) {
    std::uint64_t value = 0;
    for (int index = 0; index < 8; ++index) {
        const int byte = input.get();
        if (byte == EOF) throw std::runtime_error("The installer package is incomplete.");
        value |= static_cast<std::uint64_t>(static_cast<unsigned char>(byte)) << (index * 8);
    }
    return value;
}

bool isSafeRelativePath(const fs::path& path) {
    if (path.empty() || path.is_absolute() || path.has_root_name()) return false;
    for (const auto& part : path) {
        if (part == L".." || part == L".") return false;
    }
    return true;
}

struct PackageInfo {
    std::uint64_t offset;
    std::uint64_t size;
    std::string version;
};

PackageInfo readPackageInfo(std::ifstream& input);

struct CloseWindowRequest {
    DWORD processId;
};

BOOL CALLBACK requestWindowClose(HWND window, LPARAM parameter) {
    auto* request = reinterpret_cast<CloseWindowRequest*>(parameter);
    DWORD ownerProcessId = 0;
    GetWindowThreadProcessId(window, &ownerProcessId);
    if (ownerProcessId == request->processId) PostMessageW(window, WM_CLOSE, 0, 0);
    return TRUE;
}

void closeRunningProcesses(const wchar_t* processName) {
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot == INVALID_HANDLE_VALUE) throw std::runtime_error("Unable to check running ClassBroom processes.");
    PROCESSENTRY32W process{sizeof(process)};
    std::vector<DWORD> processIds;
    if (Process32FirstW(snapshot, &process)) {
        do {
            if (_wcsicmp(process.szExeFile, processName) == 0) processIds.push_back(process.th32ProcessID);
        } while (Process32NextW(snapshot, &process));
    }
    CloseHandle(snapshot);

    for (const DWORD processId : processIds) {
        HANDLE processHandle = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, processId);
        if (!processHandle) {
            throw std::runtime_error("Unable to close a running ClassBroom process. Restart the installer with administrator permission.");
        }
        CloseWindowRequest request{processId};
        EnumWindows(requestWindowClose, reinterpret_cast<LPARAM>(&request));
        const DWORD waitResult = WaitForSingleObject(processHandle, 2000);
        if (waitResult == WAIT_TIMEOUT) {
            if (!TerminateProcess(processHandle, 1) || WaitForSingleObject(processHandle, 5000) != WAIT_OBJECT_0) {
                CloseHandle(processHandle);
                throw std::runtime_error("Unable to stop ClassBroom before replacing its files.");
            }
        } else if (waitResult != WAIT_OBJECT_0) {
            const DWORD error = GetLastError();
            CloseHandle(processHandle);
            throw std::runtime_error("Unable to wait for ClassBroom to exit (Windows error " + std::to_string(error) + ").");
        }
        CloseHandle(processHandle);
    }
}

void buildPackage(const fs::path& sourceDirectory, const fs::path& outputPath, const std::string& version, const fs::path& stubPath) {
    if (!fs::is_directory(sourceDirectory)) throw std::runtime_error("Build output directory does not exist.");
    std::vector<fs::path> files;
    const std::vector<std::wstring> packageNames = {
        APP_EXE, HELPER_EXE, L"resources.neu", L"app.ico", L"app.ico", L"WebView2Loader.dll"
    };
    for (const auto& name : packageNames) {
        const fs::path file = sourceDirectory / name;
        if (fs::is_regular_file(file)) files.push_back(file);
        else if (name != L"WebView2Loader.dll") throw std::runtime_error("A required Windows application file is missing.");
    }
    if (files.empty() || files.size() > 256) throw std::runtime_error("Build output file count is invalid.");
    std::sort(files.begin(), files.end());

    fs::create_directories(outputPath.parent_path());
    fs::copy_file(stubPath, outputPath, fs::copy_options::overwrite_existing);
    const auto archiveOffset = fs::file_size(outputPath);
    std::ofstream output(outputPath, std::ios::binary | std::ios::app);
    if (!output) throw std::runtime_error("Unable to create installer package.");
    writeUint32(output, static_cast<std::uint32_t>(files.size()));
    for (const auto& file : files) {
        const std::string relativePath = wideToUtf8(fs::relative(file, sourceDirectory).wstring());
        if (relativePath.empty() || relativePath.size() > 32768) throw std::runtime_error("A package file path is invalid.");
        const auto fileSize = fs::file_size(file);
        writeUint32(output, static_cast<std::uint32_t>(relativePath.size()));
        writeUint64(output, fileSize);
        output.write(relativePath.data(), static_cast<std::streamsize>(relativePath.size()));
        std::ifstream input(file, std::ios::binary);
        if (!input) throw std::runtime_error("Unable to read a build output file.");
        output << input.rdbuf();
        if (!output) throw std::runtime_error("Unable to append a build output file.");
    }
    output.flush();
    const auto archiveEnd = fs::file_size(outputPath);
    output.write("CBRPKG01", 8);
    writeUint64(output, archiveOffset);
    writeUint64(output, archiveEnd - archiveOffset);
    output.write(version.data(), static_cast<std::streamsize>(version.size()));
    writeUint32(output, static_cast<std::uint32_t>(version.size()));
    output.flush();
    output.close();
    if (!output) throw std::runtime_error("Unable to finish installer package.");
    if (!fs::is_regular_file(outputPath) || fs::file_size(outputPath) <= archiveOffset) {
        throw std::runtime_error("The installer package was not written completely.");
    }
    std::ifstream packageCheck(outputPath, std::ios::binary);
    if (readPackageInfo(packageCheck).version != version) {
        throw std::runtime_error("The installer package version could not be verified.");
    }
}

PackageInfo readPackageInfo(std::ifstream& input) {
    input.seekg(0, std::ios::end);
    const auto fileSize = static_cast<std::uint64_t>(input.tellg());
    if (fileSize < 28) throw std::runtime_error("This file is not a valid ClassBroom installer.");
    input.seekg(static_cast<std::streamoff>(fileSize - 4));
    const auto versionLength = readUint32(input);
    if (versionLength == 0 || versionLength > 128 || fileSize < 28ull + versionLength) {
        throw std::runtime_error("A complete ClassBroom installer package is required. Run the downloaded Setup executable, not the temporary installer stub.");
    }
    const auto metadataOffset = fileSize - 28 - versionLength;
    input.seekg(static_cast<std::streamoff>(metadataOffset));
    char magic[8] = {};
    input.read(magic, sizeof(magic));
    if (!input || std::string(magic, sizeof(magic)) != "CBRPKG01") throw std::runtime_error("This file is not a valid ClassBroom installer.");
    const auto offset = readUint64(input);
    const auto size = readUint64(input);
    std::string version(versionLength, '\0');
    input.read(version.data(), versionLength);
    if (!input || offset > metadataOffset || size > metadataOffset - offset || size > MAX_PACKAGE_SIZE) {
        throw std::runtime_error("The installer package contains invalid boundaries.");
    }
    return {offset, size, version};
}

std::uint16_t readIconUint16(const std::vector<unsigned char>& bytes, std::size_t offset) {
    return static_cast<std::uint16_t>(bytes[offset]) |
        static_cast<std::uint16_t>(bytes[offset + 1] << 8);
}

std::uint32_t readIconUint32(const std::vector<unsigned char>& bytes, std::size_t offset) {
    return static_cast<std::uint32_t>(bytes[offset]) |
        (static_cast<std::uint32_t>(bytes[offset + 1]) << 8) |
        (static_cast<std::uint32_t>(bytes[offset + 2]) << 16) |
        (static_cast<std::uint32_t>(bytes[offset + 3]) << 24);
}

void loadPackageIcons() {
    std::ifstream input(getModulePath(), std::ios::binary);
    const PackageInfo package = readPackageInfo(input);
    input.seekg(static_cast<std::streamoff>(package.offset));
    const auto fileCount = readUint32(input);
    if (fileCount == 0 || fileCount > 256) return;

    for (std::uint32_t index = 0; index < fileCount; ++index) {
        const auto pathLength = readUint32(input);
        const auto fileSize = readUint64(input);
        if (pathLength == 0 || pathLength > 32768 || fileSize > MAX_PACKAGE_SIZE) return;
        std::string path(pathLength, '\0');
        input.read(path.data(), pathLength);
        if (!input) return;
        if (path != "app.ico") {
            input.seekg(static_cast<std::streamoff>(fileSize), std::ios::cur);
            if (!input) return;
            continue;
        }

        std::vector<unsigned char> iconData(static_cast<std::size_t>(fileSize));
        input.read(reinterpret_cast<char*>(iconData.data()), static_cast<std::streamsize>(iconData.size()));
        if (!input || iconData.size() < 22 || readIconUint16(iconData, 0) != 0 || readIconUint16(iconData, 2) != 1) return;
        const auto imageCount = readIconUint16(iconData, 4);
        if (imageCount == 0 || 6ull + static_cast<std::uint64_t>(imageCount) * 16 > iconData.size()) return;

        std::size_t bestEntry = 6;
        unsigned int bestArea = 0;
        for (std::uint16_t image = 0; image < imageCount; ++image) {
            const std::size_t entry = 6 + static_cast<std::size_t>(image) * 16;
            const unsigned int width = iconData[entry] == 0 ? 256 : iconData[entry];
            const unsigned int height = iconData[entry + 1] == 0 ? 256 : iconData[entry + 1];
            const unsigned int area = width * height;
            if (area > bestArea) {
                bestArea = area;
                bestEntry = entry;
            }
        }

        const auto imageSize = readIconUint32(iconData, bestEntry + 8);
        const auto imageOffset = readIconUint32(iconData, bestEntry + 12);
        if (imageOffset > iconData.size() || imageSize > iconData.size() - imageOffset) return;
        BYTE* imageData = iconData.data() + imageOffset;
        applicationIcon = CreateIconFromResourceEx(imageData, imageSize, TRUE, 0x00030000, 128, 128, LR_DEFAULTCOLOR);
        smallApplicationIcon = CreateIconFromResourceEx(imageData, imageSize, TRUE, 0x00030000, 32, 32, LR_DEFAULTCOLOR);
        return;
    }
}

void setRegistryString(HKEY root, const std::wstring& keyPath, const std::wstring& name, const std::wstring& value) {
    HKEY key = nullptr;
    if (RegCreateKeyExW(root, keyPath.c_str(), 0, nullptr, 0, KEY_SET_VALUE | KEY_WOW64_64KEY, nullptr, &key, nullptr) != ERROR_SUCCESS) return;
    RegSetValueExW(key, name.c_str(), 0, REG_SZ, reinterpret_cast<const BYTE*>(value.c_str()), static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
    RegCloseKey(key);
}

void setCompatMode(const fs::path& executable, bool enabled) {
    HKEY key = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, APP_COMPAT_KEY, 0, nullptr, 0, KEY_SET_VALUE, nullptr, &key, nullptr) == ERROR_SUCCESS) {
        if (enabled) {
            const std::wstring path = executable.wstring();
            const std::wstring value = L"RUNASADMIN";
            RegSetValueExW(key, path.c_str(), 0, REG_SZ, reinterpret_cast<const BYTE*>(value.c_str()), static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
        } else {
            RegDeleteValueW(key, executable.c_str());
        }
        RegCloseKey(key);
    }
}

bool createShortcut(const fs::path& shortcutPath, const fs::path& targetPath, const fs::path& iconPath) {
    fs::create_directories(shortcutPath.parent_path());
    IShellLinkW* shellLink = nullptr;
    if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_IShellLinkW, reinterpret_cast<void**>(&shellLink)))) return false;
    shellLink->SetPath(targetPath.c_str());
    shellLink->SetDescription(L"启动 ClassBroom");
    shellLink->SetWorkingDirectory(targetPath.parent_path().c_str());
    shellLink->SetIconLocation(iconPath.c_str(), 0);
    IPersistFile* persistFile = nullptr;
    bool created = false;
    if (SUCCEEDED(shellLink->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&persistFile)))) {
        created = SUCCEEDED(persistFile->Save(shortcutPath.c_str(), TRUE));
        persistFile->Release();
    }
    shellLink->Release();
    return created;
}

void registerUninstaller(const fs::path& destination, const std::wstring& version) {
    const fs::path uninstaller = destination / UNINSTALL_EXE;
    const std::wstring quotedCommand = L"\"" + uninstaller.wstring() + L"\" --uninstall";
    const std::wstring keyPath = UNINSTALL_KEY;
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"DisplayName", APP_NAME);
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"DisplayVersion", version);
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"Publisher", L"JunLoye");
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"InstallLocation", destination.wstring());
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"DisplayIcon", (destination / L"app.ico").wstring());
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"UninstallString", quotedCommand);
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"QuietUninstallString", quotedCommand + L" --quiet");
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"NoModify", L"1");
    setRegistryString(HKEY_LOCAL_MACHINE, keyPath, L"NoRepair", L"1");
}

void copyUninstaller(const fs::path& destination) {
    fs::copy_file(getModulePath(), destination / UNINSTALL_EXE, fs::copy_options::overwrite_existing);
}

void installFiles(const fs::path& destination, bool makeDesktopShortcut) {
    PostMessageW(windowHandle, WM_INSTALL_PROGRESS, 0, 0);
    closeRunningProcesses(APP_EXE);
    fs::create_directories(destination);
    std::ifstream input(getModulePath(), std::ios::binary);
    if (!input) throw std::runtime_error("Unable to open installer package.");
    const PackageInfo package = readPackageInfo(input);
    applicationVersion = utf8ToWide(package.version);
    const auto archiveOffset = package.offset;
    const auto archiveSize = package.size;
    input.seekg(static_cast<std::streamoff>(archiveOffset));
    const auto archiveEnd = archiveOffset + archiveSize;
    const auto fileCount = readUint32(input);
    if (fileCount == 0 || fileCount > 256) throw std::runtime_error("The installer package file count is invalid.");

    std::uint64_t totalBytes = 0;
    for (std::uint32_t index = 0; index < fileCount; ++index) {
        const auto pathLength = readUint32(input);
        const auto fileSize = readUint64(input);
        if (pathLength == 0 || pathLength > 32768 || fileSize > MAX_PACKAGE_SIZE) throw std::runtime_error("The installer package entry is invalid.");
        totalBytes += pathLength + fileSize;
        input.seekg(static_cast<std::streamoff>(pathLength), std::ios::cur);
        input.seekg(static_cast<std::streamoff>(fileSize), std::ios::cur);
        if (!input || static_cast<std::uint64_t>(input.tellg()) > archiveEnd) throw std::runtime_error("The installer package entry is truncated.");
    }
    if (static_cast<std::uint64_t>(input.tellg()) != archiveEnd) throw std::runtime_error("The installer package has unexpected data.");

    input.clear();
    input.seekg(static_cast<std::streamoff>(archiveOffset));
    readUint32(input);
    std::uint64_t completedBytes = 0;
    for (std::uint32_t index = 0; index < fileCount; ++index) {
        const auto pathLength = readUint32(input);
        const auto fileSize = readUint64(input);
        std::string encodedPath(pathLength, '\0');
        input.read(encodedPath.data(), pathLength);
        const fs::path relativePath(utf8ToWide(encodedPath));
        if (!input || !isSafeRelativePath(relativePath)) throw std::runtime_error("The installer package contains an unsafe path.");
        const fs::path outputPath = destination / relativePath;
        fs::create_directories(outputPath.parent_path());
        std::ofstream output(outputPath, std::ios::binary | std::ios::trunc);
        if (!output) {
            const int error = errno;
            throw std::runtime_error("Unable to write " + wideToUtf8(outputPath.wstring()) + " (" + std::to_string(error) + "): " + std::error_code(error, std::generic_category()).message());
        }
        std::vector<char> buffer(64 * 1024);
        std::uint64_t remaining = fileSize;
        while (remaining > 0) {
            const auto chunk = static_cast<std::streamsize>(std::min<std::uint64_t>(remaining, buffer.size()));
            input.read(buffer.data(), chunk);
            if (input.gcount() != chunk) throw std::runtime_error("The installer package is truncated.");
            output.write(buffer.data(), chunk);
            if (!output) {
                const int error = errno;
                throw std::runtime_error("Unable to write " + wideToUtf8(outputPath.wstring()) + " (" + std::to_string(error) + "): " + std::error_code(error, std::generic_category()).message());
            }
            remaining -= static_cast<std::uint64_t>(chunk);
            completedBytes += static_cast<std::uint64_t>(chunk);
            PostMessageW(windowHandle, WM_INSTALL_PROGRESS, totalBytes == 0 ? 100 : static_cast<WPARAM>(completedBytes * 100 / totalBytes), 0);
        }
    }

    PostMessageW(windowHandle, WM_INSTALL_PROGRESS, 96, 0);
    copyUninstaller(destination);
    const fs::path applicationPath = destination / APP_EXE;
    setCompatMode(applicationPath, true);
    registerUninstaller(destination, applicationVersion);

    PWSTR programs = nullptr;
    if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Programs, KF_FLAG_DEFAULT, nullptr, &programs))) {
        const fs::path menuDirectory = fs::path(programs) / APP_NAME;
        CoTaskMemFree(programs);
        fs::create_directories(menuDirectory);
        if (!createShortcut(menuDirectory / L"ClassBroom.lnk", applicationPath, destination / L"app.ico")) {
            throw std::runtime_error("Unable to create the Start menu shortcut.");
        }
        if (!createShortcut(menuDirectory / L"Uninstall ClassBroom.lnk", destination / UNINSTALL_EXE, destination / L"app.ico")) {
            throw std::runtime_error("Unable to create the uninstall shortcut.");
        }
    }
    if (makeDesktopShortcut) {
        PWSTR desktop = nullptr;
        if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Desktop, KF_FLAG_DEFAULT, nullptr, &desktop))) {
            if (!createShortcut(fs::path(desktop) / L"ClassBroom.lnk", applicationPath, destination / L"app.ico")) {
                CoTaskMemFree(desktop);
                throw std::runtime_error("Unable to create the desktop shortcut.");
            }
            CoTaskMemFree(desktop);
        }
    } else {
        PWSTR desktop = nullptr;
        if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Desktop, KF_FLAG_DEFAULT, nullptr, &desktop))) {
            fs::remove(fs::path(desktop) / L"ClassBroom.lnk");
            CoTaskMemFree(desktop);
        }
    }
}

void uninstallApplication(bool quiet) {
    const fs::path currentPath = getModulePath();
    fs::path destination = currentPath.parent_path();
    HKEY uninstallKey = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, UNINSTALL_KEY, 0, KEY_QUERY_VALUE | KEY_WOW64_64KEY, &uninstallKey) == ERROR_SUCCESS) {
        wchar_t location[MAX_PATH * 4] = {};
        DWORD size = sizeof(location);
        DWORD type = 0;
        if (RegQueryValueExW(uninstallKey, L"InstallLocation", nullptr, &type, reinterpret_cast<BYTE*>(location), &size) == ERROR_SUCCESS && type == REG_SZ && location[0]) {
            destination = location;
        }
        RegCloseKey(uninstallKey);
    }
    if (!quiet && MessageBoxW(nullptr, L"确定要卸载 ClassBroom 吗？", L"卸载 ClassBroom", MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) != IDYES) return;

    closeRunningProcesses(APP_EXE);
    RegDeleteTreeW(HKEY_LOCAL_MACHINE, UNINSTALL_KEY);
    HKEY runKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_SET_VALUE, &runKey) == ERROR_SUCCESS) {
        RegDeleteValueW(runKey, L"ClassBroom");
        RegCloseKey(runKey);
    }
    const fs::path applicationPath = destination / APP_EXE;
    setCompatMode(applicationPath, false);
    PWSTR programs = nullptr;
    if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Programs, KF_FLAG_DEFAULT, nullptr, &programs))) {
        fs::remove_all(fs::path(programs) / APP_NAME);
        CoTaskMemFree(programs);
    }
    PWSTR desktop = nullptr;
    if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Desktop, KF_FLAG_DEFAULT, nullptr, &desktop))) {
        fs::remove(fs::path(desktop) / L"ClassBroom.lnk");
        CoTaskMemFree(desktop);
    }
    const std::wstring command = L"/c timeout /t 2 /nobreak >nul & rmdir /s /q \"" + destination.wstring() + L"\"";
    ShellExecuteW(nullptr, L"open", L"cmd.exe", command.c_str(), nullptr, SW_HIDE);
}

void setControlFont(HWND control, HFONT font) {
    SendMessageW(control, WM_SETFONT, reinterpret_cast<WPARAM>(font), TRUE);
}

int scaleForDpi(int value) {
    return MulDiv(value, static_cast<int>(currentDpi), 96);
}

void updateUiFonts() {
    if (bodyFont) DeleteObject(bodyFont);
    if (titleFont) DeleteObject(titleFont);
    if (smallFont) DeleteObject(smallFont);
    if (buttonFont) DeleteObject(buttonFont);
    bodyFont = CreateFontW(-scaleForDpi(17), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    titleFont = CreateFontW(-scaleForDpi(36), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI Variable Display");
    smallFont = CreateFontW(-scaleForDpi(12), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    buttonFont = CreateFontW(-scaleForDpi(16), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    setControlFont(pathEdit, bodyFont);
    setControlFont(browseButton, buttonFont);
    setControlFont(installButton, buttonFont);
    setControlFont(cancelButton, buttonFont);
    setControlFont(backButton, buttonFont);
    setControlFont(desktopCheck, bodyFont);
    setControlFont(launchCheck, bodyFont);
}

void layoutControls() {
    SetWindowPos(pathEdit, nullptr, scaleForDpi(72), scaleForDpi(300), scaleForDpi(628), scaleForDpi(42), SWP_NOZORDER);
    SetWindowPos(browseButton, nullptr, scaleForDpi(714), scaleForDpi(302), scaleForDpi(88), scaleForDpi(38), SWP_NOZORDER);
    SetWindowPos(installButton, nullptr, scaleForDpi(650), scaleForDpi(518), scaleForDpi(152), scaleForDpi(42), SWP_NOZORDER);
    SetWindowPos(cancelButton, nullptr, scaleForDpi(556), scaleForDpi(518), scaleForDpi(82), scaleForDpi(42), SWP_NOZORDER);
    SetWindowPos(backButton, nullptr, scaleForDpi(462), scaleForDpi(518), scaleForDpi(82), scaleForDpi(42), SWP_NOZORDER);
    SetWindowPos(desktopCheck, nullptr, scaleForDpi(72), scaleForDpi(368), scaleForDpi(280), scaleForDpi(30), SWP_NOZORDER);
    SetWindowPos(launchCheck, nullptr, scaleForDpi(72), scaleForDpi(368), scaleForDpi(340), scaleForDpi(30), SWP_NOZORDER);
    SetWindowPos(windowMinimizeButton, nullptr, scaleForDpi(772), 0, scaleForDpi(44), scaleForDpi(40), SWP_NOZORDER);
    SetWindowPos(windowCloseButton, nullptr, scaleForDpi(816), 0, scaleForDpi(44), scaleForDpi(40), SWP_NOZORDER);
}

void drawText(HDC dc, const wchar_t* text, RECT rect, HFONT font, COLORREF color, UINT flags) {
    const HFONT previousFont = static_cast<HFONT>(SelectObject(dc, font));
    SetBkMode(dc, TRANSPARENT);
    SetTextColor(dc, color);
    DrawTextW(dc, text, -1, &rect, flags);
    SelectObject(dc, previousFont);
}

void setGuidePage(bool showGuide) {
    showingGuidePage = showGuide;
    const auto transitionControl = [](HWND control, bool show) {
        const DWORD flags = AW_SLIDE | (show ? AW_HOR_POSITIVE : (AW_HIDE | AW_HOR_NEGATIVE));
        if (!AnimateWindow(control, 120, flags)) ShowWindow(control, show ? SW_SHOW : SW_HIDE);
    };
    transitionControl(pathEdit, !showGuide);
    transitionControl(browseButton, !showGuide);
    transitionControl(desktopCheck, !showGuide);
    transitionControl(backButton, !showGuide);
    ShowWindow(cancelButton, SW_SHOW);
    SetWindowTextW(installButton, showGuide ? L"下一步" : L"安装 ClassBroom");
    InvalidateRect(windowHandle, nullptr, FALSE);
}

void drawRoundedRectangle(HDC dc, RECT rect, COLORREF fill, COLORREF border, int radius = 12) {
    HBRUSH brush = CreateSolidBrush(fill);
    HPEN pen = CreatePen(PS_SOLID, 1, border);
    HGDIOBJ previousBrush = SelectObject(dc, brush);
    HGDIOBJ previousPen = SelectObject(dc, pen);
    RoundRect(dc, rect.left, rect.top, rect.right, rect.bottom, radius, radius);
    SelectObject(dc, previousBrush);
    SelectObject(dc, previousPen);
    DeleteObject(brush);
    DeleteObject(pen);
}

LRESULT CALLBACK buttonProcedure(HWND button, UINT message, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    if (message == WM_MOUSEMOVE && hoveredButton != button) {
        TRACKMOUSEEVENT tracking{sizeof(tracking), TME_LEAVE, button, 0};
        TrackMouseEvent(&tracking);
        hoveredButton = button;
        InvalidateRect(button, nullptr, FALSE);
    } else if (message == WM_MOUSELEAVE && hoveredButton == button) {
        hoveredButton = nullptr;
        InvalidateRect(button, nullptr, FALSE);
    }
    return DefSubclassProc(button, message, wParam, lParam);
}

void drawButton(const DRAWITEMSTRUCT& item) {
    const bool chromeClose = item.CtlID == 1008;
    const bool chromeMinimize = item.CtlID == 1007;
    if (chromeClose || chromeMinimize) {
        const bool hovered = hoveredButton == item.hwndItem;
        const bool pressed = (item.itemState & ODS_SELECTED) != 0;
        RECT rect = item.rcItem;
        COLORREF glyph = RGB(226, 242, 237);
        if (chromeClose && (hovered || pressed)) {
            HBRUSH closeBrush = CreateSolidBrush(pressed ? COLOR_TEAL_DARK : RGB(35, 91, 85));
            FillRect(item.hDC, &rect, closeBrush);
            DeleteObject(closeBrush);
            glyph = COLOR_ACCENT_RED;
        } else if (hovered) {
            HBRUSH hoverBrush = CreateSolidBrush(RGB(35, 111, 103));
            FillRect(item.hDC, &rect, hoverBrush);
            DeleteObject(hoverBrush);
        }
        HPEN pen = CreatePen(PS_SOLID, 2, glyph);
        HGDIOBJ previousPen = SelectObject(item.hDC, pen);
        const int centerX = (rect.left + rect.right) / 2;
        const int centerY = (rect.top + rect.bottom) / 2;
        const int glyphSize = scaleForDpi(5);
        if (chromeMinimize) {
            MoveToEx(item.hDC, centerX - glyphSize, centerY + scaleForDpi(1), nullptr);
            LineTo(item.hDC, centerX + glyphSize, centerY + scaleForDpi(1));
        } else {
            MoveToEx(item.hDC, centerX - glyphSize, centerY - glyphSize, nullptr);
            LineTo(item.hDC, centerX + glyphSize, centerY + glyphSize);
            MoveToEx(item.hDC, centerX + glyphSize, centerY - glyphSize, nullptr);
            LineTo(item.hDC, centerX - glyphSize, centerY + glyphSize);
        }
        SelectObject(item.hDC, previousPen);
        DeleteObject(pen);
        return;
    }
    const bool primary = item.CtlID == 1005;
    const bool disabled = (item.itemState & ODS_DISABLED) != 0;
    const bool pressed = (item.itemState & ODS_SELECTED) != 0;
    const bool hovered = hoveredButton == item.hwndItem;
    COLORREF fill = primary ? COLOR_TEAL : COLOR_CARD;
    COLORREF border = primary ? COLOR_TEAL : COLOR_LINE;
    COLORREF text = primary ? COLOR_CARD : COLOR_INK;
    if (disabled) {
        fill = RGB(185, 202, 198);
        border = fill;
        text = RGB(245, 248, 247);
    } else if (pressed && primary) {
        fill = COLOR_TEAL_DARK;
        border = COLOR_TEAL_DARK;
    } else if (hovered && primary) {
        fill = RGB(24, 111, 104);
        border = fill;
    } else if (hovered) {
        fill = RGB(241, 247, 245);
        border = RGB(176, 202, 196);
    }

    RECT rect = item.rcItem;
    InflateRect(&rect, -1, -1);
    drawRoundedRectangle(item.hDC, rect, fill, border, scaleForDpi(12));
    wchar_t label[64] = {};
    GetWindowTextW(item.hwndItem, label, static_cast<int>(std::size(label)));
    drawText(item.hDC, label, item.rcItem, buttonFont, text, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

void drawCheckBox(const DRAWITEMSTRUCT& item) {
    RECT rect = item.rcItem;
    const int boxSize = scaleForDpi(18);
    const int boxTop = rect.top + ((rect.bottom - rect.top) - boxSize) / 2;
    RECT box{rect.left, boxTop, rect.left + boxSize, boxTop + boxSize};
    const bool checked = item.CtlID == 1003 ? desktopShortcutSelected : launchAfterInstall;
    drawRoundedRectangle(item.hDC, box, checked ? COLOR_TEAL : COLOR_CARD,
        checked ? COLOR_TEAL : RGB(174, 193, 188), scaleForDpi(5));
    if (checked) {
        HPEN pen = CreatePen(PS_SOLID, scaleForDpi(2), COLOR_CARD);
        HGDIOBJ previousPen = SelectObject(item.hDC, pen);
        MoveToEx(item.hDC, box.left + scaleForDpi(4), box.top + scaleForDpi(9), nullptr);
        LineTo(item.hDC, box.left + scaleForDpi(7), box.top + scaleForDpi(12));
        LineTo(item.hDC, box.left + scaleForDpi(14), box.top + scaleForDpi(5));
        SelectObject(item.hDC, previousPen);
        DeleteObject(pen);
    }
    RECT label{box.right + scaleForDpi(10), rect.top, rect.right, rect.bottom};
    wchar_t text[64] = {};
    GetWindowTextW(item.hwndItem, text, static_cast<int>(std::size(text)));
    drawText(item.hDC, text, label, bodyFont, COLOR_INK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
}

LRESULT CALLBACK pathEditProcedure(HWND control, UINT message, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    if (message == WM_KEYDOWN && wParam == VK_RETURN) {
        SendMessageW(GetParent(control), WM_COMMAND, MAKEWPARAM(1005, BN_CLICKED), reinterpret_cast<LPARAM>(installButton));
        return 0;
    }
    return DefSubclassProc(control, message, wParam, lParam);
}

void setInstallingState() {
    installStarted = true;
    installSucceeded = false;
    errorMessage.clear();
    targetProgress = 0;
    displayedProgress = 0;
    ShowWindow(pathEdit, SW_HIDE);
    ShowWindow(browseButton, SW_HIDE);
    ShowWindow(desktopCheck, SW_HIDE);
    ShowWindow(launchCheck, SW_HIDE);
    ShowWindow(backButton, SW_HIDE);
    ShowWindow(cancelButton, SW_HIDE);
    EnableWindow(installButton, FALSE);
    SetWindowTextW(installButton, L"正在安装");
    installStatus = L"正在准备安装文件...";
    const std::wstring selectedPath = [&] {
        std::wstring value(32768, L'\0');
        const int length = GetWindowTextW(pathEdit, value.data(), static_cast<int>(value.size()));
        value.resize(length);
        return value;
    }();
    installDirectory = selectedPath;
    const bool makeDesktopShortcut = desktopShortcutSelected;
    SetTimer(windowHandle, TIMER_PROGRESS, 16, nullptr);
    InvalidateRect(windowHandle, nullptr, FALSE);
    installThread = std::thread([selectedPath, makeDesktopShortcut] {
        try {
            installFiles(selectedPath, makeDesktopShortcut);
            installSucceeded = true;
        } catch (const std::exception& error) {
            const int size = MultiByteToWideChar(CP_UTF8, 0, error.what(), -1, nullptr, 0);
            std::wstring message(size > 0 ? size : 0, L'\0');
            if (size > 0) {
                MultiByteToWideChar(CP_UTF8, 0, error.what(), -1, message.data(), size);
                message.resize(size - 1);
            }
            std::lock_guard<std::mutex> lock(errorMutex);
            errorMessage = message.empty() ? L"安装失败，请重试。" : message;
        }
        PostMessageW(windowHandle, WM_INSTALL_COMPLETE, 0, 0);
    });
}

void browseForDirectory() {
    BROWSEINFOW browseInfo{};
    browseInfo.hwndOwner = windowHandle;
    browseInfo.lpszTitle = L"选择 ClassBroom 的安装位置";
    browseInfo.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
    PIDLIST_ABSOLUTE selected = SHBrowseForFolderW(&browseInfo);
    if (!selected) return;
    wchar_t path[MAX_PATH] = {};
    if (SHGetPathFromIDListW(selected, path)) {
        SetWindowTextW(pathEdit, (fs::path(path) / APP_NAME).c_str());
    }
    CoTaskMemFree(selected);
}

LRESULT CALLBACK windowProcedure(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
    switch (message) {
    case WM_CREATE: {
        checkBackgroundBrush = CreateSolidBrush(COLOR_CARD);

        pathEdit = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", getDefaultInstallDirectory().c_str(), WS_CHILD | ES_AUTOHSCROLL, 72, 300, 628, 42, window, reinterpret_cast<HMENU>(1001), nullptr, nullptr);
        setControlFont(pathEdit, bodyFont);
        browseButton = CreateWindowW(L"BUTTON", L"浏览", WS_CHILD | BS_OWNERDRAW, 714, 302, 88, 38, window, reinterpret_cast<HMENU>(1002), nullptr, nullptr);
        installButton = CreateWindowW(L"BUTTON", L"下一步", WS_CHILD | WS_VISIBLE | BS_OWNERDRAW, 650, 518, 152, 42, window, reinterpret_cast<HMENU>(1005), nullptr, nullptr);
        cancelButton = CreateWindowW(L"BUTTON", L"取消", WS_CHILD | WS_VISIBLE | BS_OWNERDRAW, 536, 518, 86, 42, window, reinterpret_cast<HMENU>(1006), nullptr, nullptr);
        backButton = CreateWindowW(L"BUTTON", L"上一步", WS_CHILD | BS_OWNERDRAW, 462, 518, 82, 42, window, reinterpret_cast<HMENU>(1009), nullptr, nullptr);
        desktopCheck = CreateWindowW(L"BUTTON", L"创建桌面快捷方式", WS_CHILD | BS_OWNERDRAW, 72, 368, 280, 30, window, reinterpret_cast<HMENU>(1003), nullptr, nullptr);
        launchCheck = CreateWindowW(L"BUTTON", L"安装完成后启动 ClassBroom", WS_CHILD | BS_OWNERDRAW, 72, 368, 340, 30, window, reinterpret_cast<HMENU>(1004), nullptr, nullptr);
        windowMinimizeButton = CreateWindowW(L"BUTTON", L"", WS_CHILD | WS_VISIBLE | BS_OWNERDRAW, 772, 0, 44, 40, window, reinterpret_cast<HMENU>(1007), nullptr, nullptr);
        windowCloseButton = CreateWindowW(L"BUTTON", L"", WS_CHILD | WS_VISIBLE | BS_OWNERDRAW, 816, 0, 44, 40, window, reinterpret_cast<HMENU>(1008), nullptr, nullptr);
        updateUiFonts();
        layoutControls();
        SetWindowSubclass(browseButton, buttonProcedure, 1, 0);
        SetWindowSubclass(installButton, buttonProcedure, 1, 0);
        SetWindowSubclass(cancelButton, buttonProcedure, 1, 0);
        SetWindowSubclass(backButton, buttonProcedure, 1, 0);
        SetWindowSubclass(windowMinimizeButton, buttonProcedure, 1, 0);
        SetWindowSubclass(windowCloseButton, buttonProcedure, 1, 0);
        SetWindowSubclass(pathEdit, pathEditProcedure, 1, 0);
        setGuidePage(true);
        return 0;
    }
    case WM_COMMAND:
        switch (LOWORD(wParam)) {
        case 1002: browseForDirectory(); return 0;
        case 1003:
        case 1004: {
            const bool checked = LOWORD(wParam) == 1003 ? desktopShortcutSelected : launchAfterInstall;
            if (LOWORD(wParam) == 1003) desktopShortcutSelected = !checked;
            else launchAfterInstall = !checked;
            HWND check = GetDlgItem(window, LOWORD(wParam));
            InvalidateRect(check, nullptr, FALSE);
            return 0;
        }
        case 1005:
            if (showingGuidePage) {
                setGuidePage(false);
            } else if (!installStarted) {
                setInstallingState();
            } else if (installSucceeded) {
                if (launchAfterInstall) {
                    ShellExecuteW(nullptr, L"open", (fs::path(installDirectory) / APP_EXE).c_str(), nullptr, installDirectory.c_str(), SW_SHOWNORMAL);
                }
                DestroyWindow(window);
            }
            return 0;
        case 1006:
            if (!installStarted || installSucceeded) DestroyWindow(window);
            return 0;
        case 1009:
            if (!installStarted && !installSucceeded) setGuidePage(true);
            return 0;
        case 1007:
            ShowWindow(window, SW_MINIMIZE);
            return 0;
        case 1008:
            if (!installStarted || installSucceeded) DestroyWindow(window);
            return 0;
        }
        break;
    case WM_CTLCOLORBTN: {
        HDC dc = reinterpret_cast<HDC>(wParam);
        SetBkMode(dc, TRANSPARENT);
        SetTextColor(dc, COLOR_INK);
        return reinterpret_cast<LRESULT>(checkBackgroundBrush);
    }
    case WM_DRAWITEM: {
        const auto* item = reinterpret_cast<const DRAWITEMSTRUCT*>(lParam);
        if (item->CtlID == 1003 || item->CtlID == 1004) {
            drawCheckBox(*item);
            return TRUE;
        }
        if (item->CtlID == 1002 || item->CtlID == 1005 || item->CtlID == 1006 || item->CtlID == 1007 || item->CtlID == 1008 || item->CtlID == 1009) {
            drawButton(*item);
            return TRUE;
        }
        break;
    }
    case WM_NCHITTEST: {
        const LRESULT hit = DefWindowProcW(window, message, wParam, lParam);
        if (hit != HTCLIENT) return hit;
        POINT point{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)};
        ScreenToClient(window, &point);
        RECT client{};
        GetClientRect(window, &client);
        if (point.y >= 0 && point.y < scaleForDpi(40) && point.x < client.right - scaleForDpi(88)) return HTCAPTION;
        return HTCLIENT;
    }
    case WM_DPICHANGED: {
        currentDpi = HIWORD(wParam);
        updateUiFonts();
        const auto* suggested = reinterpret_cast<const RECT*>(lParam);
        const int width = suggested->right - suggested->left;
        const int height = suggested->bottom - suggested->top;
        SetWindowPos(window, nullptr, suggested->left, suggested->top, width, height, SWP_NOZORDER | SWP_NOACTIVATE);
        HRGN roundRegion = CreateRoundRectRgn(0, 0, width + 1, height + 1, scaleForDpi(24), scaleForDpi(24));
        if (roundRegion && !SetWindowRgn(window, roundRegion, TRUE)) DeleteObject(roundRegion);
        layoutControls();
        InvalidateRect(window, nullptr, TRUE);
        return 0;
    }
    case WM_CLOSE:
        if (installStarted && !installSucceeded) return 0;
        DestroyWindow(window);
        return 0;
    case WM_INSTALL_PROGRESS:
        targetProgress = static_cast<int>(wParam);
        installStatus = wParam >= 96 ? L"正在创建快捷方式并完成设置..." : L"正在安装应用文件...";
        InvalidateRect(window, nullptr, FALSE);
        return 0;
    case WM_INSTALL_COMPLETE:
        if (installThread.joinable()) installThread.join();
        KillTimer(window, TIMER_PROGRESS);
        if (installSucceeded) {
            targetProgress = 100;
            displayedProgress = 100;
            installStatus = L"ClassBroom 已成功安装。";
            SetWindowTextW(installButton, L"完成并启动");
            EnableWindow(installButton, TRUE);
            ShowWindow(backButton, SW_HIDE);
            ShowWindow(cancelButton, SW_SHOW);
            ShowWindow(launchCheck, SW_SHOW);
            SetWindowTextW(cancelButton, L"关闭");
        } else {
            std::lock_guard<std::mutex> lock(errorMutex);
            installStatus = errorMessage;
            SetWindowTextW(installButton, L"重试安装");
            EnableWindow(installButton, TRUE);
            ShowWindow(backButton, SW_SHOW);
            ShowWindow(cancelButton, SW_SHOW);
            ShowWindow(pathEdit, SW_SHOW);
            ShowWindow(browseButton, SW_SHOW);
            ShowWindow(desktopCheck, SW_SHOW);
            showingGuidePage = false;
            installStarted = false;
        }
        InvalidateRect(window, nullptr, FALSE);
        return 0;
    case WM_TIMER:
        if (wParam == TIMER_PROGRESS) {
            const int difference = targetProgress - displayedProgress;
            if (difference != 0) {
                displayedProgress += difference > 0 ? (std::max)(1, difference / 7) : (std::min)(-1, difference / 7);
                InvalidateRect(window, nullptr, FALSE);
            }
            return 0;
        }
        break;
    case WM_ERASEBKGND:
        return 1;
    case WM_PAINT: {
        PAINTSTRUCT paint{};
        HDC dc = BeginPaint(window, &paint);
        RECT client{};
        GetClientRect(window, &client);
        HBRUSH background = CreateSolidBrush(UI_BACKGROUND);
        FillRect(dc, &client, background);
        DeleteObject(background);

        RECT header{0, 0, client.right, scaleForDpi(174)};
        HBRUSH headerBrush = CreateSolidBrush(COLOR_TEAL);
        FillRect(dc, &header, headerBrush);
        DeleteObject(headerBrush);

        if (smallApplicationIcon) {
            DrawIconEx(dc, scaleForDpi(18), scaleForDpi(9), smallApplicationIcon, scaleForDpi(22), scaleForDpi(22), 0, nullptr, DI_NORMAL);
        } else {
            RECT captionMark{scaleForDpi(18), scaleForDpi(9), scaleForDpi(40), scaleForDpi(31)};
            drawRoundedRectangle(dc, captionMark, COLOR_LIME, COLOR_LIME, scaleForDpi(7));
            drawText(dc, L"C", captionMark, smallFont, COLOR_TEAL_DARK, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }
        RECT captionTitle{scaleForDpi(50), 0, scaleForDpi(300), scaleForDpi(40)};
        drawText(dc, L"ClassBroom 安装程序", captionTitle, smallFont, COLOR_CARD, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

        RECT mark{scaleForDpi(46), scaleForDpi(40), scaleForDpi(104), scaleForDpi(98)};
        if (applicationIcon) {
            DrawIconEx(dc, mark.left + scaleForDpi(3), mark.top + scaleForDpi(3), applicationIcon, scaleForDpi(52), scaleForDpi(52), 0, nullptr, DI_NORMAL);
        } else {
            drawRoundedRectangle(dc, mark, COLOR_LIME, COLOR_LIME, scaleForDpi(16));
            drawText(dc, L"C", mark, titleFont, COLOR_TEAL_DARK, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }

        RECT eyebrow{scaleForDpi(120), scaleForDpi(42), scaleForDpi(440), scaleForDpi(60)};
        drawText(dc, L"课程与天气桌面助手", eyebrow, smallFont, COLOR_LIME, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        RECT title{scaleForDpi(118), scaleForDpi(58), client.right - scaleForDpi(40), scaleForDpi(108)};
        drawText(dc, L"ClassBroom", title, titleFont, COLOR_CARD, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
        RECT subtitle{scaleForDpi(52), scaleForDpi(119), client.right - scaleForDpi(48), scaleForDpi(151)};
        drawText(dc, L"课程、天气和日常安排，桌面一眼掌握", subtitle, bodyFont, RGB(218, 237, 232), DT_LEFT | DT_VCENTER | DT_SINGLELINE);

        RECT card{scaleForDpi(38), scaleForDpi(196), client.right - scaleForDpi(38), scaleForDpi(490)};
        drawRoundedRectangle(dc, card, COLOR_CARD, COLOR_LINE, scaleForDpi(18));
        if (showingGuidePage) {
            RECT section{scaleForDpi(72), scaleForDpi(216), scaleForDpi(400), scaleForDpi(246)};
            drawText(dc, L"安装前说明", section, buttonFont, COLOR_INK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
            RECT intro{scaleForDpi(72), scaleForDpi(250), client.right - scaleForDpi(72), scaleForDpi(285)};
            drawText(dc, L"ClassBroom 将课程表和天气信息放在桌面边缘，安装后即可快速查看。", intro, bodyFont, COLOR_MUTED, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

            const wchar_t* guideTitles[] = { L"维护课表", L"配置天气", L"快速打开" };
            const wchar_t* guideDetails[] = {
                L"在设置的“课表”页添加课程、时间和每周安排。",
                L"在设置的“天气”页选择服务商并配置所在地区。",
                L"安装后可从开始菜单启动，也可选择创建桌面快捷方式。"
            };
            for (int index = 0; index < 3; ++index) {
                const int top = 294 + index * 47;
                RECT marker{scaleForDpi(72), scaleForDpi(top + 6), scaleForDpi(98), scaleForDpi(top + 32)};
                drawRoundedRectangle(dc, marker, RGB(230, 243, 238), RGB(230, 243, 238), scaleForDpi(8));
                wchar_t number[2] = { static_cast<wchar_t>(L'1' + index), L'\0' };
                drawText(dc, number, marker, smallFont, COLOR_TEAL, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
                RECT titleRow{scaleForDpi(112), scaleForDpi(top), scaleForDpi(270), scaleForDpi(top + 20)};
                RECT detailRow{scaleForDpi(112), scaleForDpi(top + 19), client.right - scaleForDpi(72), scaleForDpi(top + 42)};
                drawText(dc, guideTitles[index], titleRow, smallFont, COLOR_INK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
                drawText(dc, guideDetails[index], detailRow, smallFont, COLOR_MUTED, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
            }
            RECT permission{scaleForDpi(72), scaleForDpi(438), client.right - scaleForDpi(72), scaleForDpi(475)};
            drawRoundedRectangle(dc, permission, RGB(239, 246, 243), RGB(239, 246, 243), scaleForDpi(8));
            drawText(dc, L"安装需要管理员权限，用于写入默认目录和创建快捷方式。", permission, smallFont, COLOR_TEAL_DARK, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        } else {
            RECT section{scaleForDpi(72), scaleForDpi(216), scaleForDpi(400), scaleForDpi(246)};
            drawText(dc, L"安装选项", section, buttonFont, COLOR_INK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
            RECT pathLabel{scaleForDpi(72), scaleForDpi(263), scaleForDpi(350), scaleForDpi(286)};
            drawText(dc, L"安装位置", pathLabel, smallFont, COLOR_MUTED, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

            if (installStarted || installSucceeded) {
                RECT status{scaleForDpi(72), scaleForDpi(416), client.right - scaleForDpi(72), scaleForDpi(442)};
                drawText(dc, installStatus.c_str(), status, bodyFont, installSucceeded ? COLOR_TEAL : COLOR_MUTED, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
                RECT track{scaleForDpi(72), scaleForDpi(454), client.right - scaleForDpi(72), scaleForDpi(462)};
                drawRoundedRectangle(dc, track, RGB(232, 240, 237), RGB(232, 240, 237), scaleForDpi(8));
                RECT progress = track;
                progress.right = progress.left + (progress.right - progress.left) * displayedProgress / 100;
                if (progress.right > progress.left) drawRoundedRectangle(dc, progress, COLOR_TEAL, COLOR_TEAL, scaleForDpi(8));
            } else {
                const std::wstring versionText = L"安装版本  v" + applicationVersion;
                RECT version{scaleForDpi(72), scaleForDpi(409), client.right - scaleForDpi(72), scaleForDpi(431)};
                RECT permission{scaleForDpi(72), scaleForDpi(432), client.right - scaleForDpi(72), scaleForDpi(454)};
                RECT shortcut{scaleForDpi(72), scaleForDpi(455), client.right - scaleForDpi(72), scaleForDpi(478)};
                drawText(dc, versionText.c_str(), version, smallFont, COLOR_MUTED, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
                drawText(dc, L"此安装程序需要管理员权限。", permission, smallFont, COLOR_TEAL_DARK, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
                drawText(dc, errorMessage.empty() ? installStatus.c_str() : errorMessage.c_str(), shortcut, smallFont,
                    errorMessage.empty() ? COLOR_MUTED : RGB(166, 55, 48), DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
            }
        }

        RECT footerLine{scaleForDpi(38), scaleForDpi(500), client.right - scaleForDpi(38), scaleForDpi(501)};
        HBRUSH lineBrush = CreateSolidBrush(COLOR_LINE);
        FillRect(dc, &footerLine, lineBrush);
        DeleteObject(lineBrush);
        EndPaint(window, &paint);
        return 0;
    }
    case WM_DESTROY:
        KillTimer(window, TIMER_PROGRESS);
        if (bodyFont) DeleteObject(bodyFont);
        if (titleFont) DeleteObject(titleFont);
        if (smallFont) DeleteObject(smallFont);
        if (buttonFont) DeleteObject(buttonFont);
        if (checkBackgroundBrush) DeleteObject(checkBackgroundBrush);
        if (applicationIcon) DestroyIcon(applicationIcon);
        if (smallApplicationIcon) DestroyIcon(smallApplicationIcon);
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(window, message, wParam, lParam);
}

int runInstaller(HINSTANCE instance) {
    try {
        std::ifstream package(getModulePath(), std::ios::binary);
        applicationVersion = utf8ToWide(readPackageInfo(package).version);
    } catch (const std::exception&) {
        MessageBoxW(nullptr, L"未找到有效的安装数据。请运行完整的 ClassBroom-Setup 安装包，不要运行临时安装器文件。", L"ClassBroom 安装程序", MB_OK | MB_ICONERROR);
        return 1;
    }
    loadPackageIcons();
    currentDpi = 96;
    WNDCLASSEXW windowClass{sizeof(windowClass)};
    windowClass.lpfnWndProc = windowProcedure;
    windowClass.hInstance = instance;
    windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    windowClass.lpszClassName = WINDOW_CLASS;
    windowClass.hIcon = applicationIcon ? applicationIcon : LoadIconW(nullptr, IDI_APPLICATION);
    windowClass.hIconSm = smallApplicationIcon ? smallApplicationIcon : windowClass.hIcon;
    if (!RegisterClassExW(&windowClass)) return 1;
    windowHandle = CreateWindowExW(WS_EX_APPWINDOW | WS_EX_WINDOWEDGE, WINDOW_CLASS, L"安装 ClassBroom", WS_POPUP | WS_SYSMENU | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, 860, 620, nullptr, nullptr, instance, nullptr);
    if (!windowHandle) return 1;
    currentDpi = GetDpiForWindow(windowHandle);
    if (currentDpi == 0) currentDpi = 96;
    updateUiFonts();
    layoutControls();
    installDirectory = getDefaultInstallDirectory();
    const int width = scaleForDpi(860);
    const int height = scaleForDpi(620);
    SetWindowPos(windowHandle, nullptr, (GetSystemMetrics(SM_CXSCREEN) - width) / 2, (GetSystemMetrics(SM_CYSCREEN) - height) / 2, width, height, SWP_NOZORDER | SWP_SHOWWINDOW);
    HRGN roundRegion = CreateRoundRectRgn(0, 0, width + 1, height + 1, scaleForDpi(24), scaleForDpi(24));
    if (roundRegion && !SetWindowRgn(windowHandle, roundRegion, TRUE)) DeleteObject(roundRegion);
    if (applicationIcon) SendMessageW(windowHandle, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(applicationIcon));
    if (smallApplicationIcon) SendMessageW(windowHandle, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(smallApplicationIcon));
    if (!AnimateWindow(windowHandle, 220, AW_ACTIVATE | AW_SLIDE | AW_VER_NEGATIVE)) ShowWindow(windowHandle, SW_SHOW);
    UpdateWindow(windowHandle);
    MSG message{};
    while (GetMessageW(&message, nullptr, 0, 0) > 0) {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return static_cast<int>(message.wParam);
}

}

#if defined(CLASSBROOM_PACKER)
int wmain(int argumentCount, wchar_t* arguments[]) {
    try {
        if (argumentCount < 6 || std::wstring(arguments[1]) != L"--pack") {
            std::cerr << "Invalid packer arguments.\n";
            return 2;
        }
        buildPackage(arguments[2], arguments[3], wideToUtf8(arguments[4]), arguments[5]);
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
#else
int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int) {
    if (!SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) SetProcessDPIAware();
    OleInitialize(nullptr);
    int argumentCount = 0;
    LPWSTR* arguments = CommandLineToArgvW(GetCommandLineW(), &argumentCount);
    if (!arguments) return 1;
    int result = 0;
    try {
        if (argumentCount >= 6 && std::wstring(arguments[1]) == L"--pack") {
            buildPackage(arguments[2], arguments[3], wideToUtf8(arguments[4]), arguments[5]);
        } else if (argumentCount >= 2 && std::wstring(arguments[1]) == L"--uninstall") {
            uninstallApplication(argumentCount >= 3 && std::wstring(arguments[2]) == L"--quiet");
        } else {
            result = runInstaller(instance);
        }
    } catch (const std::exception& error) {
        const int size = MultiByteToWideChar(CP_UTF8, 0, error.what(), -1, nullptr, 0);
        std::wstring message(size > 0 ? size : 0, L'\0');
        if (size > 0) {
            MultiByteToWideChar(CP_UTF8, 0, error.what(), -1, message.data(), size);
            message.resize(size - 1);
        }
        MessageBoxW(nullptr, message.empty() ? L"安装程序遇到未知错误。" : message.c_str(), L"ClassBroom 安装程序", MB_OK | MB_ICONERROR);
        result = 1;
    }
    LocalFree(arguments);
    OleUninitialize();
    return result;
}
#endif