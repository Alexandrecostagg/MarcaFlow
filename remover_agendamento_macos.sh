#!/bin/zsh
set -euo pipefail

for LABEL in br.com.marcaflow.inpi-tunnel br.com.marcaflow.monitor-rpi br.com.marcaflow.production-monitor; do
  TARGET="$HOME/Library/LaunchAgents/$LABEL.plist"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$TARGET"
done

echo "Serviços removidos. Índice, carteira, relatórios e logs foram preservados no Library."
