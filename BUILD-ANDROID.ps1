param([Parameter(Mandatory)][string]$Jdk,[Parameter(Mandatory)][string]$Sdk)
$ErrorActionPreference='Stop'
if ($env:VITE_SUPABASE_URL -notmatch '^https://[a-z0-9.-]+/?$') { throw 'Use an HTTPS Supabase URL' }
if ($env:VITE_SUPABASE_ANON_KEY -notmatch '^sb_publishable_[A-Za-z0-9_-]+$') { throw 'Use a Supabase publishable client key' }
if (-not $env:PRH_ANDROID_EXPECTED_SUPABASE_URL) { throw 'Set PRH_ANDROID_EXPECTED_SUPABASE_URL from the verified project metadata' }
$env:JAVA_HOME=(Resolve-Path $Jdk).Path
$env:ANDROID_HOME=(Resolve-Path $Sdk).Path
Push-Location $PSScriptRoot
try {
 npm.cmd ci
 if ($LASTEXITCODE) { throw 'npm ci failed' }
 npm.cmd run build -- --mode android
 if ($LASTEXITCODE) { throw 'Android web build failed' }
 npx.cmd --no-install cap sync android
 if ($LASTEXITCODE) { throw 'Capacitor sync failed' }
 Push-Location android
 try {
  & .\gradlew.bat --no-daemon --console=plain assembleDebug
  if ($LASTEXITCODE) { throw 'Android build failed' }
 } finally { Pop-Location }
} finally { Pop-Location }
