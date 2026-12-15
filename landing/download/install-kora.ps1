# Kora Learning installer for Windows.
#   irm https://koramind.space/install.ps1 | iex
# or double-click install-kora.cmd (runs this script with -ExecutionPolicy Bypass).
# Touches only <vault>\.obsidian\plugins\kora-learning\ and <vault>\.obsidian\community-plugins.json. No admin rights.
$ErrorActionPreference = 'Stop'
$ZipUrl = if ($env:KORA_ZIP_URL) { $env:KORA_ZIP_URL } else { 'https://koramind.space/download/kora-learning.zip' }
$PluginId = 'kora-learning'

$ui = ''
try { $ui = (Get-UICulture).Name } catch {}
try { if (-not $ui) { $ui = (Get-Culture).Name } } catch {}
$Ru = $ui -like 'ru*'
function T([string]$r, [string]$e) { if ($Ru) { $r } else { $e } }

Write-Host (T 'Установка Kora Learning для Obsidian' 'Installing Kora Learning for Obsidian')
Write-Host ''

# ---- find vaults
$vaults = New-Object System.Collections.Generic.List[string]
$cfg = Join-Path $env:APPDATA 'obsidian\obsidian.json'
if (Test-Path -LiteralPath $cfg) {
  try {
    $data = Get-Content -LiteralPath $cfg -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($data.vaults) {
      foreach ($p in $data.vaults.PSObject.Properties) {
        $vp = $p.Value.path
        if ($vp -and (Test-Path -LiteralPath $vp -PathType Container) -and -not $vaults.Contains($vp)) { $vaults.Add($vp) }
      }
    }
  } catch {}
}

$targets = @()
if ($vaults.Count -eq 1) {
  $targets = @($vaults[0])
  Write-Host ((T 'Найдено хранилище: ' 'Found vault: ') + $vaults[0])
} elseif ($vaults.Count -gt 1) {
  Write-Host (T 'Найдены хранилища Obsidian:' 'Found Obsidian vaults:')
  for ($i = 0; $i -lt $vaults.Count; $i++) { Write-Host ('  {0}) {1}' -f ($i + 1), $vaults[$i]) }
  Write-Host ('  a) ' + (T 'все' 'all'))
  Write-Host ('  p) ' + (T 'указать путь вручную' 'enter a path manually'))
  $ans = (Read-Host (T 'Куда установить? [номер, a или p]' 'Where to install? [number, a or p]')).Trim()
  if ($ans -match '^(a|A|all|все|Все)$') { $targets = @($vaults) }
  elseif ($ans -match '^(p|P)$') { }
  elseif ($ans -match '^\d+$' -and [int]$ans -ge 1 -and [int]$ans -le $vaults.Count) { $targets = @($vaults[[int]$ans - 1]) }
  else { Write-Host (T 'Не понял выбор.' 'Did not understand the choice.'); exit 1 }
}

if ($targets.Count -eq 0) {
  if ($vaults.Count -eq 0) { Write-Host (T 'Не удалось найти хранилища Obsidian автоматически.' 'Could not find Obsidian vaults automatically.') }
  $p = (Read-Host (T 'Введите путь к папке хранилища Obsidian' 'Enter the path to your Obsidian vault folder')).Trim().Trim('"')
  if (-not (Test-Path -LiteralPath $p -PathType Container)) { Write-Host ((T 'Такой папки нет: ' 'No such folder: ') + $p); exit 1 }
  $targets = @($p)
}

# ---- download
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('kora-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Write-Host (T 'Скачиваю плагин с koramind.space…' 'Downloading the plugin from koramind.space…')
  $zip = Join-Path $tmp 'kora-learning.zip'
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $ZipUrl -OutFile $zip -UseBasicParsing
  } catch { Write-Host (T 'Не удалось скачать плагин.' 'Could not download the plugin.'); exit 1 }
  $x = Join-Path $tmp 'x'
  Expand-Archive -LiteralPath $zip -DestinationPath $x -Force
  $src = Join-Path $x $PluginId
  if (-not (Test-Path -LiteralPath (Join-Path $src 'main.js')) -or -not (Test-Path -LiteralPath (Join-Path $src 'manifest.json'))) {
    Write-Host (T 'Архив повреждён.' 'The archive is damaged.'); exit 1
  }

  $names = @()
  foreach ($v in $targets) {
    $obs = Join-Path $v '.obsidian'
    $dir = Join-Path (Join-Path $obs 'plugins') $PluginId
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    foreach ($f in @('main.js', 'manifest.json', 'styles.css')) {
      $s = Join-Path $src $f
      if (Test-Path -LiteralPath $s) { Copy-Item -LiteralPath $s -Destination (Join-Path $dir $f) -Force }
    }
    $cp = Join-Path $obs 'community-plugins.json'
    $list = @()
    if (Test-Path -LiteralPath $cp) {
      $raw = Get-Content -LiteralPath $cp -Raw -Encoding UTF8
      if ($raw -and $raw.Trim()) {
        try { $parsed = $raw | ConvertFrom-Json } catch { Write-Host ((T 'Не удалось прочитать ' 'Could not read ') + $cp); exit 1 }
        if ($null -ne $parsed) { $list = @($parsed) }
      }
    }
    if ($list -notcontains $PluginId) { $list = @($list) + $PluginId }
    # Windows PowerShell 5.1 turns a one-item array into a bare string, so build the JSON array explicitly.
    $items = @($list | ForEach-Object { ConvertTo-Json -InputObject ([string]$_) })
    $json = if ($items.Count) { "[`r`n  " + ($items -join ",`r`n  ") + "`r`n]" } else { '[]' }
    [IO.File]::WriteAllText($cp, $json + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
    Write-Host ((T 'Установлено в: ' 'Installed to: ') + $dir)
    $names += (Split-Path -Leaf $v.TrimEnd('\', '/'))
  }
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host (T 'Готово! Перезапустите Obsidian и убедитесь, что безопасный режим (Restricted mode) выключен: Settings → Community plugins.' 'Done! Restart Obsidian and make sure Restricted mode is off: Settings → Community plugins.')
Write-Host (T 'Затем откройте Settings → Kora Learning и выберите свой API-ключ или режим Kora с бесплатным стартом.' 'Then open Settings → Kora Learning and choose your own API key or Kora mode with a free start.')

if ($names.Count -eq 1) {
  $ans = ''
  try { $r = Read-Host (T 'Открыть это хранилище в Obsidian? [y/N]' 'Open this vault in Obsidian? [y/N]'); if ($r) { $ans = $r.Trim() } } catch {}
  if ($ans -match '^(y|Y|yes|д|Д|да|Да)$') {
    Start-Process ('obsidian://open?vault=' + [uri]::EscapeDataString($names[0]))
  }
}
