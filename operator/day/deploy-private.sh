#!/bin/sh
# From the repo root on the operator Mac. A new disposable systemd unit on an operator-managed host.
# Expects an existing private Tailscale route and a pinned SSH identity.
set -eu
[ "$#" -eq 6 ] || [ "$#" -eq 7 ] || { echo 'usage: deploy-private.sh ssh-host private-ip peer-ip port instance new-public-directory' >&2; exit 2; }
remote=$1
ip=$2
mini=$3
port=$4
unit=$5
dir=$6
cutoff=${7:-0}
case "$cutoff" in *[!0-9]*) exit 2;; esac
case "$remote" in -*|*[!A-Za-z0-9._-]*) exit 2;; esac
case "$ip$mini$port" in *[!0-9.]*) exit 2;; esac
case "$unit" in studio-mini-[a-z0-9]*) ;; *) exit 2;; esac
case "$unit" in *[!a-z0-9-]*) exit 2;; esac
[ "$port" -ge 1025 ] && [ "$port" -le 65535 ]
mkdir -m 700 "$dir"
export COPYFILE_DISABLE=1
if [ "$cutoff" != 0 ];then
 tar -cf "$dir/source.tar" operator/provider.mjs operator/day/start.sh operator/chat/service.mjs studio/程序/src/desk/agent-wire.mjs 'studio/程序/src/desk/protocol.mjs'
else
 tar -cf "$dir/source.tar" operator/provider.mjs operator/day/start.sh operator/day/issuer.mjs 'studio/程序/src/projects/archive/recipe.mjs'
fi
sum=$(shasum -a 256 "$dir/source.tar" | cut -c 1-64)
on_server(){
 /usr/bin/ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 "$remote" "$@"
}
on_server "set -eu; umask 077; mkdir ~/$unit; cat > ~/$unit/issuer.tar" < "$dir/source.tar"
on_server "/bin/sh -se -- $unit $ip $mini $port $sum $cutoff" <<'ON_SERVER'
set -eu
name=$1
bind=$2
peer=$3
port=$4
digest=$5
cutoff=$6
limit=26h
module=operator/day/issuer.mjs
schema=studio/程序/src/projects/archive/recipe.mjs
if [ "$cutoff" != 0 ];then
 ttl=$((cutoff/1000-$(date +%s)))
 test "$ttl" -gt 0 && test "$ttl" -le 86400 || exit 2
 limit="$((ttl+1))s"
 module=operator/chat/service.mjs
 schema=studio/程序/src/desk/protocol.mjs
fi
test "$(tailscale ip -4)" = "$bind"
test -z "$(ss -H -ltn 'sport = :'$port)"
test -x /opt/studio-assist/node
sudo -n test -s /etc/studio-assist/provider.key
work="/run/$name-src"
sudo -n mkdir -m 0755 "$work"
printf '%s  %s\n' "$digest" "$HOME/$name/issuer.tar" | sha256sum -c -
# Install only the selected modules as read-only files.
mkdir "$HOME/$name/source"
tar -xf "$HOME/$name/issuer.tar" -C "$HOME/$name/source"
extra=''
if [ "$cutoff" != 0 ]; then extra=studio/程序/src/desk/agent-wire.mjs; fi
for f in operator/provider.mjs operator/day/start.sh "$module" "$schema" $extra; do
 sudo -n install -D -o root -g root -m 0644 "$HOME/$name/source/$f" "$work/$f"
done
sudo -n systemd-run --unit="$name" --collect --service-type=exec \
 --property=RuntimeMaxSec="$limit" --property=RuntimeDirectory="$name" --property=RuntimeDirectoryMode=0700 \
 --property=DynamicUser=yes --property=PrivateTmp=yes --property=NoNewPrivileges=yes \
 --property=PrivateDevices=yes --property=ProtectSystem=strict --property=ProtectHome=yes \
 --property=ProtectKernelTunables=yes --property=ProtectControlGroups=yes --property=UMask=0077 \
 --property=MemoryMax=240M --property=CPUQuota=20% --property=TasksMax=48 \
 --property=EnvironmentFile=/etc/studio-assist/provider.env --property=WorkingDirectory="$work" --property=LoadCredential=provider:/etc/studio-assist/provider.key \
 /bin/sh "$work/operator/day/start.sh" "$bind" "$peer" "$port" "$cutoff"
i=0
until ss -H -ltn 'sport = :'$port | grep -Fq "$bind:$port"; do
 i=$((i+1)); [ "$i" -lt 12 ] || { echo 'not listening';exit 3; }
 sleep 1
done
systemctl is-active "$name"
ss -H -ltn 'sport = :'$port
systemctl show studio-assist --property=ActiveState,MainPID
ON_SERVER
on_server "sudo -n cat /run/$unit/tls-cert" > "$dir/tls.crt"
node --input-type=module - "$dir" "$ip" "$port" "$cutoff" <<'PUBLIC_CONFIG'
import {readFileSync,writeFileSync} from 'node:fs'
import {X509Certificate} from 'node:crypto'
const [dir,ip,port,expiry]=process.argv.slice(2)
const c=new X509Certificate(readFileSync(dir+'/tls.crt'))
if(!c.checkIP(ip))throw Error('certificate address mismatch')
writeFileSync(dir+'/public.json',JSON.stringify({ip,port:+port,cert:c.toString(),...(+expiry?{until:+expiry,acceptance:true}:{})})+'\n',{mode:0o600,flag:'wx'})
console.log('Certificate verified for private service.')
PUBLIC_CONFIG
