#!/bin/sh
set -eu
cd "$(dirname "$0")/../../studio/程序"
/usr/bin/clang -fobjc-arc -Os -arch arm64 -arch x86_64 -mmacosx-version-min=13.5 -Wno-unused-command-line-argument  -framework Foundation -framework PDFKit -framework ImageIO -framework CoreGraphics ../../operator/agent/pdf-reader.m -o src/agent/vendor/pdf-reader
/usr/bin/codesign --force --sign - --timestamp=none --identifier local.studio.agent.pdf src/agent/vendor/pdf-reader
/usr/bin/codesign --verify --all-architectures src/agent/vendor/pdf-reader
node ../../operator/agent/lock.mjs
