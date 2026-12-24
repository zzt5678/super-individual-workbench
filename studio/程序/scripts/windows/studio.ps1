# 设计所工作台 Windows 启动/关闭脚本（由同目录上两级的 .bat 调用）。
# 找不到 Node.js 24 时，说明后征得同意，再把官方 Node 下载到数据文件夹的 runtime\ 下（不需要管理员权限）。
# 注意：此脚本未在 Windows 实机上验证。
param([ValidateSet('start','stop','status')][string]$Mode = 'start')
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Program = (Resolve-Path (Join-Path $Here '..\..')).Path
$Data = if ($env:STUDIO_DATA) { $env:STUDIO_DATA } else { Join-Path $env:APPDATA 'StudioWorkbench' }
$Version = 'v24.24.0'
# SHA-256 from https://nodejs.org/dist/v24.24.0/SHASUMS256.txt (checked 2026-12-20).
$Sha = @{ 'win-x64' = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'; 'win-arm64' = 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f' }
$Mirrors = @('https://nodejs.org/dist', 'https://cdn.npmmirror.com/binaries/node', 'https://mirrors.cloud.tencent.com/nodejs-release')

function Test-Node([string]$Path) {
  if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return $false }
  try { & $Path -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" 2>$null | Out-Null; return ($LASTEXITCODE -eq 0) } catch { return $false }
}
function Find-Node {
  $candidates = @()
  $runtime = Join-Path $Data 'runtime'
  if (Test-Path -LiteralPath $runtime) { $candidates += Get-ChildItem -LiteralPath $runtime -Directory | ForEach-Object { Join-Path $_.FullName 'node.exe' } }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $candidates += $cmd.Source }
  if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe') }
  if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe') }
  foreach ($p in $candidates) { if (Test-Node $p) { return $p } }
  return $null
}
function Install-Node {
  # Official Node.js 24 builds are 64-bit only and need Windows 10 or later: say so before downloading.
  if (($env:PROCESSOR_ARCHITECTURE -eq 'x86' -and -not $env:PROCESSOR_ARCHITEW6432) -or [Environment]::OSVersion.Version.Major -lt 10) {
    Write-Host ''
    Write-Host '这台电脑的系统太旧：工作台需要 64 位的 Windows 10 或更新的系统。请联系维护人。'
    return $null
  }
  $plat = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
  $file = "node-$Version-$plat.zip"
  Write-Host ''
  Write-Host '工作台需要 Node.js 24 才能运行，这台电脑上还没有。'
  Write-Host "可以从 Node.js 官方下载 $Version（约 30 MB），只放在工作台自己的数据文件夹里："
  Write-Host "  $Data\runtime"
  Write-Host '不需要管理员权限，不会改动系统里的其他程序。下载后会核对官方公布的校验值，对不上就不用。'
  $answer = Read-Host '要现在下载吗？输入 y 后回车（直接回车则取消）'
  if ($answer -notmatch '^[yY]') { Write-Host '已取消。也可以请维护人帮你装好 Node.js 24。'; return $null }
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('studio-node-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $zip = Join-Path $tmp $file
  $ok = $false
  foreach ($m in $Mirrors) {
    Write-Host ('正在从 ' + ([Uri]$m).Host + ' 下载…')
    try {
      $ProgressPreference = 'SilentlyContinue'
      Invoke-WebRequest -UseBasicParsing -Uri "$m/$Version/$file" -OutFile $zip -TimeoutSec 900
      if ((Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLower() -eq $Sha[$plat]) { $ok = $true; break }
      Write-Host '这个地址下载的文件校验值不对，换一个地址再试。'
    } catch { Write-Host '这个地址暂时连不上，换一个地址再试。' }
  }
  if (-not $ok) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue; Write-Host '没能下载到完整的 Node.js。请检查网络后再试一次，或联系维护人。'; return $null }
  $runtime = Join-Path $Data 'runtime'
  New-Item -ItemType Directory -Force -Path $runtime | Out-Null
  Expand-Archive -LiteralPath $zip -DestinationPath $runtime -Force
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  $node = Join-Path $runtime "node-$Version-$plat\node.exe"
  if (-not (Test-Node $node)) { Write-Host '下载的 Node.js 不能运行，请联系维护人。'; return $null }
  Write-Host '已准备好。'
  return $node
}

$node = Find-Node
if (-not $node) {
  if ($Mode -ne 'start') { Write-Host '没有找到 Node.js，工作台应该没有在运行。'; exit 0 }
  $node = Install-Node
  if (-not $node) { exit 1 }
}
$local = Join-Path $Program 'src\local.mjs'
$output = & $node $local $Mode
$code = $LASTEXITCODE
if ($code -ne 0) { exit $code }
if ($Mode -eq 'start') {
  $url = @($output)[-1]
  if ($url -notmatch '^http://127\.0\.0\.1:\d+/__enter\?code=') { Write-Host '没有拿到打开链接，请再试一次。'; exit 1 }
  Start-Process $url
} else {
  $output | ForEach-Object { Write-Host $_ }
}
exit 0
