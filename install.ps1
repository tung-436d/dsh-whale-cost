[CmdletBinding()]
param(
    [string]$AppDir = (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness'),
    [string]$SourceArchive,
    [switch]$Offline
)
$ErrorActionPreference = 'Stop'
$cli = Join-Path $AppDir 'resources\runtime\cli\bin\dsh.cmd'
$node = Join-Path $AppDir 'resources\runtime\primary-runtime\dependencies\node\bin\node.exe'
$homeDir = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$desktop = Join-Path $homeDir 'profiles\desktop'
$manifest = Join-Path $desktop 'package.json'
$pkg = Get-Content -Raw -LiteralPath $manifest -Encoding UTF8 | ConvertFrom-Json
if ($pkg.name -ne 'dsh-profile-desktop') { throw 'Expected a DSH desktop profile.' }
if (!(Test-Path -LiteralPath $cli) -or !(Test-Path -LiteralPath $node)) { throw 'DSH Desktop runtime not found. Check -AppDir.' }

$dist = Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
if (!$SourceArchive) {
    $SourceArchive = Join-Path $dist 'upstream-0.4.3.tgz'
    if (!$Offline) {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://registry.npmjs.org/dsh-whale-widget/-/dsh-whale-widget-0.4.3.tgz' -OutFile $SourceArchive
    }
}
& $node (Join-Path $PSScriptRoot 'build.mjs') $SourceArchive
if ($LASTEXITCODE -ne 0) { throw 'Build failed. Profile unchanged.' }

$archive = Join-Path $dist 'dsh-whale-widget-0.4.3-cost.3.tgz'
$tag = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.Substring(0,12).ToLowerInvariant()
$local = Join-Path $desktop 'whale-cost'
$backup = Join-Path $local ('backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $backup -Force | Out-Null
foreach ($file in 'package.json','pnpm-lock.yaml','pnpm-workspace.yaml') {
    $path = Join-Path $desktop $file
    if (Test-Path -LiteralPath $path) { Copy-Item -LiteralPath $path -Destination $backup }
}
Write-Host "Profile backup: $backup"
$dest = Join-Path $local "dsh-whale-widget-0.4.3-cost.3-$tag.tgz"
Copy-Item -LiteralPath $archive -Destination $dest
$arguments = @('plugin','--profile','desktop','add','--save-exact','--ignore-scripts','dsh-cost-meter@1.9.140',('file:' + ($dest.Replace('\','/'))))
if ($Offline) { $arguments += '--offline' }
& $cli @arguments
if ($LASTEXITCODE -ne 0) { throw "DSH install failed. Check $backup before retrying." }
$installed = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($name in 'dsh-cost-meter','dsh-whale-widget') {
    if ($name -notin $installed.dsh.profile.bundles) { throw "Bundle not enabled: $name" }
    $actual = Get-Content -LiteralPath (Join-Path $desktop "node_modules\$name\package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    Write-Host "$name $($actual.version)"
    if (($name -eq 'dsh-cost-meter' -and $actual.version -ne '1.9.140') -or
        ($name -eq 'dsh-whale-widget' -and $actual.version -ne '0.4.3-cost.3')) { throw 'Unexpected plugin version.' }
}
Write-Host 'Reload the DSH host or quit and reopen DeepSeek Harness when all tasks have finished.'
