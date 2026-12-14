$ErrorActionPreference = 'Stop'
$env:OS = 'Windows_NT'
$env:PROCESSOR_ARCHITECTURE = 'AMD64'
$env:PROCESSOR_ARCHITEW6432 = $null
$readme = Get-Content -Raw -Encoding UTF8 -LiteralPath ./README.md
$command = [scriptblock]::Create([regex]::Match($readme, '```powershell\r?\n([^\r\n]+)').Groups[1].Value)
$base = 'https://github.com/LovelyYuumi/tokpulse/releases'
$url = "$base/download/v1.2.3/TokPulse_1.2.3_x64-setup.exe"
$bytes = [Text.Encoding]::UTF8.GetBytes('test installer')
$hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-', '')

function Invoke-RestMethod($Uri, [switch]$UseBasicParsing) {
    if ($Uri -eq 'https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-windows.ps1') {
        return Get-Content -Raw -LiteralPath ./scripts/install-windows.ps1
    }
    if ($Uri -ne "$base/latest/download/latest.json") { throw 'Unexpected manifest request' }
    return @{version='1.2.3'; platforms=@{'windows-x86_64'=$asset}}
}

function Invoke-WebRequest($Uri, $OutFile, [switch]$UseBasicParsing) {
    if ($Uri -ne $asset.url) { throw 'Unexpected download' }
    $state.path = $OutFile
    [IO.File]::WriteAllBytes($OutFile, $bytes)
}

function Start-Process($FilePath, $ArgumentList, [switch]$PassThru) {
    $state.starts++
    if ($FilePath -ne $state.path -or ($ArgumentList -join ' ') -ne '/S /R') { throw 'Unexpected installer invocation' }
    $proc = [pscustomobject]@{Handle=0; ExitCode=$exitCode}
    $proc | Add-Member -MemberType ScriptMethod -Name WaitForExit -Value {}
    return $proc
}

function Test-Install($asset, $expectedError, $starts, $exitCode = 0) {
    $state = @{starts=0; path=$null}
    $failure = ''
    try { & $command } catch { $failure = $_.Exception.Message }
    if ($failure -notlike $expectedError -or $state.starts -ne $starts) {
        throw "Expected '$expectedError' and $starts starts, got '$failure' and $($state.starts)"
    }
    if ($state.path -and (Test-Path -LiteralPath (Split-Path $state.path))) { throw 'Temporary files left behind' }
}

Test-Install @{url=$url; sha256=$hash} '' 1
Test-Install @{url=$url; sha256=$hash} '*exit code 2*' 1 2
Test-Install @{url=$url; sha256=('0' * 64)} 'SHA-256 mismatch*' 0
Test-Install @{url=$url} 'Missing or invalid*' 0
Test-Install @{url='https://example.org/setup.exe'; sha256=$hash} '*installer URL*' 0
$env:PROCESSOR_ARCHITECTURE = 'x86'
Test-Install @{} '*Windows x64*' 0
