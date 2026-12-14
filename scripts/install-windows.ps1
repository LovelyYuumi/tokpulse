# Run in Windows PowerShell 5.1 or PowerShell 7.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$arch = $env:PROCESSOR_ARCHITEW6432
if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
if ($env:OS -ne 'Windows_NT' -or $arch -ne 'AMD64') {
    throw 'This installer requires Windows x64.'
}

$releases = 'https://github.com/LovelyYuumi/tokpulse/releases'
Write-Host 'Checking the latest TokPulse release...'
$manifest = Invoke-RestMethod -UseBasicParsing -Uri "$releases/latest/download/latest.json"
$version = $manifest.version
if ($version -isnot [string] -or $version -notmatch '\A[0-9]+\.[0-9]+\.[0-9]+\z') {
    throw 'Invalid TokPulse release version.'
}

$asset = $manifest.platforms.'windows-x86_64'
$name = "TokPulse_${version}_x64-setup.exe"
$url = "$releases/download/v$version/$name"
if ($asset.url -isnot [string] -or $asset.url -cne $url) {
    throw 'Missing or unexpected TokPulse Windows installer URL.'
}

# v0.3.5 predates SHA-256 in latest.json. Pin its published x64 asset only.
$expected = $asset.sha256
if ($version -eq '0.3.5') {
    $expected = 'a278bb1190af8455ad1359beb0cf79e051200d8388375db6819f8fb021878764'
}
if ($expected -isnot [string] -or $expected -notmatch '\A[0-9a-f]{64}\z') {
    throw 'Missing or invalid Windows installer SHA-256.'
}

$tempDir = Join-Path ([IO.Path]::GetTempPath()) ([IO.Path]::GetRandomFileName())
$null = New-Item -ItemType Directory -Path $tempDir
try {
    $installer = Join-Path $tempDir $name
    Write-Host "Downloading $name..."
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $installer
    # Get-FileHash may be unavailable in Windows PowerShell 5.1 sessions.
    $stream = [IO.File]::OpenRead($installer)
    $sha256 = $null
    try {
        $sha256 = [Security.Cryptography.SHA256]::Create()
        $actual = [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '')
    } finally {
        $stream.Dispose()
        if ($sha256) { $sha256.Dispose() }
    }
    if ($actual -ne $expected) {
        throw 'SHA-256 mismatch. The installer was not started.'
    }

    Write-Host "Installing TokPulse $version for the current user..."
    # Wait for NSIS only. Start-Process -Wait also waits for the app launched by /R.
    $process = Start-Process -FilePath $installer -ArgumentList '/S', '/R' -PassThru
    $null = $process.Handle
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) {
        throw "TokPulse installer failed (exit code $($process.ExitCode))."
    }
    Write-Host "TokPulse $version installed. Press Ctrl+P to open the tray popover."
} finally {
    Remove-Item -LiteralPath $tempDir -Recurse -Force
}
