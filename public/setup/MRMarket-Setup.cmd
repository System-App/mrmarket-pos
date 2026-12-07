<# : batch portion
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f='%~f0'; iex ((Get-Content -LiteralPath $f -Encoding UTF8) -join [Environment]::NewLine)"
exit /b
#>

# ---------------------------------------------------------------------------
# MR Market - Windows setup (this file is both a batch file and a PowerShell
# script: Windows runs the batch part, which runs the rest in PowerShell).
# - Keeps the system's own Chrome profile and backups on drive D: (or C: if
#   there is no D: drive), so they survive a Windows reinstall on C:.
# - Creates "MR Market" shortcuts on the desktop, in the Start menu and in the
#   Startup folder (opens by itself after Windows starts, with or without a
#   Windows password).
# - Starts Chrome with --kiosk-printing, so receipts print without a dialog
#   once printing is turned on in the system's settings.
# Nothing else on the laptop is changed. Running it again is safe.
# ---------------------------------------------------------------------------
$ErrorActionPreference = 'Stop'
$AppUrl  = 'https://system-app.github.io/mrmarket-pos/'
$IconUrl = 'https://system-app.github.io/mrmarket-pos/setup/mrmarket.ico'

Add-Type -AssemblyName System.Windows.Forms
function Say([string]$text, [string]$icon = 'Information') {
  [void][System.Windows.Forms.MessageBox]::Show($text, 'MR Market', 'OK', $icon)
}

try {
  # 1) Where to keep the data: D: when it is a local fixed disk.
  $d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='D:'" -ErrorAction SilentlyContinue
  if ($d -and $d.DriveType -eq 3) { $Base = 'D:\MR Market' } else { $Base = Join-Path $env:SystemDrive 'MR Market' }
  $ProfileDir = Join-Path $Base 'Chrome'
  $Backup  = Join-Path $Base 'Backup'
  New-Item -ItemType Directory -Force -Path $ProfileDir, $Backup | Out-Null

  # 2) Find Google Chrome.
  $candidates = @()
  foreach ($root in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
    if ($root) { $candidates += (Join-Path $root 'Google\Chrome\Application\chrome.exe') }
  }
  foreach ($key in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
    $p = (Get-ItemProperty -Path $key -ErrorAction SilentlyContinue).'(default)'
    if ($p) { $candidates = @($p) + $candidates }
  }
  $Chrome = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  if (-not $Chrome) {
    Say "Google Chrome نەدۆزرایەوە.`n`nسەرەتا Chrome دابمەزرێنە (google.com/chrome)، پاشان ئەم فایلە دووبارە بکەرەوە." 'Warning'
    exit 1
  }

  # 3) Icon (if there is no internet, the Chrome icon is used).
  $Icon = Join-Path $Base 'mrmarket.ico'
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $IconUrl -OutFile $Icon -UseBasicParsing -TimeoutSec 30
  } catch { }
  if (-not (Test-Path -LiteralPath $Icon)) { $Icon = "$Chrome,0" }

  # 4) Shortcuts.
  $ChromeArgs = @(
    "--user-data-dir=`"$ProfileDir`"",
    "--app=$AppUrl",
    '--kiosk-printing',
    '--start-maximized',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-crash-restore-bubble',
    '--disable-features=Translate'
  ) -join ' '

  $shell = New-Object -ComObject WScript.Shell
  $targets = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) 'MR Market.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Programs')) 'MR Market.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Startup')) 'MR Market.lnk')
  )
  foreach ($t in $targets) {
    $lnk = $shell.CreateShortcut($t)
    $lnk.TargetPath = $Chrome
    $lnk.Arguments = $ChromeArgs
    $lnk.WorkingDirectory = Split-Path -Parent $Chrome
    $lnk.IconLocation = $Icon
    $lnk.Description = 'MR Market'
    $lnk.WindowStyle = 3
    $lnk.Save()
  }

  # 5) A short note next to the backups.
  $note = @"
MR Market
Chrome data: $ProfileDir
Backups:     $Backup
Open the system with the "MR Market" icon on the desktop.
"@
  Set-Content -LiteralPath (Join-Path $Base 'README.txt') -Value $note -Encoding UTF8

  Say ("ئامادەیە ✔`n`n" +
       "• ئایکۆنی «MR Market» لەسەر دێسکتۆپ دروست کرا.`n" +
       "• کاتێک ویندۆز دەکرێتەوە، سیستەمەکە خۆی دەکرێتەوە.`n" +
       "• فۆڵدەری باک-ئەپ: $Backup`n`n" +
       "ئێستا ئایکۆنی MR Market بکەرەوە. لە کاتی دامەزراندندا ئەم فۆڵدەرە بۆ باک-ئەپ هەڵبژێرە.")
  Start-Process -FilePath $Chrome -ArgumentList $ChromeArgs
}
catch {
  Say ("هەڵەیەک ڕوویدا:`n" + $_.Exception.Message) 'Error'
  exit 1
}
