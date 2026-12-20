param([switch]$WithRuntime)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The .NET Framework C# compiler is missing.' }
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$runtimeInfo = & $node -p "JSON.stringify({platform:process.platform,major:Number(process.versions.node.split('.')[0]),arch:process.arch})" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $runtimeInfo.platform -ne 'win32' -or $runtimeInfo.major -lt 22) { throw 'Windows Node.js 22+ is required.' }
if ($WithRuntime -and $runtimeInfo.arch -notin @('x64','arm64')) { throw 'The runtime must be Windows x64 or arm64.' }
if ($WithRuntime -and !(Test-Path -LiteralPath (Join-Path (Split-Path $node) 'LICENSE') -PathType Leaf)) { throw 'Node distribution license missing.' }
if ($WithRuntime) { Write-Output "Bundled Node.js architecture: $($runtimeInfo.arch)" }
& $node (Join-Path $PSScriptRoot 'build.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'package.json') -Encoding UTF8 -Raw | ConvertFrom-Json).version
$launcher = Join-Path $PSScriptRoot 'OrcaGroups.exe'
& $compiler /nologo /target:winexe /optimize+ /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/out:$launcher" "$PSScriptRoot\src\StartOrca.cs"
if ($LASTEXITCODE -ne 0) { throw 'Compiler failed.' }
if (Test-Path -LiteralPath "$env:LOCALAPPDATA\Programs\orca\Orca.exe" -PathType Leaf) {
  $probe = Start-Process -FilePath $launcher -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
  if ($probe.ExitCode -ne 0) { throw 'Windows launcher preflight failed.' }
}
$release = Join-Path $PSScriptRoot 'release'
[void][IO.Directory]::CreateDirectory($release)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function New-SidebarArchive([bool]$Runtime) {
    $base = "kk-orca-bot-pro-windows-$version"
    if($Runtime){$base+='-with-node-'+$runtimeInfo.arch}
    $zipPath = Join-Path $release "$base.zip"
    $stream = [IO.File]::Open($zipPath, [IO.FileMode]::Create, [IO.FileAccess]::Write)
    try {
        $zip = New-Object System.IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Create, $true)
        try {
            foreach ($file in $files) {
                $path = Join-Path $PSScriptRoot $file
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $path, "$base/$file")
            }
            if($Runtime){
                $license=Join-Path (Split-Path $node) 'LICENSE'
                if(!(Test-Path -LiteralPath $license)){throw 'Node distribution license missing'}
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$node,"$base/runtime/node.exe",[IO.Compression.CompressionLevel]::Fastest)
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$license,"$base/runtime/LICENSE")
            }
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }
    # npm started from PowerShell 7 passes on its module path, which hides Get-FileHash here.
    $sha = [Security.Cryptography.SHA256]::Create()
    $hash = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($zipPath))).Replace('-','').ToLowerInvariant()
    [IO.File]::WriteAllText("$zipPath.sha256", "$hash  $base.zip" + [Environment]::NewLine, [Text.Encoding]::ASCII)
    Write-Output "$base.zip  $hash"
}

$files = @('OrcaGroups.exe','Setup-Shortcuts.cmd','Restore-Shortcuts.cmd','Try-Isolated.ps1','package.json','launch.cjs','dist/sidebar.js',
           'src/sidebar.cjs','src/windows.cjs','src/runtime-info.cjs','src/compatibility.js','src/updates.cjs','plugin/session-gate.cjs',
           'installer/build.cjs','installer/manage.cjs','installer/shortcuts.cjs','installer/Shortcuts.cs','installer/zip.cjs',
           'README.md','INSTALL.md','SECURITY.md','CHANGELOG.md','LICENSE','THIRD_PARTY_NOTICES.md','assets/readme/hero.svg',
           'docs/guide.md','docs/folder.png','docs/device.png','docs/manager.png')
New-SidebarArchive $false
if ($WithRuntime) { New-SidebarArchive $true }
& $node (Join-Path $PSScriptRoot 'src\updates.cjs') --pack
if ($LASTEXITCODE -ne 0) { throw 'Update package failed.' }
