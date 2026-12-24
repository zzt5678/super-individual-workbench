#!/bin/zsh
# 关闭本机服务。数据留在数据文件夹里，下次双击「打开设计所工作台」即可继续。
cd "${0:A:h}" || exit 1
source "程序/scripts/node-runtime.zsh"
if ! find_node; then
  print -r -- '没有找到 Node.js，工作台应该没有在运行。'
  read -r '?回车关闭。'; exit 0
fi
"$NODE_BIN" "程序/src/local.mjs" stop || { read -r '?回车关闭。'; exit 1 }
exit 0
