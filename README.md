<p align="center">
  <img src="assets/icons/sukun.svg" alt="Sukun Logo" width="88" height="88" />
</p>

<h1 align="center">Sukun (سُكُون)</h1>

<p align="center">
  <strong>Minimalist, 100% offline Quranic ambient wallpaper, lock screen &amp; 60fps screen saver for Windows 10 &amp; 11.</strong>
</p>

<p align="center">
  <a href="https://github.com/mahirsalahin/sukun/releases/latest"><strong>⬇ Download Windows Installer (.exe)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/mahirsalahin/sukun/releases">Releases Page</a>
  &nbsp;·&nbsp;
  <a href="#screenshots">Screenshots</a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#building-from-source">Build from Source</a>
</p>

<p align="center">
  <img src="assets/screenshots/studio-desktop.jpg" alt="Sukun Studio — Synchronized Quranic Desktop Wallpaper on Windows 11" width="100%" />
</p>

## Overview

**Sukun** turns your Windows environment into a calm, distraction-free space for daily Quranic reflection. Running quietly in your Windows system tray with zero internet dependency, it pairs curated Quranic ayat—typeset in authentic **IndoPak** calligraphy—with atmospheric nature photography or custom color gradients across your **Desktop Wallpaper**, **Windows Lock Screen**, and **Idle Screen Saver** in unison.

## Download &amp; Install (Windows 10 / 11)

You don't need any compilers or developer tools to use **Sukun**—grab the pre-packaged Windows installer directly from Releases:

1. Go to the [**Releases Page**](https://github.com/mahirsalahin/sukun/releases/latest) *(or download [`Sukun-Setup.exe`](https://github.com/mahirsalahin/sukun/releases/latest/download/Sukun-Setup.exe) directly)*.
2. Double-click **`Sukun-Setup.exe`** to start setup *(if Windows SmartScreen prompts for an unsigned indie app, click **More info → Run anyway**)*.
3. Click **Next → Install → Finish**. Sukun installs cleanly to your user profile (no admin elevation needed), adds Desktop and Start Menu shortcuts, and starts quietly in the Windows system tray.

> **Uninstall anytime:** Open **Windows Settings → Apps → Installed Apps → Sukun**.

## Screenshots

### Clock-Safe Windows Lock Screen &amp; Custom Gradients
Automatically positions the verse in the lower-middle safe zone so it never collides with the Windows 10/11 Lock Screen clock, paired with preset or custom multi-stop color gradients:

![Sukun Lock Screen and Custom Gradient Picker](assets/screenshots/lockscreen-gradients.jpg)

### 42-Ayah IndoPak Library, Instant Search &amp; Custom Ayat
Search by surah, ayah number, or keyword; curate a hand-picked **Rotation Set (`↻`)**; or add, edit, and manage your own verses offline:

![Sukun Ayat Library, Search, Rotation Set, and Custom Composer](assets/screenshots/ayat-library.jpg)

### 60fps Fullscreen Ambient Screen Saver
Fades in smoothly after your chosen PC idle timeout (pausing automatically during fullscreen videos, calls, or games) and closes instantaneously on mouse movement or keypress:

![Sukun 60fps Fullscreen Ambient Screen Saver](assets/screenshots/ambient-screensaver.jpg)

## Features

- **Synchronized 3-Surface Experience ("Constant Vibe")**
  - **Desktop Wallpaper:** Updates natively via Win32 `SystemParametersInfoW` using double-buffered high-DPI `1920×1080` PNGs.
  - **Windows Lock Screen:** Composites a dedicated clock-safe layout applied natively via WinRT `Windows.System.UserProfile.LockScreen`.
  - **60fps Ambient Screen Saver:** Uses `GetLastInputInfo` + `SHQueryUserNotificationState` so movies and presentations are never interrupted.
- **100% Offline &amp; Private:** Ships with **42 verified Quranic ayat** across six moods (*Peace*, *Patience*, *Gratitude*, *Guidance*, *Trust*, *Hope*), **6 bundled high-resolution nature photographs**, procedural gradients, and the embedded *AlQuran IndoPak* font.
- **Full Personalization:**
  - Rotate **By Themes** or curate a custom **Selected Ayat** rotation set (`↻`).
  - Adjust **Font Size** (`70%–140%`), **Backdrop Dimming** (layered over automatic pixel-luminance contrast scrims), and **Custom Gradient Colors**.
  - Instant **Search**, **+ Add Ayah**, **Edit**, and **Delete** (with one-click **Undo**) across all built-in and user-added ayat.
  - Customizable **Rotation Frequency**: Daily clock time (`HH:MM`), Hourly, Every 4 Hours, any Custom Interval (`sec`, `min`, `hours`, `days`), or Manual.

## Repository Structure

```text
sukun/
├── .github/workflows/
│   └── release-windows.yml     # Automated GitHub Actions build -> Sukun-Setup.exe
├── assets/
│   ├── fonts/                  # IndoPakQuran.woff2 & IndoPakQuran.ttf
│   ├── icons/                  # Vector SVG, multi-size Windows .ico & PNG icons
│   ├── photos/                 # 6 bundled 16:9 atmospheric nature backdrops
│   └── screenshots/            # App screenshots used in README
├── src/
│   ├── web/
│   │   ├── index.html          # Clean studio markup
│   │   ├── styles.css          # Minimalist dark glass design system
│   │   ├── app.js              # Compositor, state, search, CRUD & screen saver engine
│   │   ├── data/verses.js      # 42 verified IndoPak ayat & gradient palettes
│   │   └── manifest.webmanifest
│   └── windows/
│       ├── sukun_daemon.c      # Native 64-bit Win32 system-tray & sync daemon
│       ├── sukun.rc            # Win32 icon & DPI-aware application manifest
│       ├── bridge.js           # Localhost IPC client script
│       └── Set-LockScreen.ps1  # WinRT Lock Screen helper
├── installer/
│   └── sukun.nsi               # NSIS Modern UI 2 one-click Windows installer script
└── scripts/
    ├── build_bundle.py         # Packs src/web/ + assets/ into standalone offline HTML
    └── build_windows.ps1       # Local Windows build script
```

## Building from Source

### Previewing the Web Studio Locally
Serve the repository root with any static HTTP server:

```bash
python -m http.server 8080
# Open http://localhost:8080/src/web/index.html
```

### Option 1 — Automated via GitHub Actions
The included `.github/workflows/release-windows.yml` workflow compiles `Sukun.exe` and packages **`Sukun-Setup.exe`** automatically on every push, and attaches `Sukun-Setup.exe` to **GitHub Releases** whenever you push a version tag (`git tag v1.0.0 && git push origin v1.0.0`).

### Option 2 — Local Build on Windows
Requires **Python 3** (`pip install Pillow`), **MinGW-w64** (`gcc` & `windres`), and **NSIS** (`makensis`):

```powershell
.\scripts\build_windows.ps1
# Output: dist\Sukun-Setup.exe
```

### Option 3 — Cross-Compile on Linux / WSL (Ubuntu/Debian)
```bash
sudo apt-get install -y mingw-w64 nsis python3-pil
python3 scripts/build_bundle.py
(cd src/windows && \
  x86_64-w64-mingw32-windres sukun.rc -O coff -o ../../dist/sukun_res.o && \
  x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -municode -mwindows \
    sukun_daemon.c ../../dist/sukun_res.o -o ../../dist/payload/Sukun.exe \
    -lws2_32 -lshell32 -lcrypt32 -lgdi32 -ladvapi32 -luser32 -s)
(cd installer && makensis sukun.nsi)
# Output: dist/Sukun-Setup.exe
```

## Credits &amp; License

- **Codebase:** Released under the [MIT License](LICENSE).
- **IndoPak Script &amp; Typography:** *AlQuran IndoPak by QuranWBW* font and IndoPak Quranic text courtesy of [QuranWBW.com](https://quranwbw.com) and [Quran.com](https://quran.com) (Sadaqah Jariyah).
