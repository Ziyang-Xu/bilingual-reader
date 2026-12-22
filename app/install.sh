#!/bin/bash
# Build ~/Applications/双语阅读器.app (menu-bar app) and start it at login.
#   app/install.sh [LIBRARY_FOLDER]
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
APP="$HOME/Applications/双语阅读器.app"
ID="io.github.ziyang-xu.bilingual-reader"

[ -x "$REPO/.venv-mlx/bin/python" ] || { echo "missing .venv-mlx: see README (uv venv ... && uv pip install mlx-lm pyobjc-framework-Cocoa)"; exit 1; }
"$REPO/.venv-mlx/bin/python" -c "import AppKit" 2>/dev/null || VIRTUAL_ENV="$REPO/.venv-mlx" uv pip install pyobjc-framework-Cocoa

# PDFs are read with poppler (pdfinfo, pdftotext, pdftohtml, pdftoppm) from Homebrew
BREW_BIN="$(dirname "$(command -v pdfinfo || true)")"
[ -x "$BREW_BIN/pdfinfo" ] || { echo "missing poppler (PDFs cannot be read): brew install poppler"; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>双语阅读器</string>
  <key>CFBundleDisplayName</key><string>双语阅读器</string>
  <key>CFBundleIdentifier</key><string>$ID</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
</dict></plist>
PLIST
cat > "$APP/Contents/MacOS/launcher" <<LAUNCH
#!/bin/bash
export BILINGUAL_READER_APP="$APP"
export PATH="$BREW_BIN:/opt/homebrew/bin:/usr/local/bin:\$PATH"   # an app gets /usr/bin:/bin only: poppler is in Homebrew's bin
mkdir -p "\$HOME/Library/Logs"
exec "$REPO/.venv-mlx/bin/python" "$REPO/app/reader_app.py" >> "\$HOME/Library/Logs/BilingualReader.log" 2>&1
LAUNCH
chmod +x "$APP/Contents/MacOS/launcher"
/usr/bin/python3 -E "$REPO/app/make_icon.py" "$APP/Contents/Resources/AppIcon.icns" "译" "#3d7be0" "#1f4fa8"

# settings: library folder (argument, or keep the current one)
SUPPORT="$HOME/Library/Application Support/BilingualReader"
mkdir -p "$SUPPORT"
if [ $# -ge 1 ]; then
  /usr/bin/python3 -E - "$1" "$SUPPORT/config.json" "$REPO" <<'PY'
import os, sys
path, cfg_path = os.path.abspath(os.path.expanduser(sys.argv[1])), sys.argv[2]
sys.path.insert(0, sys.argv[3])
import confio    # (the one way config.json is written: merged into what is there, atomically; the app may be running)
confio.update(cfg_path, {"library": path}, {"translate": True})
PY
fi

# login item: open the app at login
AGENT="$HOME/Library/LaunchAgents/$ID.plist"
mkdir -p "$(dirname "$AGENT")"
cat > "$AGENT" <<AG
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$ID</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-g</string><string>$APP</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
AG
echo "installed $APP (starts at login). Open it once:  open \"$APP\""
