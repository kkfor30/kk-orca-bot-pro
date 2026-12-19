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
$pluginVersion=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'plugin\orca-plugin.json') -Encoding UTF8 -Raw|ConvertFrom-Json).version
if ($pluginVersion -ne $version){ throw 'Plugin and controller versions differ.' }
foreach($name in @('OrcaGroups','OrcaGroupsPlugin')) {
  $define = if($name -eq 'OrcaGroupsPlugin'){'/define:PLUGIN'}else{'/define:STANDALONE'}
  & $compiler /nologo /target:winexe /optimize+ /codepage:65001 $define /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/out:$PSScriptRoot\$name.exe" "$PSScriptRoot\src\StartOrca.cs"
  if ($LASTEXITCODE -ne 0) { throw 'Compiler failed.' }
  if (Test-Path -LiteralPath "$env:LOCALAPPDATA\Programs\orca\Orca.exe" -PathType Leaf) {
    $probe = Start-Process -FilePath "$PSScriptRoot\$name.exe" -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
    if ($probe.ExitCode -ne 0) { throw 'Windows launcher preflight failed.' }
  }
}
$release = Join-Path $PSScriptRoot 'release'
[void][IO.Directory]::CreateDirectory($release)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function New-SidebarArchive([string]$Flavor, [string[]]$Files, [bool]$Runtime=$false) {
    $base = "orca-bot-groups-windows-$version-$Flavor"
    if($Runtime){$base+='-with-node-'+$runtimeInfo.arch}
    $zipPath = Join-Path $release "$base.zip"
    $stream = [IO.File]::Open($zipPath, [IO.FileMode]::Create, [IO.FileAccess]::Write)
    try {
        $zip = New-Object System.IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Create, $true)
        try {
            foreach ($file in $Files) {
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

$common = @('README.md','INSTALL.md','LICENSE','THIRD_PARTY_NOTICES.md',
            'assets/readme/hero.svg','assets/readme/view-category.png','assets/readme/view-device.png',
            'docs/manager.png','docs/category.png','docs/device.png','docs/guide.md',
            'Try-Isolated.ps1','package.json','launch.cjs','src/sidebar.cjs','src/windows.cjs','src/runtime-info.cjs','src/compatibility.js',
            'src/updates.cjs','plugin/session-gate.cjs','SECURITY.md','CHANGELOG.md','CONTRIBUTING.md','CODE_OF_CONDUCT.md')
$addon = @('plugin/orca-plugin.json','plugin/worker.mjs','plugin/README.md')
$companion=$common+$addon+@('dist/sidebar.js','OrcaGroupsPlugin.exe')
$setup=@('installer/build.cjs','installer/manage.cjs','installer/shortcuts.cjs','installer/Shortcuts.cs',
         'installer/zip.cjs','Setup-Shortcuts.cmd','Restore-Shortcuts.cmd')
$portable=$common+$setup+@('dist/sidebar.js','OrcaGroups.exe')
New-SidebarArchive -Flavor 'portable' -Files $portable
New-SidebarArchive -Flavor 'plugin-preview' -Files $companion
if($WithRuntime){
    New-SidebarArchive -Flavor 'portable' -Files $portable -Runtime $true
    New-SidebarArchive -Flavor 'plugin-preview' -Files $companion -Runtime $true
}
$dev = @('src/renderer.js','src/manager.js','src/manager.css','src/transfer.js','src/model.js','src/StartOrca.cs',
         'build.cjs','build-windows.ps1','installer/cli.cjs','test/installer.test.mjs','test/launcher.test.mjs',
         'test/model.test.mjs','test/windows.test.mjs','test/transfer.test.mjs','test/updates.test.mjs',
         'test/session-gate.test.mjs','test/lifecycle.test.mjs','test/compatibility.test.mjs',
         '.github/workflows/ci.yml','.github/PULL_REQUEST_TEMPLATE.md',
         '.github/ISSUE_TEMPLATE/bug_report.md','.github/ISSUE_TEMPLATE/feature_request.md','.gitignore','.gitattributes')
New-SidebarArchive -Flavor 'source' -Files ($common+$addon+$setup+$dev)
& $node (Join-Path $PSScriptRoot 'src\updates.cjs') --pack
if ($LASTEXITCODE -ne 0) { throw 'Update package failed.' }
