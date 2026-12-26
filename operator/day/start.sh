#!/bin/sh
# Invoked only in the time-limited, private systemd runtime directory.
set -eu
umask 077
case "$1" in 100.*) ;; *) exit 2;; esac
test -n "$RUNTIME_DIRECTORY"
test -s "$CREDENTIALS_DIRECTORY/deepseek"
/usr/bin/openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -x509 -sha256 -days 2 \
 -subj /CN=Studio-local-onboarding -addext "subjectAltName=IP:$1" \
 -keyout "$RUNTIME_DIRECTORY/tls-key" -out "$RUNTIME_DIRECTORY/tls-cert" 2>/dev/null
if [ "${4:-0}" != 0 ]; then
 exec /opt/studio-assist/node "$PWD/operator/chat/service.mjs" "$1" "$2" "$3" "$4"
fi
exec /opt/studio-assist/node "$PWD/operator/day/issuer.mjs" "$1" "$2" "$3"
