# Shared by the two macOS launchers. Finds Node.js 24+, or (only after the owner agrees) downloads the
# official build into the data folder's runtime/ directory. No administrator password is needed.
NODE_VERSION=v24.24.0
# SHA-256 from https://nodejs.org/dist/v24.24.0/SHASUMS256.txt (checked 2026-12-20; identical on both mirrors).
typeset -A NODE_SHA
NODE_SHA=(
  darwin-arm64 a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
  darwin-x64 584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272
)
NODE_MIRRORS=(https://nodejs.org/dist https://cdn.npmmirror.com/binaries/node https://mirrors.cloud.tencent.com/nodejs-release)
STUDIO_DATA_DIR="${STUDIO_DATA:-$HOME/Library/Application Support/StudioWorkbench}"
NODE_BIN=""
node_ok() { [[ -n "$1" && -x "$1" ]] && "$1" -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" 2>/dev/null }
find_node() {
  local r
  for r in "$STUDIO_DATA_DIR"/runtime/node-v*/bin/node(N) "$(command -v node 2>/dev/null)" /opt/homebrew/bin/node /usr/local/bin/node /Applications/ChatGPT.app/Contents/Resources/node; do
    if node_ok "$r"; then NODE_BIN="$r"; return 0; fi
  done
  return 1
}
install_node() {
  local cpu plat file expected tmp m got ans osv
  # Official Node.js 24 builds need macOS 13.5 or later: say so before a 50 MB download that could not run.
  osv="$(/usr/bin/sw_vers -productVersion 2>/dev/null)"
  autoload -Uz is-at-least
  if [[ -n "$osv" ]] && ! is-at-least 13.5 "$osv"; then
    print -r -- ''
    print -r -- "这台电脑的系统是 macOS $osv，太旧了：工作台需要 macOS 13.5 或更新的系统。请联系维护人。"
    return 1
  fi
  cpu="$(uname -m)"
  [[ "$cpu" == arm64 ]] && plat=darwin-arm64 || plat=darwin-x64
  file="node-$NODE_VERSION-$plat.tar.gz"; expected="${NODE_SHA[$plat]}"
  print -r -- ''
  print -r -- '工作台需要 Node.js 24 才能运行，这台电脑上还没有。'
  print -r -- "可以从 Node.js 官方下载 $NODE_VERSION（约 50 MB），放在工作台的数据文件夹里："
  print -r -- "  $STUDIO_DATA_DIR/runtime"
  print -r -- '不需要管理员密码，不会改动系统里的其他程序。下载后会核对官方公布的校验值，对不上就不用。'
  read -r '?要现在下载吗？输入 y 后回车（直接回车则取消）：' ans
  [[ "$ans" == [yY]* ]] || { print -r -- '已取消。也可以请维护人帮你装好 Node.js 24。'; return 1 }
  tmp="$(mktemp -d)" || return 1
  got=""
  for m in $NODE_MIRRORS; do
    print -r -- "正在从 ${${m#https://}%%/*} 下载…"
    if /usr/bin/curl -fL --connect-timeout 15 --max-time 900 --progress-bar -o "$tmp/$file" "$m/$NODE_VERSION/$file"; then
      got="$(/usr/bin/shasum -a 256 "$tmp/$file" | /usr/bin/cut -d' ' -f1)"
      [[ "$got" == "$expected" ]] && break
      print -r -- '这个地址下载的文件校验值不对，换一个地址再试。'
      got=""
    else
      print -r -- '这个地址暂时连不上，换一个地址再试。'
    fi
  done
  if [[ -z "$got" ]]; then /bin/rm -rf "$tmp"; print -r -- '没能下载到完整的 Node.js。请检查网络后再双击一次，或联系维护人。'; return 1; fi
  /bin/mkdir -p "$STUDIO_DATA_DIR/runtime" && /usr/bin/tar -xzf "$tmp/$file" -C "$STUDIO_DATA_DIR/runtime" || { /bin/rm -rf "$tmp"; print -r -- '解压失败，请联系维护人。'; return 1 }
  /bin/rm -rf "$tmp"
  NODE_BIN="$STUDIO_DATA_DIR/runtime/node-$NODE_VERSION-$plat/bin/node"
  node_ok "$NODE_BIN" || { print -r -- '下载的 Node.js 不能运行，请联系维护人。'; return 1 }
  print -r -- '已准备好。'
}
