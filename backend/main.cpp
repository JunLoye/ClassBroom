#include <iostream>
#include <string>
#include <vector>
#include <iterator>
#include <cstdio>
#include <windows.h>
#include <shellapi.h>
#include <winhttp.h>
#include <wincrypt.h>

#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "crypt32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "shell32.lib")

#pragma comment(linker, "/SUBSYSTEM:WINDOWS")
#pragma comment(linker, "/ENTRY:mainCRTStartup")

std::wstring StringToWString(const std::string& str) {
    if (str.empty()) return std::wstring();
    int size_needed = MultiByteToWideChar(CP_UTF8, 0, &str[0], (int)str.size(), NULL, 0);
    std::wstring wstrTo(size_needed, 0);
    MultiByteToWideChar(CP_UTF8, 0, &str[0], (int)str.size(), &wstrTo[0], size_needed);
    return wstrTo;
}

std::string HttpGet(const std::wstring& host, const std::wstring& path, const std::wstring& apiKey) {
    HINTERNET hSession = WinHttpOpen(L"ClassBroom/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!hSession) return "";
    
    WinHttpSetTimeouts(hSession, 2000, 2000, 2000, 2000);

    HINTERNET hConnect = WinHttpConnect(hSession, host.c_str(), INTERNET_DEFAULT_HTTPS_PORT, 0);
    if (!hConnect) { WinHttpCloseHandle(hSession); return ""; }
    
    HINTERNET hRequest = WinHttpOpenRequest(hConnect, L"GET", path.c_str(), nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE);
    if (!hRequest) { WinHttpCloseHandle(hConnect); WinHttpCloseHandle(hSession); return ""; }

    std::wstring headers = L"";
    if (apiKey.find(L'.') != std::wstring::npos) {
        headers = L"Authorization: Bearer " + apiKey + L"\r\n";
    } else {
        headers = L"X-QW-Api-Key: " + apiKey + L"\r\n";
    }
    WinHttpAddRequestHeaders(hRequest, headers.c_str(), -1L, WINHTTP_ADDREQ_FLAG_ADD);

    std::string response;
    if (WinHttpSendRequest(hRequest, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) &&
        WinHttpReceiveResponse(hRequest, nullptr)) {
        DWORD size = 0;
        do {
            if (!WinHttpQueryDataAvailable(hRequest, &size) || size == 0) break;
            std::string buffer(size, 0);
            DWORD downloaded = 0;
            if (WinHttpReadData(hRequest, &buffer[0], size, &downloaded)) response.append(buffer.data(), downloaded);
            else break;
        } while (size > 0);
    }
    WinHttpCloseHandle(hRequest); WinHttpCloseHandle(hConnect); WinHttpCloseHandle(hSession);
    return response;
}

std::string ExtractValue(const std::string& json, const std::string& key) {
    std::string searchKey = "\"" + key + "\":\"";
    size_t pos = json.find(searchKey);
    if (pos == std::string::npos) return "";
    pos += searchKey.length();
    size_t end = json.find('"', pos);
    if (end == std::string::npos) return "";
    return json.substr(pos, end - pos);
}

std::string Base64Encode(const BYTE* data, DWORD size) {
    DWORD outLen = 0;
    if (!CryptBinaryToStringA(data, size, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, nullptr, &outLen)) return "";
    std::string out(outLen, '\0');
    if (!CryptBinaryToStringA(data, size, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, &out[0], &outLen)) return "";
    if (!out.empty() && out.back() == '\0') out.pop_back();
    return out;
}

bool Base64Decode(const std::string& text, std::string& out) {
    DWORD outLen = 0;
    if (!CryptStringToBinaryA(text.c_str(), (DWORD)text.size(), CRYPT_STRING_BASE64, nullptr, &outLen, nullptr, nullptr)) return false;
    out.assign(outLen, '\0');
    if (!CryptStringToBinaryA(text.c_str(), (DWORD)text.size(), CRYPT_STRING_BASE64, (BYTE*)&out[0], &outLen, nullptr, nullptr)) return false;
    out.resize(outLen);
    return true;
}

std::string DpapiProtect(const std::string& plain) {
    DATA_BLOB in = { (DWORD)plain.size(), (BYTE*)plain.data() };
    DATA_BLOB out = { 0, nullptr };
    if (!CryptProtectData(&in, L"ClassBroom", nullptr, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out)) return "";
    std::string encoded = Base64Encode(out.pbData, out.cbData);
    LocalFree(out.pbData);
    return encoded;
}

std::string DpapiUnprotect(const std::string& encoded) {
    std::string raw;
    if (!Base64Decode(encoded, raw) || raw.empty()) return "";
    DATA_BLOB in = { (DWORD)raw.size(), (BYTE*)raw.data() };
    DATA_BLOB out = { 0, nullptr };
    if (!CryptUnprotectData(&in, nullptr, nullptr, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out)) return "";
    std::string plain((char*)out.pbData, out.cbData);
    LocalFree(out.pbData);
    return plain;
}

std::string JsonEscape(const std::string& text) {
    std::string out;
    out.reserve(text.size() + 16);
    for (unsigned char c : text) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    sprintf_s(buf, "\\u%04x", c);
                    out += buf;
                } else {
                    out += (char)c;
                }
        }
    }
    return out;
}

int RunCrypto(const std::string& mode) {
    std::string input((std::istreambuf_iterator<char>(std::cin)), std::istreambuf_iterator<char>());
    while (!input.empty() && (input.back() == '\n' || input.back() == '\r')) input.pop_back();
    if (input.empty()) {
        std::cout << R"({"error":"输入为空"})" << std::endl;
        return 0;
    }
    if (mode == "encrypt") {
        std::string cipher = DpapiProtect(input);
        if (cipher.empty()) std::cout << R"({"error":"加密失败"})" << std::endl;
        else std::cout << "{\"data\":\"" << JsonEscape(cipher) << "\"}" << std::endl;
    } else if (mode == "decrypt") {
        std::string plain = DpapiUnprotect(input);
        if (plain.empty()) std::cout << R"({"error":"解密失败"})" << std::endl;
        else std::cout << "{\"data\":\"" << JsonEscape(plain) << "\"}" << std::endl;
    } else {
        std::cout << R"({"error":"未知模式"})" << std::endl;
    }
    return 0;
}

int RunRegistry(const std::string& mode) {
    const wchar_t* keyPath = L"Software\\ClassBroom";
    const wchar_t* valueName = L"ConfigData";
    if (mode == "registry-read") {
        HKEY key = nullptr;
        if (RegOpenKeyExW(HKEY_CURRENT_USER, keyPath, 0, KEY_QUERY_VALUE, &key) != ERROR_SUCCESS) {
            std::cout << R"({"error":"注册表键不存在"})" << std::endl;
            return 0;
        }
        DWORD type = 0;
        DWORD size = 0;
        LONG result = RegQueryValueExW(key, valueName, nullptr, &type, nullptr, &size);
        if (result != ERROR_SUCCESS || type != REG_SZ || size == 0) {
            RegCloseKey(key);
            std::cout << R"({"error":"注册表值不存在或类型无效"})" << std::endl;
            return 0;
        }
        std::wstring value(size / sizeof(wchar_t) + 1, L'\0');
        result = RegQueryValueExW(key, valueName, nullptr, &type, reinterpret_cast<BYTE*>(value.data()), &size);
        RegCloseKey(key);
        if (result != ERROR_SUCCESS) {
            std::cout << R"({"error":"读取注册表失败"})" << std::endl;
            return 0;
        }
        while (!value.empty() && value.back() == L'\0') value.pop_back();
        const std::string utf8 = [&]() {
            if (value.empty()) return std::string();
            int bytes = WideCharToMultiByte(CP_UTF8, 0, value.c_str(), -1, nullptr, 0, nullptr, nullptr);
            if (bytes <= 0) return std::string();
            std::string output(bytes - 1, '\0');
            WideCharToMultiByte(CP_UTF8, 0, value.c_str(), -1, output.data(), bytes - 1, nullptr, nullptr);
            return output;
        }();
        if (utf8.empty()) std::cout << R"({"error":"读取注册表数据为空"})" << std::endl;
        else std::cout << "{\"data\":" << "\"" << JsonEscape(utf8) << "\"}" << std::endl;
        return 0;
    }

    std::string input((std::istreambuf_iterator<char>(std::cin)), std::istreambuf_iterator<char>());
    while (!input.empty() && (input.back() == '\n' || input.back() == '\r')) input.pop_back();
    if (mode != "registry-write" || input.empty()) {
        std::cout << R"({"error":"注册表写入参数无效"})" << std::endl;
        return 0;
    }
    HKEY key = nullptr;
    LONG result = RegCreateKeyExW(HKEY_CURRENT_USER, keyPath, 0, nullptr, 0, KEY_SET_VALUE, nullptr, &key, nullptr);
    if (result != ERROR_SUCCESS) {
        std::cout << "{\"error\":" << "\"创建注册表键失败（错误 " << result << "）\"}" << std::endl;
        return 0;
    }
    std::wstring value = StringToWString(input);
    result = RegSetValueExW(key, valueName, 0, REG_SZ, reinterpret_cast<const BYTE*>(value.c_str()), static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
    RegCloseKey(key);
    if (result != ERROR_SUCCESS) {
        std::cout << "{\"error\":" << "\"写入注册表值失败（错误 " << result << "）\"}" << std::endl;
        return 0;
    }
    std::cout << R"({"data":"ok"})" << std::endl;
    return 0;
}

int RunElevate() {
    wchar_t exePath[MAX_PATH] = { 0 };
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    std::wstring args = GetCommandLineW();
    size_t first = args.find(L' ');
    std::wstring extra = first == std::wstring::npos ? L"" : args.substr(first);
    std::wstring file(exePath);
    size_t slash = file.find_last_of(L"\\");
    std::wstring launch = slash == std::wstring::npos ? file : file.substr(0, slash + 1) + L"classbroom-win_x64.exe";
    std::wstring params = L"--neu-elevated" + extra;

    SHELLEXECUTEINFOW info = { 0 };
    info.cbSize = sizeof(info);
    info.fMask = SEE_MASK_NOCLOSEPROCESS;
    info.lpVerb = L"runas";
    info.lpFile = launch.c_str();
    info.lpParameters = params.c_str();
    info.nShow = SW_SHOWNORMAL;
    if (ShellExecuteExW(&info)) {
        std::cout << R"({"data":"elevated"})" << std::endl;
    } else {
        std::cout << R"({"error":"提权被取消或失败"})" << std::endl;
    }
    return 0;
}

int main(int argc, char* argv[]) {
    try {
        if (argc >= 2) {
            std::string command = argv[1];
            if (command == "encrypt" || command == "decrypt") return RunCrypto(command);
            if (command == "registry-read" || command == "registry-write") return RunRegistry(command);
            if (command == "elevate") return RunElevate();
        }

        if (argc < 4) {
            std::cout << R"({"error":"参数不足"})" << std::endl;
            return 0;
        }

        std::string apiKey = argv[1];
        std::string location = argv[2];
        std::string apiHost = argv[3];

        size_t commaPos = location.find(',');
        std::string lon = (commaPos != std::string::npos) ? location.substr(0, commaPos) : "116.41";
        std::string lat = (commaPos != std::string::npos) ? location.substr(commaPos + 1) : "39.92";

        std::wstring host = StringToWString(apiHost);
        std::wstring wApiKey = StringToWString(apiKey);

        std::wstring weatherPath = L"/weather/v1/current/" + StringToWString(lat) + L"/" + StringToWString(lon);
        std::string weatherJson = HttpGet(host, weatherPath, wApiKey);
        
        if (weatherJson.empty() || weatherJson.find("\"code\"") != std::string::npos) {
             std::cout << R"({"error":"网络或认证失败"})" << std::endl;
             return 0;
        }

        std::string temp = "--°", text = "未知";
        std::string t = ExtractValue(weatherJson, "value");
        std::string tx = ExtractValue(weatherJson, "text");
        if (!t.empty()) temp = t.substr(0, t.find('.')) + "°";
        if (!tx.empty()) text = tx;

        std::string json = R"({"weather":{"temp":")" + temp + R"(","desc":")" + text + R"("},"warning":{"hasWarning":false,"event":""}})";
        std::cout << json << std::endl;
        
    } catch (...) {
        std::cout << R"({"error":"后端崩溃"})" << std::endl;
    }
    return 0;
}
