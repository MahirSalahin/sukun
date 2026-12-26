#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <winsock2.h>
#include <ws2tcpip.h>
#include <shellapi.h>
#include <shlobj.h>
#include <wincrypt.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WM_TRAYICON       (WM_APP + 10)
#define WM_OPEN_STUDIO    (WM_APP + 11)
#define ID_TRAY_OPEN      1001
#define ID_TRAY_NEXT      1002
#define ID_TRAY_SAVER     1003
#define ID_TRAY_STARTUP   1004
#define ID_TRAY_EXIT      1005
#define TIMER_MAIN_LOOP   1
#define TIMER_ICON_STAMP  2
#define SERVER_PORT       47831

static HWND g_hwnd = NULL;
static HICON g_hIconBig = NULL;
static HICON g_hIconSmall = NULL;
static NOTIFYICONDATAW g_nid;
static wchar_t g_appDir[MAX_PATH];
static wchar_t g_cacheDir[MAX_PATH];
static wchar_t g_exePath[MAX_PATH];

static volatile LONG g_idleThresholdSec = 300;
static volatile LONG g_schedMode = 2;       /* 0 = manual, 1 = interval, 2 = daily clock time */
static volatile LONG g_intervalSec = 3600;
static volatile LONG g_dailyHour = 6;
static volatile LONG g_dailyMin = 0;
static volatile LONG g_pendingCmd = 0;      /* 1 = NEXT, 2 = SAVER */
static volatile LONG g_bufferSlot = 0;
static volatile DWORD g_lastPollTick = 0;
static DWORD g_lastRotateTick = 0;
static int g_lastDailyStamp = -1;
static int g_iconStampTries = 0;
static HANDLE g_ssProcess = NULL;
static BOOL g_idleFired = FALSE;

static const char *MANIFEST_JSON =
"{\n"
"  \"name\": \"Sukun\",\n"
"  \"short_name\": \"Sukun\",\n"
"  \"start_url\": \"/\",\n"
"  \"display\": \"standalone\",\n"
"  \"background_color\": \"#0a0c10\",\n"
"  \"theme_color\": \"#0a0c10\",\n"
"  \"icons\": [\n"
"    { \"src\": \"/icon-256.png\", \"sizes\": \"256x256\", \"type\": \"image/png\" },\n"
"    { \"src\": \"/favicon.ico\", \"sizes\": \"64x64 32x32 16x16\", \"type\": \"image/x-icon\" }\n"
"  ]\n"
"}\n";

static const char *BRIDGE_JS =
"(function(){\n"
"  'use strict';\n"
"  var params = new URLSearchParams(window.location.search);\n"
"  var isAutoRotate = params.get('autorotate') === '1';\n"
"  var isKioskSaver = params.get('screensaver') === '1';\n"
"  if (isKioskSaver) {\n"
"    window.addEventListener('load', function(){\n"
"      var btn = document.getElementById('openSaverBtn');\n"
"      if (btn) btn.click();\n"
"      var anchor = null;\n"
"      function quitSaver() { try { fetch('/api/close-saver', {method:'POST'}); } catch(e){} try { window.close(); } catch(e){} }\n"
"      window.addEventListener('keydown', quitSaver);\n"
"      window.addEventListener('mousedown', quitSaver);\n"
"      window.addEventListener('mousemove', function(e){\n"
"        if (!anchor) { anchor = {x:e.clientX, y:e.clientY}; return; }\n"
"        if (Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y) > 10) quitSaver();\n"
"      });\n"
"    });\n"
"    return;\n"
"  }\n"
"  var syncTimer = null;\n"
"  var isCapturing = false;\n"
"  function computeScheduleFields(st) {\n"
"    var sched = st.schedule || 'morning';\n"
"    var smode = 2, intSec = 3600, dH = 6, dM = 0;\n"
"    if (sched === 'manual') { smode = 0; }\n"
"    else if (sched === 'hourly') { smode = 1; intSec = 3600; }\n"
"    else if (sched === 'four_hours') { smode = 1; intSec = 14400; }\n"
"    else if (sched === 'custom') {\n"
"      smode = 1;\n"
"      var val = Math.max(1, Number(st.customIntervalVal) || 30);\n"
"      var u = st.customIntervalUnit || 'min';\n"
"      var mult = (u === 'sec') ? 1 : (u === 'hr') ? 3600 : (u === 'day') ? 86400 : 60;\n"
"      intSec = val * mult;\n"
"    } else {\n"
"      smode = 2;\n"
"      var parts = String(st.dailyTime || '06:00').split(':');\n"
"      dH = parseInt(parts[0], 10); if (isNaN(dH)) dH = 6;\n"
"      dM = parseInt(parts[1], 10); if (isNaN(dM)) dM = 0;\n"
"    }\n"
"    return [smode, intSec, dH, dM];\n"
"  }\n"
"  function pushSyncToWindows() {\n"
"    if (isCapturing) return;\n"
"    isCapturing = true;\n"
"    try {\n"
"      var raw = localStorage.getItem('sukun_mvp_state_v3');\n"
"      var st = raw ? JSON.parse(raw) : { previewSurface:'desktop', idleMinutes:5, schedule:'morning', surfaces:{desktop:true,lockScreen:true,startup:true} };\n"
"      var mainCanvas = document.getElementById('mainCanvas');\n"
"      if (!mainCanvas) { isCapturing = false; return; }\n"
"      var origSurf = st.previewSurface || 'desktop';\n"
"      var deskBtn = document.getElementById('surfDesktopBtn');\n"
"      var lockBtn = document.getElementById('surfLockBtn');\n"
"      if (origSurf !== 'desktop' && deskBtn) deskBtn.click();\n"
"      var deskData = mainCanvas.toDataURL('image/png').split(',')[1] || '';\n"
"      if (lockBtn) lockBtn.click();\n"
"      var lockData = mainCanvas.toDataURL('image/png').split(',')[1] || '';\n"
"      if (origSurf === 'desktop' && deskBtn) deskBtn.click();\n"
"      var surf = st.surfaces || {desktop:true, lockScreen:true, startup:true};\n"
"      var idleSec = Math.round((Number(st.idleMinutes) || 0) * 60);\n"
"      var sf = computeScheduleFields(st);\n"
"      var header = [surf.desktop ? 1 : 0, surf.lockScreen ? 1 : 0, surf.startup ? 1 : 0, idleSec, sf[0], sf[1], sf[2], sf[3]].join('|');\n"
"      fetch('/api/sync', { method: 'POST', body: header + '\\n' + deskData + '\\n' + lockData }).catch(function(){});\n"
"    } catch (err) {}\n"
"    isCapturing = false;\n"
"  }\n"
"  function scheduleSync(delay) {\n"
"    if (isCapturing) return;\n"
"    if (syncTimer) clearTimeout(syncTimer);\n"
"    syncTimer = setTimeout(pushSyncToWindows, delay || 340);\n"
"  }\n"
"  function shouldIgnoreTarget(el) {\n"
"    if (!el) return true;\n"
"    var id = el.id || '';\n"
"    return (id === 'surfDesktopBtn' || id === 'surfLockBtn' || id === 'osChromeToggle' || id === 'ayahSearchInput' || id === 'clearSearchBtn' || id === 'exportPngBtn');\n"
"  }\n"
"  window.addEventListener('load', function(){\n"
"    if (isAutoRotate) {\n"
"      var runRotate = function() {\n"
"        var nb = document.getElementById('nextVerseBtn');\n"
"        if (nb) nb.click();\n"
"        setTimeout(function(){ pushSyncToWindows(); setTimeout(function(){ try{window.close();}catch(e){} }, 900); }, 350);\n"
"      };\n"
"      if (document.fonts && document.fonts.ready) document.fonts.ready.then(runRotate);\n"
"      else setTimeout(runRotate, 500);\n"
"      return;\n"
"    }\n"
"    if (document.fonts && document.fonts.ready) {\n"
"      document.fonts.ready.then(function(){ scheduleSync(480); });\n"
"    } else {\n"
"      scheduleSync(700);\n"
"    }\n"
"    document.body.addEventListener('click', function(e){\n"
"      if (shouldIgnoreTarget(e.target)) return;\n"
"      scheduleSync(300);\n"
"    });\n"
"    document.body.addEventListener('change', function(e){\n"
"      if (shouldIgnoreTarget(e.target)) return;\n"
"      scheduleSync(300);\n"
"    });\n"
"    document.body.addEventListener('input', function(e){\n"
"      if (shouldIgnoreTarget(e.target)) return;\n"
"      if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.id === 'customRefInput')) return;\n"
"      scheduleSync(380);\n"
"    });\n"
"    setInterval(function(){\n"
"      fetch('/api/poll').then(function(r){ return r.text(); }).then(function(cmd){\n"
"        if (cmd === 'NEXT') {\n"
"          var nb = document.getElementById('nextVerseBtn');\n"
"          if (nb) { nb.click(); scheduleSync(260); }\n"
"        } else if (cmd === 'SAVER') {\n"
"          var sb = document.getElementById('openSaverBtn');\n"
"          if (sb) sb.click();\n"
"        }\n"
"      }).catch(function(){});\n"
"    }, 1500);\n"
"  });\n"
"})();\n";

static BOOL is_startup_enabled(void) {
    HKEY hKey;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_READ, &hKey) != ERROR_SUCCESS)
        return FALSE;
    DWORD type = 0, size = 0;
    LONG res = RegQueryValueExW(hKey, L"Sukun", NULL, &type, NULL, &size);
    RegCloseKey(hKey);
    return (res == ERROR_SUCCESS && size > 0);
}

static void set_startup_enabled(BOOL enable) {
    HKEY hKey;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, NULL, 0, KEY_SET_VALUE, NULL, &hKey, NULL) != ERROR_SUCCESS)
        return;
    if (enable) {
        wchar_t cmd[MAX_PATH + 32];
        _snwprintf(cmd, MAX_PATH + 31, L"\"%s\" --tray", g_exePath);
        cmd[MAX_PATH + 31] = 0;
        RegSetValueExW(hKey, L"Sukun", 0, REG_SZ, (const BYTE *)cmd, (DWORD)((wcslen(cmd) + 1) * sizeof(wchar_t)));
    } else {
        RegDeleteValueW(hKey, L"Sukun");
    }
    RegCloseKey(hKey);
}

/* Stamp Mark 3 icon directly onto any visible Sukun app window so Windows taskbar never shows generic internet icon */
static BOOL CALLBACK stamp_sukun_window_icon_cb(HWND hwnd, LPARAM lParam) {
    (void)lParam;
    if (!IsWindowVisible(hwnd)) return TRUE;
    wchar_t title[128];
    if (GetWindowTextW(hwnd, title, 127) > 0) {
        if (wcscmp(title, L"Sukun") == 0 || wcsncmp(title, L"Sukun ", 6) == 0) {
            if (g_hIconBig) SendMessageW(hwnd, WM_SETICON, ICON_BIG, (LPARAM)g_hIconBig);
            if (g_hIconSmall) SendMessageW(hwnd, WM_SETICON, ICON_SMALL, (LPARAM)g_hIconSmall);
        }
    }
    return TRUE;
}

static BOOL find_edge_path(wchar_t *outPath) {
    const wchar_t *candidates[] = {
        L"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        L"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        NULL
    };
    for (int i = 0; candidates[i]; i++) {
        if (GetFileAttributesW(candidates[i]) != INVALID_FILE_ATTRIBUTES) {
            wcsncpy(outPath, candidates[i], MAX_PATH - 1);
            outPath[MAX_PATH - 1] = 0;
            return TRUE;
        }
    }
    return FALSE;
}

static void open_studio_window(void) {
    wchar_t edge[MAX_PATH];
    if (find_edge_path(edge)) {
        wchar_t profileDir[MAX_PATH];
        _snwprintf(profileDir, MAX_PATH - 1, L"%s\\studio_profile", g_cacheDir);
        CreateDirectoryW(profileDir, NULL);

        wchar_t cmdLine[1024];
        _snwprintf(cmdLine, 1023,
            L"\"%s\" --app=\"http://127.0.0.1:%d/\" --window-size=1260,820 --user-data-dir=\"%s\" --no-first-run --no-default-browser-check",
            edge, SERVER_PORT, profileDir);
        cmdLine[1023] = 0;

        STARTUPINFOW si;
        PROCESS_INFORMATION pi;
        ZeroMemory(&si, sizeof(si));
        si.cb = sizeof(si);
        ZeroMemory(&pi, sizeof(pi));
        if (CreateProcessW(edge, cmdLine, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            g_iconStampTries = 10;
            SetTimer(g_hwnd, TIMER_ICON_STAMP, 350, NULL);
            return;
        }
    }
    wchar_t url[128];
    _snwprintf(url, 127, L"http://127.0.0.1:%d/", SERVER_PORT);
    ShellExecuteW(NULL, L"open", url, NULL, NULL, SW_SHOWNORMAL);
}

static DWORD WINAPI headless_rotate_thread(LPVOID unused) {
    (void)unused;
    wchar_t edge[MAX_PATH];
    if (!find_edge_path(edge)) return 0;

    wchar_t profileDir[MAX_PATH];
    _snwprintf(profileDir, MAX_PATH - 1, L"%s\\studio_profile", g_cacheDir);
    CreateDirectoryW(profileDir, NULL);

    wchar_t cmdLine[1024];
    _snwprintf(cmdLine, 1023,
        L"\"%s\" --headless=new --disable-gpu --user-data-dir=\"%s\" \"http://127.0.0.1:%d/?autorotate=1\"",
        edge, profileDir, SERVER_PORT);
    cmdLine[1023] = 0;

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));
    if (CreateProcessW(edge, cmdLine, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        if (WaitForSingleObject(pi.hProcess, 8000) == WAIT_TIMEOUT) {
            TerminateProcess(pi.hProcess, 0);
        }
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
    }
    return 0;
}

static void trigger_next_reflection(void) {
    g_lastRotateTick = GetTickCount();
    if (GetTickCount() - g_lastPollTick < 4000) {
        InterlockedExchange(&g_pendingCmd, 1);
    } else {
        HANDLE ht = CreateThread(NULL, 0, headless_rotate_thread, NULL, 0, NULL);
        if (ht) CloseHandle(ht);
    }
}

static void close_kiosk_screensaver(void) {
    if (g_ssProcess) {
        TerminateProcess(g_ssProcess, 0);
        CloseHandle(g_ssProcess);
        g_ssProcess = NULL;
    }
}

static void launch_kiosk_screensaver(void) {
    if (g_ssProcess) {
        DWORD code = 0;
        if (GetExitCodeProcess(g_ssProcess, &code) && code == STILL_ACTIVE)
            return;
        CloseHandle(g_ssProcess);
        g_ssProcess = NULL;
    }
    wchar_t edge[MAX_PATH];
    if (!find_edge_path(edge)) return;

    wchar_t ssProfile[MAX_PATH];
    _snwprintf(ssProfile, MAX_PATH - 1, L"%s\\saver_profile", g_cacheDir);
    CreateDirectoryW(ssProfile, NULL);

    wchar_t cmdLine[1024];
    _snwprintf(cmdLine, 1023,
        L"\"%s\" --kiosk \"http://127.0.0.1:%d/?screensaver=1\" --edge-kiosk-type=fullscreen --user-data-dir=\"%s\" --no-first-run",
        edge, SERVER_PORT, ssProfile);
    cmdLine[1023] = 0;

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));
    if (CreateProcessW(edge, cmdLine, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
        CloseHandle(pi.hThread);
        g_ssProcess = pi.hProcess;
    }
}

static BOOL write_base64_png(const char *b64, DWORD b64Len, const wchar_t *outPath) {
    if (!b64 || b64Len < 16) return FALSE;
    DWORD binLen = 0;
    if (!CryptStringToBinaryA(b64, b64Len, CRYPT_STRING_BASE64, NULL, &binLen, NULL, NULL) || binLen == 0)
        return FALSE;
    BYTE *buf = (BYTE *)malloc(binLen);
    if (!buf) return FALSE;
    BOOL ok = FALSE;
    if (CryptStringToBinaryA(b64, b64Len, CRYPT_STRING_BASE64, buf, &binLen, NULL, NULL)) {
        HANDLE hf = CreateFileW(outPath, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
        if (hf != INVALID_HANDLE_VALUE) {
            DWORD written = 0;
            ok = WriteFile(hf, buf, binLen, &written, NULL) && (written == binLen);
            CloseHandle(hf);
        }
    }
    free(buf);
    return ok;
}

static DWORD WINAPI apply_lockscreen_thread(LPVOID param) {
    wchar_t *lockPath = (wchar_t *)param;
    wchar_t scriptPath[MAX_PATH];
    _snwprintf(scriptPath, MAX_PATH - 1, L"%s\\scripts\\Set-LockScreen.ps1", g_appDir);
    scriptPath[MAX_PATH - 1] = 0;

    wchar_t cmdLine[1024];
    _snwprintf(cmdLine, 1023,
        L"powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%s\" -Path \"%s\"",
        scriptPath, lockPath);
    cmdLine[1023] = 0;

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));
    if (CreateProcessW(NULL, cmdLine, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        WaitForSingleObject(pi.hProcess, 15000);
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
    }
    free(lockPath);
    return 0;
}

static void handle_sync_payload(char *body) {
    char *line1 = body;
    char *nl1 = strchr(line1, '\n');
    if (!nl1) return;
    *nl1 = '\0';
    char *line2 = nl1 + 1;
    char *nl2 = strchr(line2, '\n');
    if (!nl2) return;
    *nl2 = '\0';
    char *line3 = nl2 + 1;

    int enDesk = 1, enLock = 1, enStart = 1, idleSec = 300;
    int smode = 2, intSec = 3600, dH = 6, dM = 0;
    sscanf(line1, "%d|%d|%d|%d|%d|%d|%d|%d",
           &enDesk, &enLock, &enStart, &idleSec, &smode, &intSec, &dH, &dM);

    InterlockedExchange(&g_idleThresholdSec, idleSec > 0 ? idleSec : 0);
    InterlockedExchange(&g_schedMode, smode);
    InterlockedExchange(&g_intervalSec, intSec > 0 ? intSec : 60);
    InterlockedExchange(&g_dailyHour, dH);
    InterlockedExchange(&g_dailyMin, dM);
    set_startup_enabled(enStart ? TRUE : FALSE);

    LONG slot = InterlockedIncrement(&g_bufferSlot) & 1;
    const wchar_t *suffix = slot ? L"b" : L"a";

    if (enDesk) {
        wchar_t deskPath[MAX_PATH];
        _snwprintf(deskPath, MAX_PATH - 1, L"%s\\sukun_desktop_%s.png", g_cacheDir, suffix);
        deskPath[MAX_PATH - 1] = 0;
        if (write_base64_png(line2, (DWORD)strlen(line2), deskPath)) {
            SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, (PVOID)deskPath, SPIF_UPDATEINIFILE | SPIF_SENDWININICHANGE);
        }
    }

    if (enLock) {
        wchar_t *lockPath = (wchar_t *)calloc(MAX_PATH, sizeof(wchar_t));
        if (lockPath) {
            _snwprintf(lockPath, MAX_PATH - 1, L"%s\\sukun_lockscreen_%s.png", g_cacheDir, suffix);
            if (write_base64_png(line3, (DWORD)strlen(line3), lockPath)) {
                HANDLE ht = CreateThread(NULL, 0, apply_lockscreen_thread, lockPath, 0, NULL);
                if (ht) CloseHandle(ht);
                else free(lockPath);
            } else {
                free(lockPath);
            }
        }
    }
}

static void send_http_response(SOCKET client, const char *status, const char *ctype, const char *data, size_t len) {
    char hdr[512];
    int hlen = snprintf(hdr, sizeof(hdr),
        "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        status, ctype, len);
    send(client, hdr, hlen, 0);
    size_t sent = 0;
    while (sent < len) {
        int chunk = (len - sent > 65536) ? 65536 : (int)(len - sent);
        int n = send(client, data + sent, chunk, 0);
        if (n <= 0) break;
        sent += (size_t)n;
    }
}

static void serve_binary_file(SOCKET client, const wchar_t *relPath, const char *ctype) {
    wchar_t fullPath[MAX_PATH];
    _snwprintf(fullPath, MAX_PATH - 1, L"%s\\%s", g_appDir, relPath);
    HANDLE hf = CreateFileW(fullPath, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (hf == INVALID_HANDLE_VALUE) {
        const char *msg = "Not found";
        send_http_response(client, "404 Not Found", "text/plain", msg, strlen(msg));
        return;
    }
    DWORD fsize = GetFileSize(hf, NULL);
    char *buf = (char *)malloc(fsize + 1);
    if (!buf) { CloseHandle(hf); return; }
    DWORD rd = 0;
    ReadFile(hf, buf, fsize, &rd, NULL);
    CloseHandle(hf);
    send_http_response(client, "200 OK", ctype, buf, rd);
    free(buf);
}

static void serve_ui_html(SOCKET client) {
    wchar_t htmlPath[MAX_PATH];
    _snwprintf(htmlPath, MAX_PATH - 1, L"%s\\ui\\index.html", g_appDir);
    HANDLE hf = CreateFileW(htmlPath, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (hf == INVALID_HANDLE_VALUE) {
        const char *msg = "Sukun UI file missing.";
        send_http_response(client, "404 Not Found", "text/plain", msg, strlen(msg));
        return;
    }
    DWORD fsize = GetFileSize(hf, NULL);
    const char *headInject = "<link rel=\"manifest\" href=\"/manifest.webmanifest\" /><link rel=\"shortcut icon\" href=\"/favicon.ico\" /></head>";
    const char *bodyInject = "<script src=\"/sukun_win_bridge.js\"></script></body>";
    size_t extraLen = strlen(headInject) + strlen(bodyInject) + 32;
    char *buf = (char *)malloc(fsize + extraLen);
    if (!buf) { CloseHandle(hf); return; }

    DWORD rd = 0;
    ReadFile(hf, buf, fsize, &rd, NULL);
    CloseHandle(hf);
    buf[rd] = '\0';

    char *hpos = strstr(buf, "</head>");
    if (hpos) {
        size_t hlen = strlen(headInject);
        size_t tailLen = rd - (size_t)(hpos - buf) - 7;
        memmove(hpos + hlen, hpos + 7, tailLen + 1);
        memcpy(hpos, headInject, hlen);
        rd = rd - 7 + (DWORD)hlen;
    }

    char *bpos = strstr(buf, "</body>");
    if (bpos) {
        size_t blen = strlen(bodyInject);
        size_t tailLen = rd - (size_t)(bpos - buf) - 7;
        memmove(bpos + blen, bpos + 7, tailLen + 1);
        memcpy(bpos, bodyInject, blen);
        rd = rd - 7 + (DWORD)blen;
    }
    send_http_response(client, "200 OK", "text/html; charset=utf-8", buf, rd);
    free(buf);
}

static DWORD WINAPI http_server_thread(LPVOID unused) {
    (void)unused;
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return 1;

    SOCKET srv = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (srv == INVALID_SOCKET) return 1;

    BOOL reuse = TRUE;
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, (const char *)&reuse, sizeof(reuse));

    struct sockaddr_in addr;
    ZeroMemory(&addr, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons(SERVER_PORT);

    if (bind(srv, (struct sockaddr *)&addr, sizeof(addr)) == SOCKET_ERROR) {
        closesocket(srv);
        return 1;
    }
    listen(srv, 16);

    for (;;) {
        SOCKET client = accept(srv, NULL, NULL);
        if (client == INVALID_SOCKET) continue;

        DWORD timeout = 8000;
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout, sizeof(timeout));

        size_t cap = 16384, total = 0, headerEnd = 0, contentLen = 0;
        char *req = (char *)malloc(cap);
        if (!req) { closesocket(client); continue; }

        while (1) {
            if (total + 4096 > cap) {
                cap *= 2;
                char *next = (char *)realloc(req, cap);
                if (!next) break;
                req = next;
            }
            int n = recv(client, req + total, (int)(cap - total - 1), 0);
            if (n <= 0) break;
            total += (size_t)n;
            req[total] = '\0';

            if (!headerEnd) {
                char *hend = strstr(req, "\r\n\r\n");
                if (hend) {
                    headerEnd = (size_t)(hend - req) + 4;
                    char *cl = strstr(req, "Content-Length:");
                    if (!cl) cl = strstr(req, "content-length:");
                    if (cl && (size_t)(cl - req) < headerEnd) {
                        contentLen = (size_t)strtoul(cl + 15, NULL, 10);
                    }
                }
            }
            if (headerEnd && total >= headerEnd + contentLen) break;
        }

        if (total > 0) {
            if (strncmp(req, "GET /sukun_win_bridge.js", 24) == 0) {
                send_http_response(client, "200 OK", "application/javascript; charset=utf-8", BRIDGE_JS, strlen(BRIDGE_JS));
            } else if (strncmp(req, "GET /manifest.webmanifest", 25) == 0) {
                send_http_response(client, "200 OK", "application/manifest+json", MANIFEST_JSON, strlen(MANIFEST_JSON));
            } else if (strncmp(req, "GET /favicon.ico", 16) == 0) {
                serve_binary_file(client, L"sukun.ico", "image/x-icon");
            } else if (strncmp(req, "GET /icon-256.png", 17) == 0) {
                serve_binary_file(client, L"ui\\icon-256.png", "image/png");
            } else if (strncmp(req, "GET /api/poll", 13) == 0) {
                g_lastPollTick = GetTickCount();
                LONG cmd = InterlockedExchange(&g_pendingCmd, 0);
                const char *resp = (cmd == 1) ? "NEXT" : (cmd == 2) ? "SAVER" : "IDLE";
                send_http_response(client, "200 OK", "text/plain", resp, strlen(resp));
            } else if (strncmp(req, "POST /api/close-saver", 21) == 0) {
                close_kiosk_screensaver();
                send_http_response(client, "200 OK", "text/plain", "OK", 2);
            } else if (strncmp(req, "POST /api/sync", 14) == 0 && headerEnd) {
                handle_sync_payload(req + headerEnd);
                send_http_response(client, "200 OK", "text/plain", "SYNCED", 6);
            } else {
                serve_ui_html(client);
            }
        }

        free(req);
        closesocket(client);
    }
    return 0;
}

static void show_tray_menu(HWND hwnd) {
    POINT pt;
    GetCursorPos(&pt);
    HMENU hMenu = CreatePopupMenu();
    AppendMenuW(hMenu, MF_STRING, ID_TRAY_OPEN, L"Open Sukun");
    SetMenuDefaultItem(hMenu, ID_TRAY_OPEN, FALSE);
    AppendMenuW(hMenu, MF_SEPARATOR, 0, NULL);
    AppendMenuW(hMenu, MF_STRING, ID_TRAY_NEXT, L"Next Ayah");
    AppendMenuW(hMenu, MF_STRING, ID_TRAY_SAVER, L"Screen Saver");
    AppendMenuW(hMenu, MF_SEPARATOR, 0, NULL);
    UINT startFlags = MF_STRING | (is_startup_enabled() ? MF_CHECKED : MF_UNCHECKED);
    AppendMenuW(hMenu, startFlags, ID_TRAY_STARTUP, L"Start with Windows");
    AppendMenuW(hMenu, MF_SEPARATOR, 0, NULL);
    AppendMenuW(hMenu, MF_STRING, ID_TRAY_EXIT, L"Exit");

    SetForegroundWindow(hwnd);
    TrackPopupMenu(hMenu, TPM_BOTTOMALIGN | TPM_LEFTALIGN, pt.x, pt.y, 0, hwnd, NULL);
    PostMessageW(hwnd, WM_NULL, 0, 0);
    DestroyMenu(hMenu);
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
    case WM_OPEN_STUDIO:
        open_studio_window();
        return 0;

    case WM_TRAYICON:
        if (lParam == WM_LBUTTONUP || lParam == WM_LBUTTONDBLCLK) {
            open_studio_window();
        } else if (lParam == WM_RBUTTONUP) {
            show_tray_menu(hwnd);
        }
        return 0;

    case WM_COMMAND:
        switch (LOWORD(wParam)) {
        case ID_TRAY_OPEN:
            open_studio_window();
            break;
        case ID_TRAY_NEXT:
            trigger_next_reflection();
            break;
        case ID_TRAY_SAVER:
            launch_kiosk_screensaver();
            break;
        case ID_TRAY_STARTUP:
            set_startup_enabled(!is_startup_enabled());
            break;
        case ID_TRAY_EXIT:
            close_kiosk_screensaver();
            Shell_NotifyIconW(NIM_DELETE, &g_nid);
            PostQuitMessage(0);
            break;
        }
        return 0;

    case WM_TIMER:
        if (wParam == TIMER_ICON_STAMP) {
            EnumWindows(stamp_sukun_window_icon_cb, 0);
            if (--g_iconStampTries <= 0) {
                KillTimer(hwnd, TIMER_ICON_STAMP);
            }
            return 0;
        }
        if (wParam == TIMER_MAIN_LOOP) {
            LASTINPUTINFO lii;
            lii.cbSize = sizeof(LASTINPUTINFO);
            if (GetLastInputInfo(&lii)) {
                DWORD idleMs = GetTickCount() - lii.dwTime;
                if (g_ssProcess && idleMs < 1200 && g_idleFired) {
                    close_kiosk_screensaver();
                    g_idleFired = FALSE;
                }
                LONG limitSec = g_idleThresholdSec;
                if (limitSec > 0) {
                    if (idleMs < (DWORD)limitSec * 1000) {
                        g_idleFired = FALSE;
                    } else if (!g_idleFired) {
                        QUERY_USER_NOTIFICATION_STATE quns = QUNS_ACCEPTS_NOTIFICATIONS;
                        SHQueryUserNotificationState(&quns);
                        if (quns == QUNS_ACCEPTS_NOTIFICATIONS) {
                            g_idleFired = TRUE;
                            launch_kiosk_screensaver();
                        }
                    }
                }
            }

            /* Background scheduled rotation when Studio window is closed (if Studio is open, its internal timer handles live UI + sync) */
            if (GetTickCount() - g_lastPollTick >= 4500) {
                LONG sm = g_schedMode;
                DWORD nowTick = GetTickCount();
                if (g_lastRotateTick == 0) g_lastRotateTick = nowTick;

                if (sm == 1) {
                    DWORD targetMs = (DWORD)(g_intervalSec > 0 ? g_intervalSec : 60) * 1000UL;
                    if (nowTick - g_lastRotateTick >= targetMs) {
                        trigger_next_reflection();
                    }
                } else if (sm == 2) {
                    SYSTEMTIME st;
                    GetLocalTime(&st);
                    int dayStamp = st.wYear * 400 + st.wMonth * 32 + st.wDay;
                    if (g_lastDailyStamp == -1) {
                        g_lastDailyStamp = dayStamp;
                    } else if (dayStamp != g_lastDailyStamp &&
                               (st.wHour > g_dailyHour || (st.wHour == g_dailyHour && st.wMinute >= g_dailyMin))) {
                        g_lastDailyStamp = dayStamp;
                        trigger_next_reflection();
                    }
                }
            }
        }
        return 0;

    case WM_DESTROY:
        close_kiosk_screensaver();
        Shell_NotifyIconW(NIM_DELETE, &g_nid);
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, LPWSTR lpCmdLine, int nShow) {
    (void)hPrev; (void)nShow;

    SetCurrentProcessExplicitAppUserModelID(L"Sukun.AmbientWallpaper.1");

    HANDLE hMutex = CreateMutexW(NULL, TRUE, L"Local\\SukunAmbientWallpaperEngine_v2");
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        HWND existing = FindWindowW(L"SukunDaemonHiddenWnd", NULL);
        if (existing) PostMessageW(existing, WM_OPEN_STUDIO, 0, 0);
        if (hMutex) CloseHandle(hMutex);
        return 0;
    }

    GetModuleFileNameW(NULL, g_exePath, MAX_PATH);
    wcsncpy(g_appDir, g_exePath, MAX_PATH - 1);
    wchar_t *slash = wcsrchr(g_appDir, L'\\');
    if (slash) *slash = L'\0';

    wchar_t localAppData[MAX_PATH];
    if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, localAppData))) {
        wchar_t sukunRoot[MAX_PATH];
        _snwprintf(sukunRoot, MAX_PATH - 1, L"%s\\Sukun", localAppData);
        CreateDirectoryW(sukunRoot, NULL);
        _snwprintf(g_cacheDir, MAX_PATH - 1, L"%s\\Sukun\\cache", localAppData);
        CreateDirectoryW(g_cacheDir, NULL);
    } else {
        _snwprintf(g_cacheDir, MAX_PATH - 1, L"%s\\cache", g_appDir);
        CreateDirectoryW(g_cacheDir, NULL);
    }

    wchar_t fontPath[MAX_PATH];
    _snwprintf(fontPath, MAX_PATH - 1, L"%s\\fonts\\IndoPakQuran.ttf", g_appDir);
    AddFontResourceExW(fontPath, 0x10 /* FR_PRIVATE */, 0);

    g_hIconBig = (HICON)LoadImageW(hInst, MAKEINTRESOURCEW(1), IMAGE_ICON, 48, 48, LR_DEFAULTCOLOR);
    g_hIconSmall = (HICON)LoadImageW(hInst, MAKEINTRESOURCEW(1), IMAGE_ICON, 16, 16, LR_DEFAULTCOLOR);

    HANDLE hSrv = CreateThread(NULL, 0, http_server_thread, NULL, 0, NULL);
    if (hSrv) CloseHandle(hSrv);

    WNDCLASSEXW wc;
    ZeroMemory(&wc, sizeof(wc));
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hIcon = g_hIconBig;
    wc.hIconSm = g_hIconSmall;
    wc.lpszClassName = L"SukunDaemonHiddenWnd";
    RegisterClassExW(&wc);

    g_hwnd = CreateWindowExW(0, wc.lpszClassName, L"Sukun Background Engine", 0, 0, 0, 0, 0, NULL, NULL, hInst, NULL);

    ZeroMemory(&g_nid, sizeof(g_nid));
    g_nid.cbSize = sizeof(g_nid);
    g_nid.hWnd = g_hwnd;
    g_nid.uID = 1;
    g_nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    g_nid.uCallbackMessage = WM_TRAYICON;
    g_nid.hIcon = g_hIconSmall ? g_hIconSmall : LoadIconW(hInst, MAKEINTRESOURCEW(1));
    wcsncpy(g_nid.szTip, L"Sukun", 127);
    Shell_NotifyIconW(NIM_ADD, &g_nid);

    SetTimer(g_hwnd, TIMER_MAIN_LOOP, 1000, NULL);

    if (!lpCmdLine || wcsstr(lpCmdLine, L"--tray") == NULL) {
        Sleep(180);
        open_studio_window();
    }

    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return 0;
}
