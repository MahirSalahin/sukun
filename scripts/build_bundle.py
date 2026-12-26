#!/usr/bin/env python3
"""Bundles src/web/ + assets/ into a single self-contained offline dist/payload/ui/index.html."""

import base64
import io
import re
from pathlib import Path

try:
    from PIL import Image
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "src/web"
ASSETS_DIR = ROOT / "assets"
OUT_UI_DIR = ROOT / "dist/payload/ui"
OUT_UI_DIR.mkdir(parents=True, exist_ok=True)


def b64_file(path: Path) -> str:
    return base64.b64encode(path.read_bytes()).decode("ascii")


def b64_photo(path: Path) -> str:
    if HAS_PIL:
        with Image.open(path) as im:
            buf = io.BytesIO()
            im.convert("RGB").save(buf, format="JPEG", quality=82, optimize=True)
            return base64.b64encode(buf.getvalue()).decode("ascii")
    return b64_file(path)


def build() -> None:
    html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    css = (WEB_DIR / "styles.css").read_text(encoding="utf-8")
    verses_js = (WEB_DIR / "data/verses.js").read_text(encoding="utf-8")
    app_js = (WEB_DIR / "app.js").read_text(encoding="utf-8")

    # Inline IndoPak WOFF2 font
    woff_b64 = b64_file(ASSETS_DIR / "fonts/IndoPakQuran.woff2")
    css = css.replace(
        'url("../../assets/fonts/IndoPakQuran.woff2")',
        f'url("data:font/woff2;base64,{woff_b64}")',
    )

    # Inline 6 bundled offline photos
    for mood in ("peace", "patience", "gratitude", "guidance", "trust", "hope"):
        jpg_b64 = b64_photo(ASSETS_DIR / f"photos/{mood}.jpg")
        verses_js = verses_js.replace(
            f'"../../assets/photos/{mood}.jpg"',
            f'"data:image/jpeg;base64,{jpg_b64}"',
        )

    # Inline PNG icons
    icon64_b64 = b64_file(ASSETS_DIR / "icons/icon-64.png")
    icon256_b64 = b64_file(ASSETS_DIR / "icons/icon-256.png")
    html = html.replace('href="../../assets/icons/icon-64.png"', f'href="data:image/png;base64,{icon64_b64}"')
    html = html.replace('href="../../assets/icons/icon-256.png"', f'href="data:image/png;base64,{icon256_b64}"')
    html = re.sub(r'\s*<link rel="manifest"[^>]+/>', "", html)

    # Inline CSS and JS
    html = html.replace('<link rel="stylesheet" href="./styles.css" />', f"<style>\n{css}\n</style>")
    combined_js = f"<script>\n{verses_js}\n{app_js}\n</script>"
    html = re.sub(
        r'<script src="\./data/verses\.js"></script>\s*<script src="\./app\.js"></script>',
        lambda _: combined_js,
        html,
    )

    out_file = OUT_UI_DIR / "index.html"
    out_file.write_text(html, encoding="utf-8")
    print(f"Bundled offline UI -> {out_file} ({out_file.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()
