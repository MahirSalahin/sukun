# Sukun (سُكُون)

**Sukun** is a minimalist, 100% offline Quranic ambient reflection engine for **Windows 10 & 11**. It quietly synchronizes your **Desktop Wallpaper**, **Windows Lock Screen**, and **60fps Idle Screen Saver** around a single calming Quranic ayah typeset in authentic **IndoPak** calligraphy.

## Features

- **Synchronized 3-Surface Experience ("Constant Vibe")**
  - **Desktop Wallpaper:** Updates natively via Win32 `SystemParametersInfoW` using double-buffered high-DPI `1920×1080` PNGs.
  - **Windows Lock Screen:** Composites a clock-safe lower-middle layout so verses never collide with the Windows 10/11 Lock Screen clock, applied natively via WinRT `Windows.System.UserProfile.LockScreen`.
  - **60fps Ambient Screen Saver:** Activates after your chosen OS idle period (`GetLastInputInfo` + `SHQueryUserNotificationState` fullscreen video/game guard) and dismisses instantaneously on mouse movement or keypress.
- **100% Offline & Private:** Ships with **42 verified Quranic ayat** across six themes (*Peace*, *Patience*, *Gratitude*, *Guidance*, *Trust*, *Hope*), **6 bundled high-resolution nature photographs**, procedural mood gradients, and the embedded *AlQuran IndoPak* font—zero network requests.
- **Full Personalization:**
  - Rotate **By Themes** or curate a custom **Selected Ayat** rotation playlist (`↻`).
  - Customize **Font Size** (`70%–140%`), **Backdrop Dimming** (on top of automatic pixel-luminance contrast scrims), and **Custom Gradient Colors**.
  - Instant **Search**, **+ Add Ayah**, **Edit**, and **Delete** (with Undo) across the entire Ayat library.
  - Flexible **Rotation Frequency**: Daily clock time (`HH:MM`), Hourly, Every 4 Hours, any Custom Interval (`sec`, `min`, `hours`, `days`), or Manual.

## Repository Structure

```text
sukun/
├── .github/workflows/
│   └── release-windows.yml     # Automated GitHub Actions build -> Sukun-Setup.exe
├── assets/
│   ├── fonts/                  # IndoPakQuran.woff2 & IndoPakQuran.ttf
│   ├── icons/                  # Vector SVG, multi-size Windows .ico & PNG icons
│   └── photos/                 # 6 bundled 16:9 atmospheric nature backdrops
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

## Previewing the Web Studio Locally

Serve the repository root with any static file server (so relative paths under `assets/` resolve cleanly):

```bash
python -m http.server 8080
# Open http://localhost:8080/src/web/index.html
```

## Building `Sukun-Setup.exe`

### Option 1 — Automated via GitHub Actions (Zero Local Setup)
Push this repository to GitHub. The included `.github/workflows/release-windows.yml` workflow automatically compiles `Sukun.exe` and packages **`Sukun-Setup.exe`** on every push (uploading it under **Actions → Artifacts**, and attaching it automatically to **GitHub Releases** whenever you push a version tag such as `git tag v1.2.0 && git push origin v1.2.0`).

### Option 2 — Local Build on Windows
1. Install **Python 3** (`pip install Pillow`), **MinGW-w64** (`gcc` & `windres` in `PATH`), and **NSIS** (`makensis` in `PATH`).
2. Run PowerShell from the repository root:
   ```powershell
   .\scriptsuild_windows.ps1
   ```
3. Find the compiled installer at `dist\Sukun-Setup.exe`.

### Option 3 — Cross-Compile from Linux / WSL (Ubuntu/Debian)
```bash
sudo apt-get install -y mingw-w64 nsis python3-pil
python3 scripts/build_bundle.py
(cd src/windows &&   x86_64-w64-mingw32-windres sukun.rc -O coff -o ../../dist/sukun_res.o &&   x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -municode -mwindows     sukun_daemon.c ../../dist/sukun_res.o -o ../../dist/payload/Sukun.exe     -lws2_32 -lshell32 -lcrypt32 -lgdi32 -ladvapi32 -luser32 -s)
(cd installer && makensis sukun.nsi)
# Output: dist/Sukun-Setup.exe
```

## Credits

- **IndoPak Script & Typography:** *AlQuran IndoPak by QuranWBW* font and IndoPak Quranic text courtesy of [QuranWBW.com](https://quranwbw.com) and [Quran.com](https://quran.com) (Sadaqah Jariyah).
