#!/bin/zsh
set -e
cd "${0:A:h}"
for runner in "$(command -v node || true)" /Applications/ChatGPT.app/Contents/Resources/node /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -x "$runner" ]] && "$runner" -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" 2>/dev/null; then
    "$runner" "程序/src/local.mjs" start
    /usr/bin/open -a "Google Chrome" "http://127.0.0.1:4179/" 2>/dev/null || /usr/bin/open "http://127.0.0.1:4179/"
    exit 0
  fi
done
printf '%s\n' '未找到 Node.js 24，请联系维护人。'
read -r '?回车关闭。'
