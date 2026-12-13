#requires -Version 5.1
<#
  ActiveAnalog - Wear OS emulator end-to-end verification (PowerShell 5.1+).
  Run with: powershell -ExecutionPolicy Bypass -File tests/e2e-emulator.ps1
#>
$ErrorActionPreference = 'Stop'

function Fail($msg){ Write-Host "E2E FAIL: $msg" -ForegroundColor Red; exit 1 }
function Ok($msg){ Write-Host "E2E OK: $msg" -ForegroundColor Green }

# ------------------------------- state -------------------------------------
$warnings      = @()
$startedByUs   = $false
$proc          = $null
$adb           = $null
$emu           = $null
$broadcastResult = 'NOT_RUN'
$installState  = 'PENDING'
$logcatFatal   = 0
$interactiveBytes = 0
$ambientBytes  = 0
$hardFail      = $false
$failureMessage = ''

# Abort the main try-block; finally still performs cleanup. Fail() is reserved
# for the terminal exit so cleanup is never skipped by an early exit.
function Abort($msg) {
  $script:failureMessage = $msg
  throw $msg
}

# Capture native-command stdout+stderr without letting native stderr trip EAP.
function Get-AdbOutput([string[]]$adbArgs) {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    return (& $adb @adbArgs 2>&1 | Out-String)
  } finally {
    $ErrorActionPreference = $old
  }
}

# Binary-safe screenshot: cmd.exe performs the raw '>' redirect so PowerShell
# never re-encodes the PNG bytes (Set-Content -Encoding Byte is unreliable).
function Save-Shot([string]$outPath) {
  $inner = '"' + $adb + '" exec-out screencap -p > "' + $outPath + '"'
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & cmd /c $inner } finally { $ErrorActionPreference = $old }
  if ($LASTEXITCODE -ne 0) { Abort "screencap failed for $outPath (exit $LASTEXITCODE)" }
}

trap {
  Write-Host "E2E FAIL (unhandled): $($_.Exception.Message)" -ForegroundColor Red
  try { if ($startedByUs -and $adb) { & $adb emu kill 2>&1 | Out-Null } } catch { }
  exit 1
}

try {
  # ---------------------------- 1. Paths -----------------------------------
  $repo = Split-Path -Parent $PSScriptRoot
  $apk  = Join-Path $repo 'app\build\outputs\apk\debug\app-debug.apk'
  $sdk  = $env:ANDROID_HOME
  if (-not $sdk) { $sdk = 'C:\Users\sasan\AppData\Local\Android\Sdk' }
  $adb  = Join-Path $sdk 'platform-tools\adb.exe'
  $emu  = Join-Path $sdk 'emulator\emulator.exe'
  $avd  = 'WearOS_Test_AVD'
  $pkg  = 'com.activeanalog.watchface'
  $previews = Join-Path $repo 'previews'
  if (-not (Test-Path $previews)) { New-Item -ItemType Directory -Path $previews | Out-Null }

  if (-not (Test-Path $adb)) { Abort "adb not found at $adb" }
  if (-not (Test-Path $emu)) { Abort "emulator not found at $emu" }
  Ok "Repo=$repo SDK=$sdk"

  # ---------------------------- 2. Build -----------------------------------
  if (-not (Test-Path $apk)) {
    Write-Host "APK not found; building with gradlew.bat assembleDebug ..."
    & (Join-Path $repo 'gradlew.bat') assembleDebug
    if ($LASTEXITCODE -ne 0) { Abort "assembleDebug failed (exit $LASTEXITCODE)" }
  }
  if (-not (Test-Path $apk)) { Abort "APK still missing after build: $apk" }
  Ok "APK available: $apk ($((Get-Item $apk).Length) bytes)"

  # ----------------------- 3. Device detection/start -----------------------
  $devicesOut = Get-AdbOutput @('devices')
  $deviceLine = @($devicesOut -split '\r?\n' |
    Where-Object { $_ -match '^emulator-\d+\s+device' } | Select-Object -First 1)
  if ($deviceLine.Count -gt 0 -and $deviceLine[0]) {
    $startedByUs = $false
    Ok "Reusing running emulator: $($deviceLine[0].Trim())"
  } else {
    Write-Host "No running emulator; starting AVD '$avd' ..."
    $proc = Start-Process -FilePath $emu -ArgumentList `
      '-avd', $avd, '-no-snapshot-save', '-gpu', 'swiftshader_indirect', `
      '-no-audio', '-no-boot-anim' -PassThru
    $startedByUs = $true
    Ok "Started emulator (PID $($proc.Id))"
  }

  # ---------------------------- 4. Boot wait -------------------------------
  Get-AdbOutput @('wait-for-device') | Out-Null
  $deadline = (Get-Date).AddSeconds(180)
  $boot = ''
  while ((Get-Date) -lt $deadline) {
    $boot = (Get-AdbOutput @('shell', 'getprop', 'sys.boot_completed')).Trim()
    if ($boot -eq '1') { break }
    Start-Sleep -Seconds 2
  }
  if ($boot -ne '1') {
    Abort "Emulator did not finish booting within 180s (last sys.boot_completed='$boot')"
  }
  Get-AdbOutput @('shell', 'input', 'keyevent', '82') | Out-Null
  Ok "Emulator booted (sys.boot_completed=1); keyguard dismiss sent"

  # ---------------------------- 5. Install ---------------------------------
  $installOut = Get-AdbOutput @('install', '-r', '-t', $apk)
  if ($LASTEXITCODE -ne 0) { Abort "adb install failed (exit $LASTEXITCODE): $($installOut.Trim())" }
  $pkgList = Get-AdbOutput @('shell', 'pm', 'list', 'packages', $pkg)
  if ($pkgList -notmatch [regex]::Escape("package:$pkg")) {
    Abort "Package $pkg not present after install; pm list output: $($pkgList.Trim())"
  }
  $installState = 'OK'
  Ok "Installed $pkg"

  # ---------------------------- 6. Logcat clear ----------------------------
  Get-AdbOutput @('logcat', '-c') | Out-Null

  # ---------------------- 7. Activate the watch face -----------------------
  $broadcastOut = Get-AdbOutput @(
    'shell', 'am', 'broadcast',
    '-a', 'com.google.android.wearable.app.DEBUG_SURFACE',
    '--es', 'operation', 'set-watchface',
    '--es', 'watchFaceId', $pkg
  )
  Write-Host '--- DEBUG_SURFACE broadcast output (verbatim) ---'
  Write-Host $broadcastOut
  Write-Host '--- end broadcast output ---'
  if ($broadcastOut -match 'Broadcast completed: result=0') {
    $broadcastResult = 'OK'
    Ok 'Watch-face activation broadcast succeeded (result=0)'
  } else {
    $broadcastResult = 'WARN'
    $msg = "DEBUG_SURFACE broadcast did not return result=0 (expected on some Wear OS 5 builds); output: $($broadcastOut.Trim())"
    Write-Warning $msg
    $warnings += $msg
  }
  Start-Sleep -Seconds 4

  # ---------------------------- 8. Logcat scan -----------------------------
  $log = Get-AdbOutput @('logcat', '-d', '-v', 'brief')
  $matchLines = @($log -split '\r?\n' |
    Where-Object { $_ -match '(?i)(watchface|wff).*(fatal|error|exception|parse|inflate|invalid)' })
  if ($matchLines.Count -gt 0) {
    Write-Host "--- matching logcat lines (showing up to 20 of $($matchLines.Count)) ---"
    $matchLines | Select-Object -First 20 | ForEach-Object { Write-Host $_ }
  }

  $lines = @($log -split '\r?\n')
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '(?i)FATAL EXCEPTION') {
      $last = [Math]::Min($i + 6, $lines.Count - 1)
      $window = ($lines[$i..$last] -join "`n")
      if ($window -match [regex]::Escape($pkg)) { $logcatFatal++ }
    }
  }
  if ($logcatFatal -gt 0) {
    Abort "$logcatFatal FATAL EXCEPTION line(s) mentioning $pkg found in logcat"
  } elseif ($matchLines.Count -gt 0) {
    $msg = "Logcat has $($matchLines.Count) watchface/WFF warning line(s) but no fatal for $pkg"
    Write-Warning $msg
    $warnings += $msg
  } else {
    Ok 'Logcat scan found no watchface/WFF errors'
  }

  # ------------------------ 9. Interactive screenshot ----------------------
  $interactive = Join-Path $previews 'e2e_interactive.png'
  # The WFF runtime paints a "Starting..." overlay while its first render runs
  # (60-90s on SwiftShader). Poll until the frame has real content.
  $renderDeadline = (Get-Date).AddSeconds(150)
  $interactiveBytes = 0
  do {
    Get-AdbOutput @('shell', 'input', 'keyevent', '224') | Out-Null
    Start-Sleep -Seconds 3
    Save-Shot $interactive
    if (Test-Path $interactive) { $interactiveBytes = (Get-Item $interactive).Length }
    if ($interactiveBytes -gt 20000) { break }
    Write-Host ("waiting for watch face render: " + $interactiveBytes + " bytes so far ...")
    Start-Sleep -Seconds 10
  } while ((Get-Date) -lt $renderDeadline)
  if (-not (Test-Path $interactive)) { Abort "Interactive screenshot not created: $interactive" }
  if ($interactiveBytes -le 20000) {
    Abort "Interactive screenshot too small after 150s: $interactiveBytes bytes (expected > 20 KB; face may still show the Starting overlay)"
  }
  $magicBytes = [System.IO.File]::ReadAllBytes($interactive)[0..3] -join ' '
  if ($magicBytes -ne '137 80 78 71') {
    Abort "Interactive screenshot is not a valid PNG (magic bytes: $magicBytes)"
  }
  Ok "Interactive screenshot OK: $interactiveBytes bytes, PNG magic valid"

  # --------------------------- 10. Ambient shot ----------------------------
  Get-AdbOutput @('shell', 'input', 'keyevent', '223') | Out-Null
  Start-Sleep -Seconds 10
  $ambient = Join-Path $previews 'e2e_ambient.png'
  $ambientBytes = 0
  for ($a = 0; $a -lt 6; $a++) {
    Save-Shot $ambient
    if (Test-Path $ambient) { $ambientBytes = (Get-Item $ambient).Length }
    if ($ambientBytes -gt 10240) { break }
    Start-Sleep -Seconds 5
  }
  if (-not (Test-Path $ambient)) { Abort "Ambient screenshot not created: $ambient" }
  if ($ambientBytes -le 10240) {
    Abort "Ambient screenshot too small: $ambientBytes bytes (expected > 10 KB)"
  }
  Ok "Ambient screenshot OK: $ambientBytes bytes"
  Get-AdbOutput @('shell', 'input', 'keyevent', '224') | Out-Null
}
catch {
  $hardFail = $true
  if (-not $failureMessage) { $failureMessage = $_.Exception.Message }
  Write-Host "E2E FAIL: $failureMessage" -ForegroundColor Red
}
finally {
  # --------------------------- 11. Cleanup ---------------------------------
  if ($warnings.Count -gt 0) {
    Write-Host "--- Warnings ($($warnings.Count)) ---" -ForegroundColor Yellow
    $warnings | ForEach-Object { Write-Host "  WARN: $_" -ForegroundColor Yellow }
  } else {
    Write-Host '--- No warnings ---'
  }

  if ($startedByUs) {
    Write-Host 'Cleaning up emulator started by this script ...'
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $adb emu kill 2>&1 | Out-Null } catch { }
    finally { $ErrorActionPreference = $old }
    $killDeadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $killDeadline) {
      if ($proc -and $proc.HasExited) { break }
      Start-Sleep -Seconds 1
    }
    if ($proc -and -not $proc.HasExited) {
      $msg = "Emulator process $($proc.Id) still alive after 30s cleanup wait"
      Write-Warning $msg
      $warnings += $msg
    } else {
      Ok 'Emulator stopped'
    }
  }
}

# ---------------------------- 12. Final summary ----------------------------
Write-Host "E2E SUMMARY: install=$installState broadcast=$broadcastResult logcat_fatal=$logcatFatal interactive_png=$interactiveBytes ambient_png=$ambientBytes"
if ($hardFail) {
  Fail $failureMessage   # prints red and exits 1 - never exit 0 after a hard failure
}
Ok 'E2E completed successfully'
exit 0
