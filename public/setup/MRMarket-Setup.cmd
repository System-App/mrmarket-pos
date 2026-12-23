<# : batch portion
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f='%~f0'; iex ((Get-Content -LiteralPath $f -Encoding UTF8) -join [Environment]::NewLine)"
exit /b
#>

# ---------------------------------------------------------------------------
# MR Market - Windows setup (this file is both a batch file and a PowerShell
# script: Windows runs the batch part, which runs the rest in PowerShell).
# - Uses Google Chrome, or Microsoft Edge (built into Windows) when Chrome is
#   missing, with its own profile and the backups on drive D: (or C: if there
#   is no D: drive), so they survive a Windows reinstall on C:.
# - Creates "MR Market" shortcuts on the desktop, in the Start menu and in the
#   Startup folder (opens by itself after Windows starts, with or without a
#   Windows password).
# - Starts the browser with --kiosk-printing, so receipts print without a dialog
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
  $Backup = Join-Path $Base 'Backup'

  # 2) Find the browser: Google Chrome, or Microsoft Edge (part of Windows 10/11)
  #    when Chrome is missing. Each browser keeps its own profile folder, and the
  #    one used first is kept on every later run, so the system's data is never
  #    left behind in a profile the shortcuts no longer open.
  function Find-Exe([string]$exe, [string]$relative) {
    $c = @()
    foreach ($key in "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe", "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe") {
      $p = (Get-ItemProperty -Path $key -ErrorAction SilentlyContinue).'(default)'
      if ($p) { $c += $p }
    }
    foreach ($root in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
      if ($root) { $c += (Join-Path $root $relative) }
    }
    $c | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  }
  $ChromeExe = Find-Exe 'chrome.exe' 'Google\Chrome\Application\chrome.exe'
  $EdgeExe   = Find-Exe 'msedge.exe' 'Microsoft\Edge\Application\msedge.exe'

  $Marker = Join-Path $Base 'browser.txt'
  $Used = ''
  if (Test-Path -LiteralPath $Marker) { $Used = (Get-Content -LiteralPath $Marker -Raw).Trim() }
  if (-not $Used -and (Test-Path -LiteralPath (Join-Path $Base 'Chrome\Local State'))) { $Used = 'chrome' }

  if ($Used -eq 'chrome' -or $Used -eq 'edge') { $Kind = $Used }
  elseif ($ChromeExe) { $Kind = 'chrome' }
  elseif ($EdgeExe) { $Kind = 'edge' }
  else {
    Say "Google Chrome یان Microsoft Edge نەدۆزرایەوە.`n`nسەرەتا Chrome دابمەزرێنە (google.com/chrome)، پاشان ئەم فایلە دووبارە بکەرەوە." 'Warning'
    exit 1
  }
  if ($Kind -eq 'chrome') { $Browser = $ChromeExe; $BrowserName = 'Google Chrome'; $ProfileDir = Join-Path $Base 'Chrome' }
  else { $Browser = $EdgeExe; $BrowserName = 'Microsoft Edge'; $ProfileDir = Join-Path $Base 'Edge' }
  if (-not $Browser) {
    # The system's data already lives in this browser's profile: switching would show an empty system.
    Say "داتای سیستەمەکە لە $BrowserName دایە، بەڵام ئەم وێبگەڕە نەدۆزرایەوە.`n`nسەرەتا $BrowserName دابمەزرێنەوە، پاشان ئەم فایلە دووبارە بکەرەوە." 'Warning'
    exit 1
  }
  New-Item -ItemType Directory -Force -Path $ProfileDir, $Backup | Out-Null
  Set-Content -LiteralPath $Marker -Value $Kind -Encoding ASCII

  # 3) Icon (if there is no internet, the browser's icon is used).
  $Icon = Join-Path $Base 'mrmarket.ico'
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $IconUrl -OutFile $Icon -UseBasicParsing -TimeoutSec 30
  } catch { }
  if (-not (Test-Path -LiteralPath $Icon)) { $Icon = "$Browser,0" }

  # 4) Shortcuts.
  $BrowserArgs = @(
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
    $lnk.TargetPath = $Browser
    $lnk.Arguments = $BrowserArgs
    $lnk.WorkingDirectory = Split-Path -Parent $Browser
    $lnk.IconLocation = $Icon
    $lnk.Description = 'MR Market'
    $lnk.WindowStyle = 3
    $lnk.Save()
  }

  # 5) A short note next to the backups.
  $note = @"
MR Market
Browser:     $BrowserName
Profile:     $ProfileDir
Backups:     $Backup
Open the system with the "MR Market" icon on the desktop.
"@
  Set-Content -LiteralPath (Join-Path $Base 'README.txt') -Value $note -Encoding UTF8

  Say ("ئامادەیە ✔`n`n" +
       "• ئایکۆنی «MR Market» لەسەر دێسکتۆپ دروست کرا.`n" +
       "• کاتێک ویندۆز دەکرێتەوە، سیستەمەکە خۆی دەکرێتەوە.`n" +
       "• وێبگەڕ: $BrowserName`n" +
       "• فۆڵدەری باک-ئەپ: $Backup`n`n" +
       "ئێستا ئایکۆنی MR Market بکەرەوە. لە کاتی دامەزراندندا ئەم فۆڵدەرە بۆ باک-ئەپ هەڵبژێرە.")
  Start-Process -FilePath $Browser -ArgumentList $BrowserArgs
}
catch {
  Say ("هەڵەیەک ڕوویدا:`n" + $_.Exception.Message) 'Error'
  exit 1
}
