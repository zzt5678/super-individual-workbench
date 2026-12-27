// Commands and files that could cost the boss a machine or the data on it. They get a card of their own, also in the middle
// of a job he agreed to. This is a reminder and not a wall: whoever wants to get around it can. In doubt it asks.
import {posix} from 'node:path'
const GONE='会删掉文件，删了找不回来',DATA='会删掉数据库里的数据',LOGIN='会改动谁能登录这台设备，弄错了可能再也连不上',NET='会改动网络或防火墙，弄错了可能再也连不上'
const HARM=[
 [/\b(?:mkfs(?:\.\w+)?|wipefs|fdisk|sfdisk|sgdisk|parted|pvremove|vgremove|lvremove|diskutil\s+(?:erase\w*|partition\w*|apfs\s+delete\w*))\b|\b(?:zfs|zpool)\s+destroy\b|\bbtrfs\s+subvolume\s+delete\b|\bdd\b[^\n]*\bof=\/dev\/|>\s*\/dev\/(?:sd|nvme|vd|disk)/i,'会清空、删掉或改动硬盘分区'],
 [/\b(?:shutdown|reboot|poweroff|halt)\b|\b(?:tel)?init\s+[06]\b|\bsystemctl\s+(?:-\S+\s+)*(?:reboot|poweroff|halt)\b/i,'会让这台设备关机或重启'],
 [/\bfind\b[^\n]*\s-delete\b|\bgit\s+clean\s+-\w*f|\b(?:shred|unlink)\b|\brsync\b[^\n;|&]*\s--delete|\brclone\s+(?:-\S+\s+)*(?:sync|delete|purge)\b|\brmtree\s*\(|\bsynoshare\s+--del\b/,GONE],
 [/\bgit\s+(?:-C\s+\S+\s+)?(?:reset\b[^\n;|&]*\s--hard\b|(?:checkout|restore)\s+(?:-f\s+|--\s+)?\.(?=$|[\s;|&"']))/,'会丢掉那边改过、还没有提交的内容'],
 // A file emptied by a redirect from nothing, or from /dev/null. `cmd &> log` is not one.
 [/(?:^|[;\n]|&&|\|\||\b(?:cat|cp)\s+\/dev\/null|(?:^|[\s;&|])(?::|true|echo(?:\s+-n)?(?:\s+(?:""|''))?))[ \t]*>\|?[ \t]*["']?(?!["']?(?:\/dev\/null|\/tmp\/|&))[\w./~$]|\bcp\s+(?:-\S+\s+)*\/dev\/null\s|\btruncate\s+(?:-s\s*|--size[= ])0/,'会把一个文件清空，原来的内容找不回来'],
 [/\bdrop\s+(?:database|table|schema|user|role|collection)\b|\btruncate\s+(?:table\s+|only\s+)?["'`]?[a-z_]\w*|\bdelete\s+from\s+[\w."'`[\]]+?["'`]?\s*(?:;|"|'|$|\n|where\s+(?:1\s*=\s*1\b|true\b|1\s*(?:;|"|'|$|\n)))|\bupdate\s+[\w."'`[\]]+\s+set\s(?![^;]*\bwhere\b)|\balter\s+table\b[^;]{0,500}?\sdrop\s+(?!constraint|index|key|default|primary|foreign|check|not\b)|\.(?:deleteMany|remove)\(\s*\{\s*\}\s*\)|\bdropDatabase\b|\.drop\(\)|\bflush(?:all|db)\b|\bdropdb\b|\bmysqladmin\b[^\n;|&]*\sdrop\b/i,DATA],
 [/\b(?:docker|podman)\b[^\n;|&]*\s(?:system|volume|image|container|builder)\s+(?:prune|rm|remove)\b|\b(?:docker|podman)\s+rm\s+[^\n;|&]*-\w*v|\bcompose\b[^\n;|&]*\sdown\b[^\n;|&]*\s(?:-\w*v\w*|--volumes)\b|\bkubectl\s[^\n;|&]*\bdelete\b/,'会删掉容器或者它们存的数据'],
 [/\bapt(?:-get)?\s+(?:-\S+\s+)*purge\b|\s--purge\b/,'会卸掉程序，连它的设置和数据一起清掉'],
 [/(?<!\/etc\/)\b(?:userdel|deluser|usermod|useradd|adduser|passwd|gpasswd|chpasswd|visudo)\b|authorized_keys|sshd_config|\bsystemctl\s+(?:-\S+\s+)*(?:stop|disable|mask|restart|kill)\s+(?:[^\n;|&]*\s)?sshd?(?:\.\w+)?(?=$|[\s;|&"'])|\bservice\s+sshd?\s+(?:stop|restart)|\/init\.d\/sshd?\s+(?:stop|restart)|\b(?:pkill|killall)\b[^\n;|&]*\bsshd\b|\bsetremotelogin\b|\bch(?:mod|own)\s+(?:-\S+\s+)*(?:-\w*R\w*|--recursive)\s+(?:-\S+\s+)*\S+\s+(?:\/|~)(?:etc|usr|var|home|root|bin)?\/?\*?(?=$|[\s;|&"'])/,LOGIN],
 [/\biptables\b|\bnft\s+(?:flush|delete|add)|\bufw\s+(?:-\S+\s+)*(?:enable|disable|reset|deny|delete|default|reject|limit)\b|\bfirewall-cmd\b|\bnetplan\s+(?:apply|set)\b|\bnmcli\s+(?:-\S+\s+)*(?:c\w*\s+(?:down|del\w*|mod\w*)|d\w*\s+(?:dis\w*|del\w*)|n\w*\s+off|r\w*\s+\w+\s+off)\b|\bip\s+(?:link|addr|route)\s+(?:del|flush|set)|\bifconfig\b[^\n]*\bdown\b|\bsystemctl\s+(?:-\S+\s+)*(?:stop|disable|mask|restart)\s+(?:[^\n;|&]*\s)?(?:NetworkManager|networking|network|systemd-networkd)\b/,NET]
]
// Where a new file changes who gets in, or whether the machine still starts and answers.
const PLACES=[
 [/authorized_keys|(?:^|\/)\.ssh(?:\/|$)|\/etc\/(?:ssh|sudoers(?:\.d)?|pam\.d|passwd-?|shadow-?|group-?|gshadow-?|security)(?:\/|$)/i,LOGIN],
 [/\/etc\/(?:netplan|network|NetworkManager|systemd\/network|ufw|iptables|nftables\.conf|firewalld|resolv\.conf|hosts\.(?:allow|deny))(?:\/|$)/i,NET],
 [/\/etc\/(?:fstab|default\/grub)$|^\/(?:boot|proc|sys)(?:\/|$)|^\/dev\/(?!null$|std|tty|fd\/|shm\/)/i,'会改动这台设备怎么启动，弄错了可能开不了机'],
 [/\/etc\/crontab$|\/var\/spool\/cron(?:\/|$)/i,'会换掉这台设备上原有的定时任务']
]
export const harmAt=path=>{const p=String(path).trim();return PLACES.find(([re])=>re.test(p)||re.test(posix.normalize(p)))?.[1]||''}
// What rm may take without a question: the places for things to throw away, and what a build makes again.
const spare=t=>!/\.\.|\$/.test(t)&&(/^\/(?:var\/)?tmp\/[^/]/.test(t)||/(?:^|\/)(?:node_modules|\.next|\.nuxt|__pycache__|\.cache)\/?$/.test(t)&&!t.includes('*')||/^(?:\.\/)?(?:dist|build|target)\/?$/.test(t))
function erases(text){
 // `docker rm`, `git rm` and `docker run --rm` are other commands.
 const re=/(?<![\w.-])(?<!\b(?:docker|podman|compose|container|image|volume|network|git|npm|pnpm|yarn)\s+)rm(?=\s|$)([^\n;|&)`]*)/g
 for(const m of text.matchAll(re)){
  const words=(m[1].replace(/\d*>>?\s*\S*/g,' ').match(/"[^"]*"|'[^']*'|\S+/g)||[]).map(w=>w.replace(/["']/g,'')).filter(Boolean),at=words.filter(w=>!w.startsWith('-'))
  if(at.length?!at.every(spare):/\bxargs\b[^\n;|&]*$/.test(text.slice(0,m.index)))return true
 }
 return false
}
// `crontab -` and `crontab <file>` put a new list in the place of the whole old one, unless the old one was read first.
const timetable=t=>/\bcrontab\s+(?:-u\s+\S+\s+)?-r\b/.test(t)||!/\bcrontab\s+(?:-u\s+\S+\s+)?-l\b/.test(t)&&/(?<!\/etc\/)\bcrontab\s+(?:-u\s+\S+\s+)?(?:-(?=$|[\s;|&"')])|[^-\s;|&<>"')])/.test(t)
// Written over one of those places from inside a command.
const over=t=>{for(const m of t.matchAll(/(?:>\|?\s*|\btee\s+(?:-\S+\s+)*|\bsed\s+(?:-\S+\s+)*-i[^\n;|&]*\s|\b(?:cp|mv|install|ln|rsync)\s[^\n;|&]*\s)["']?((?:~|\/)[^\s"';|&)]+)/g)){const h=harmAt(m[1]);if(h)return h}return ''}
// Only looking, whatever words stand in it: 「grep reboot syslog」 restarts nothing. A copy next to the file is what is asked
// for before a change. Left are the parts of a line that do something; where such a part writes to is still looked at.
const PART=String.raw`(?:"[^"\x60$\\]*"|'[^']*'|\\[^"'\n]|[^\n;|&<>"'\x60$()\\])*`,DONE=String.raw`(?=\s*(?:$|[\n;|&)<>]|\d>))`
const LOOKING=new RegExp(String.raw`(^|[\n;|&(]|\$\()(\s*(?:sudo\s+(?:-n\s+)?)?)(?:(?:cat|head|tail|less|[ef]?grep|zgrep|ls|stat|wc|last|who|w|getent|which|whereis|man|diff)(?=\s)(?!${PART}\/dev\/null\s*>)${PART}|find\s(?![^\n]{0,2000}\s-(?:delete|exec|ok|fprint|fls))${PART}|sed\s+-n(?=\s)(?![^\n;|&]{0,2000}\s-(?:\w*i|-in-place))${PART}|(?:ip6?tables(?:-save)?|nft)(?:\s+(?:-t\s+\w+|-[LSnvx]+|--list(?:-rules)?|--line-numbers|list\s+[\w ]+|[A-Z][A-Z-]*(?=\s|$)))*${DONE}|firewall-cmd(?:\s+--(?:list|get|query|info|state|permanent|zone)[\w-]*(?:=\S+)?)+${DONE}|(?:s?fdisk|sgdisk|parted)(?=[^\n;|&<>]{0,200}\s(?:-[lp]|--list|print)(?=$|[\s;|&)]))(?:\s+(?:-[lps]|--list|print|\/dev\/\w+))+${DONE}|passwd\s+(?:-S|--status)(?:\s+[\w-]+)?${DONE}|cp\s+(?:-\w+\s+)*(["']?)([^\s"';|&<>]+)\3\s+\3\4[._~-](?:[\w.~:+-]|\$\(date[^()]*\))*\3${DONE})`,'g')
export function harm(command){
 const t=String(command??'').replace(LOOKING,'$1$2seen ');return HARM.find(([re])=>re.test(t))?.[1]||(erases(t)?GONE:'')||(timetable(t)?'会换掉或清空这台设备上原有的定时任务':'')||over(t)
}
// A file that is going to be run is read like a command. A page or a program's source with such words in it is left alone.
const SCRIPT=/\.(?:sh|bash|zsh|command|sql|service|timer|cron)$|(?:^|\/)(?:cron\.\w+|init\.d)\/[^/]+$/i
export const harmIn=(path,text)=>SCRIPT.test(String(path))||/^#!/.test(text)?harm(text):''
