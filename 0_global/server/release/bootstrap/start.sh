#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
    if [ "$(uname)" = "Darwin" ]; then
        echo "找不到 Python，請先安裝：brew install python（或到 https://www.python.org/downloads/ 下載）"
    else
        echo "找不到 Python，請先安裝：sudo apt-get install -y python3 python3-venv curl"
    fi
    exit 1
fi
exec python3 install.py --run kaleidable
