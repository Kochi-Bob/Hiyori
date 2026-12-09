param([switch]$Release)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$toolRoot = Join-Path (Split-Path -Parent $projectRoot) '.tools'
$build = {
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }

  & npm.cmd run android:sync
  if ($LASTEXITCODE -ne 0) { throw 'Capacitor sync failed.' }

  $task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
  & .\android\gradlew.bat -p android $task
  if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed.' }

  $apk = if ($Release) { 'release/app-release-unsigned.apk' } else { 'debug/app-debug.apk' }
  Write-Host "APK: android/app/build/outputs/apk/$apk"
}

Push-Location -LiteralPath $projectRoot
try {
  $workspaceEnv = Join-Path $toolRoot 'android-env.ps1'
  if ((Test-Path -LiteralPath $workspaceEnv -PathType Leaf) -and
      (Test-Path -LiteralPath (Join-Path $toolRoot 'android-sdk') -PathType Container)) {
    . $workspaceEnv
    Invoke-WorkspaceAndroid Hiyori $build
  } else {
    & $build
  }
} finally {
  Pop-Location
}
