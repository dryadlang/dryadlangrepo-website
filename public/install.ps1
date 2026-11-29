# Installs Dryad and Oak on Windows.
#
#   irm https://dryadlang.org/install.ps1 | iex
#
# With options, run it as a script block:
#
#   & ([scriptblock]::Create((irm https://dryadlang.org/install.ps1))) -Yes -NoModifyPath
#
# This script only fetches `dryadup`, the installer and version manager, checks
# it against the release's SHA256SUMS and runs `dryadup setup`. Everything else
# is dryadup's job: run `dryadup --help`.
#
# Options:
#   -Yes            do not ask questions
#   -NoModifyPath   leave the user PATH alone
#   -Pre            allow pre-releases
#   -Version X      install this dryadup release (default: the newest)
#
# Environment:
#   DRYAD_HOME             where to install (default %USERPROFILE%\.dryad)
#   DRYADUP_VERSION        same as -Version
#   DRYADUP_RELEASES_URL   where dryadup's releases are
#                          (default https://github.com/dryadlang/oak/releases)

param(
    [switch]$Yes,
    [switch]$NoModifyPath,
    [switch]$Pre,
    [string]$Version = $env:DRYADUP_VERSION
)

function Install-Dryad {
    [CmdletBinding()]
    param(
        [switch]$Yes,
        [switch]$NoModifyPath,
        [switch]$Pre,
        [string]$Version
    )

    $ErrorActionPreference = 'Stop'
    Set-StrictMode -Version Latest
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $releases = if ($env:DRYADUP_RELEASES_URL) { $env:DRYADUP_RELEASES_URL.TrimEnd('/') } else { 'https://github.com/dryadlang/oak/releases' }

    # A version is a path segment of a URL: keep it to what versions are made of.
    if ($Version -and $Version -notmatch '^[0-9A-Za-z.+-]+$') {
        throw "$Version is not a version"
    }

    # A 32-bit PowerShell on a 64-bit Windows reports the emulated architecture.
    $machine = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = switch ($machine) {
        'AMD64' { 'x86_64' }
        'ARM64' { 'aarch64' }
        default { throw "there are no releases for the $machine architecture" }
    }
    $target = "$arch-windows"
    Write-Host "Dryad installer ($target)"

    $base = if ($Version) { "$releases/download/v$($Version.TrimStart('v'))" } else { "$releases/latest/download" }
    $work = Join-Path ([IO.Path]::GetTempPath()) ("dryadup-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null

    try {
        Write-Host '> Finding dryadup'
        $sumsFile = Join-Path $work 'SHA256SUMS'
        Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $sumsFile

        # A line is "<digest>  <file>" (or "<digest> *<file>").
        $pattern = '^(?<digest>[0-9a-fA-F]{64}) [ *](?<name>dryadup-(?<version>.+)-' + [regex]::Escape($target) + '\.zip)$'
        $found = Get-Content $sumsFile | ForEach-Object { [regex]::Match($_.Trim(), $pattern) } | Where-Object Success | Select-Object -First 1
        if (-not $found) { throw "this release has no dryadup for $target" }
        $name = $found.Groups['name'].Value
        $number = $found.Groups['version'].Value

        Write-Host "> Downloading dryadup $number"
        $archive = Join-Path $work $name
        Invoke-WebRequest -UseBasicParsing -Uri "$base/$name" -OutFile $archive

        Write-Host '> Checking the download'
        $actual = (Get-FileHash -Algorithm SHA256 -Path $archive).Hash
        if ($actual -ne $found.Groups['digest'].Value) {
            throw "the download does not match its checksum (expected $($found.Groups['digest'].Value), got $actual)"
        }

        Expand-Archive -Path $archive -DestinationPath $work -Force
        $program = Join-Path (Join-Path (Join-Path $work "dryadup-$number-$target") 'bin') 'dryadup.exe'
        if (-not (Test-Path $program)) { throw 'the archive has no bin\dryadup.exe' }

        # The PATH is the user's, so it is changed here, where it is known how.
        $arguments = @('setup', '--no-modify-path')
        if ($Yes) { $arguments += '--yes' }
        if ($Pre) { $arguments += '--pre' }
        & $program @arguments
        if ($LASTEXITCODE -ne 0) { throw "dryadup setup failed (exit code $LASTEXITCODE)" }
    }
    finally {
        Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
    }

    if (-not $NoModifyPath) {
        $home_ = if ($env:DRYAD_HOME) { $env:DRYAD_HOME } else { Join-Path $env:USERPROFILE '.dryad' }
        $bin = Join-Path $home_ 'bin'
        $current = [Environment]::GetEnvironmentVariable('Path', 'User')
        $entries = if ($current) { $current -split ';' | Where-Object { $_ } } else { @() }
        if ($entries -notcontains $bin) {
            [Environment]::SetEnvironmentVariable('Path', (@($bin) + $entries) -join ';', 'User')
            Write-Host "Added $bin to your PATH. Open a new terminal to use it."
        }
    }
}

Install-Dryad -Yes:$Yes -NoModifyPath:$NoModifyPath -Pre:$Pre -Version $Version
