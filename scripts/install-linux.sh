#!/usr/bin/env bash
# Build the Linux AppImage and install a desktop launcher.
# Usage (from a clone): ./scripts/install-linux.sh
# From anywhere: GDE_REPO_URL=... ./install-linux.sh
# Node.js 22 is installed with nvm when the current node is older.
set -euo pipefail

REPO_URL="${GDE_REPO_URL:-https://github.com/zahduk/guia-do-exilado.git}"
CLONE_DIR="${GDE_DIR:-$HOME/guia-do-exilado}"

if ! command -v curl >/dev/null || ! command -v git >/dev/null; then
  echo "Instale git e curl (sudo apt install git curl)." >&2
  exit 1
fi

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
node_major() {
  command -v node >/dev/null || return 1
  node -p "process.versions.node.split('.')[0]"
}

if ! major="$(node_major)" || [ "$major" -lt 22 ]; then
  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
  fi
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm install 22
  nvm use 22
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/../package.json" ] && grep -q '"guia-do-exilado"' "$SCRIPT_DIR/../package.json"; then
  cd "$SCRIPT_DIR/.."
else
  if [ ! -d "$CLONE_DIR/.git" ]; then
    git clone "$REPO_URL" "$CLONE_DIR"
  fi
  cd "$CLONE_DIR"
fi

npm install
if ! node -e "require('electron')" >/dev/null 2>&1; then
  node node_modules/electron/install.js
fi

# dist:linux runs the Angular build and then electron-builder --linux AppImage.
npm run dist:linux

APPIMAGE="$(ls -1t release/*.AppImage | head -1)"
chmod +x "$APPIMAGE"
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/256x256/apps"
install -m 755 "$APPIMAGE" "$HOME/.local/bin/guia-do-exilado.AppImage"
if [ -f build/icon.png ]; then
  install -m 644 build/icon.png "$HOME/.local/share/icons/hicolor/256x256/apps/guia-do-exilado.png"
fi

cat > "$HOME/.local/share/applications/guia-do-exilado.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Guia do Exilado
GenericName=Path of Exile 2 companion
Comment=Guia do Exilado para Path of Exile 2
Exec=$HOME/.local/bin/guia-do-exilado.AppImage --ozone-platform-hint=auto %U
Icon=guia-do-exilado
Terminal=false
Categories=Game;
StartupWMClass=guia-do-exilado
EOF

if command -v update-desktop-database >/dev/null; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi

echo
echo "Pronto: ~/.local/bin/guia-do-exilado.AppImage"
echo "Atalho: ~/.local/share/applications/guia-do-exilado.desktop"
echo "Se Ctrl+D não funcionar com o jogo em foco, troque --ozone-platform-hint=auto por --ozone-platform=x11 nessa linha Exec."
echo "Se o Client.txt não for achado: Configurações → Integrações. Ver docs/LINUX.md."
