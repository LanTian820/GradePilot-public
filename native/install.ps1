param([switch]$Remove, [switch]$BuildOnly, [string]$OutputFolder)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$name = 'com.local.grading_assistant'
$key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$name"
if (!$OutputFolder) { $OutputFolder = Join-Path $env:LOCALAPPDATA 'GradingAssistant' }
$manifest = Join-Path $OutputFolder 'host.json'
if ($Remove) {
    if ((Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath $key).GetValue('') -eq $manifest) {
        Remove-Item -LiteralPath $key
    }
    Write-Output 'Chrome registration removed. Local data retained.'
    exit
}
if (!$BuildOnly -and (Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath $key).GetValue('') -ne $manifest) {
    throw 'A different installation is already registered.'
}
$py = (Get-Command python.exe -CommandType Application | Select-Object -First 1).Source
& $py -I -c "import sys;sys.exit(0 if sys.version_info >= (3,10) else 1)"
if ($LASTEXITCODE) { throw 'Python 3.10+ required.' }
$config = Join-Path $root 'config.ini'
$id = & $py -I -c "import sys,configparser;c=configparser.ConfigParser(interpolation=None);c.read(sys.argv[1], encoding='utf-8-sig');print(c.get('grading','extension_id',fallback=''))" $config
if ($id -cnotmatch '^[a-p]{32}$') { throw 'Check extension_id in config.ini.' }
$origin = "chrome-extension://$id/"
$grader = Join-Path $root 'code\grader.py'
if (!(Test-Path -LiteralPath $grader)) { throw 'Missing grader.py' }
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
New-Item -ItemType Directory -Path $OutputFolder -Force | Out-Null
$exe = Join-Path $OutputFolder 'GradingHost.exe'
& $compiler /nologo /target:winexe /optimize+ "/out:$exe" (Join-Path $PSScriptRoot 'Host.cs')
if ($LASTEXITCODE) { throw 'Close the assistant windows and run setup again.' }
$utf = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllLines((Join-Path $OutputFolder 'paths.txt'),[string[]]@($origin,$py,$grader),$utf)
$definition = @{name=$name;description='Local grading assistant';path=$exe;type='stdio';allowed_origins=@($origin)}
[IO.File]::WriteAllText($manifest,($definition | ConvertTo-Json),$utf)
if (!$BuildOnly) {
    New-Item -Path $key -Force | Out-Null
    Set-Item -Path $key -Value $manifest
    if ((Get-Item -LiteralPath $key).GetValue('') -ne $manifest) { throw 'Registration failed.' }
    Write-Output 'Installed for this Chrome user. Reload the extension.'
}
