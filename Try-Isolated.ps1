[CmdletBinding()]
param(
    [switch]$Plugin,
    [string]$OrcaExe = $env:ORCA_GROUPS_EXE
)

$ErrorActionPreference = 'Stop'
if (-not $OrcaExe) { $OrcaExe = Join-Path $env:LOCALAPPDATA 'Programs\orca\Orca.exe' }
$OrcaExe = (Resolve-Path -LiteralPath $OrcaExe).Path
$portable = Join-Path $PSScriptRoot 'OrcaGroups.exe'
$companion = Join-Path $PSScriptRoot 'OrcaGroupsPlugin.exe'
$entry = if ($Plugin -or !(Test-Path -LiteralPath $portable -PathType Leaf)) { $companion } else { $portable }
if (!(Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'Launcher missing. Extract the full Windows package or build the project first.' }

# Reuse only the test profile inside this copy. Do not copy credentials, pairing
# codes, agent variables or a parent terminal's profile into the child process.
$root = Join-Path $PSScriptRoot 'isolated-data'
$profileDir = Join-Path $root 'Profile'
$testHome = Join-Path $root 'Home'
$start = [Diagnostics.ProcessStartInfo]::new($entry)
$start.UseShellExecute = $false
$start.WorkingDirectory = $PSScriptRoot
$vars = $start.EnvironmentVariables
$vars.Clear()
foreach ($key in @('SystemRoot','WINDIR','SystemDrive','ComSpec','PATH','PATHEXT','ProgramData',
                    'ProgramFiles','ProgramFiles(x86)','ProgramW6432','CommonProgramFiles',
                    'CommonProgramFiles(x86)','OS','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS',
                    'COMPUTERNAME','USERNAME','USERDOMAIN')) {
    $value = [Environment]::GetEnvironmentVariable($key)
    if ($value) { $vars[$key] = $value }
}
$vars['ORCA_GROUPS_EXE'] = $OrcaExe
$vars['ORCA_USER_DATA_PATH'] = $profileDir
$vars['KK_SIDEBAR_NO_UPDATE'] = '1'
$vars['HOME'] = $testHome
$vars['USERPROFILE'] = $testHome
$vars['APPDATA'] = Join-Path $testHome 'AppData\Roaming'
$vars['LOCALAPPDATA'] = Join-Path $testHome 'AppData\Local'
$vars['CODEX_HOME'] = Join-Path $testHome '.codex'
$vars['CLAUDE_CONFIG_DIR'] = Join-Path $testHome '.claude'
$vars['TEMP'] = Join-Path $testHome 'Temp'
$vars['TMP'] = $vars['TEMP']
foreach ($dir in @($profileDir, $vars['APPDATA'], $vars['LOCALAPPDATA'], $vars['TEMP'],
                   $vars['CODEX_HOME'], $vars['CLAUDE_CONFIG_DIR'])) {
    [void][IO.Directory]::CreateDirectory($dir)
}
Write-Host "Isolated profile: $profileDir"
[void][Diagnostics.Process]::Start($start)
