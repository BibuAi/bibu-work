#!/bin/bash
set -u
mkdir -p /tmp/.X11-unix "$HOME/.fluxbox"
Xvfb :99 -screen 0 1280x800x24 -nolisten tcp &
for _ in $(seq 1 50); do xdpyinfo -display :99 >/dev/null 2>&1 && break; sleep 0.1; done
DISPLAY=:99 fluxbox >/tmp/fluxbox.log 2>&1 &
exec sleep infinity
