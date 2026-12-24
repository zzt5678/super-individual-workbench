#!/bin/zsh
# 打开设计所工作台：启动本机服务（已在运行则直接用），再用一次性链接在浏览器里打开。
cd "${0:A:h}" || exit 1
source "程序/scripts/node-runtime.zsh"
if ! find_node; then
  install_node || { read -r '?回车关闭。'; exit 1 }
fi
output="$("$NODE_BIN" "程序/src/local.mjs" start)" || { print -r -- ''; read -r '?回车关闭。'; exit 1 }
url="${output##*$'\n'}"
[[ "$url" == http://127.0.0.1:*/__enter\?code=* ]] || { print -r -- '没有拿到打开链接，请再双击一次。'; read -r '?回车关闭。'; exit 1 }
/usr/bin/open -a "Google Chrome" "$url" 2>/dev/null || /usr/bin/open "$url"
exit 0
