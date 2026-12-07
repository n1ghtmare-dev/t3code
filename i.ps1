# T3 Code (fork n1ghtmare-dev): installs or updates it on Windows. In PowerShell:
#   irm github.com/n1ghtmare-dev/t3code/raw/HEAD/i.ps1|iex
# It downloads scripts/windows/install-t3code-fork.bat and runs it; that takes the rest from git.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $installer = Join-Path $env:TEMP 't3code-install.bat'
  Invoke-WebRequest -UseBasicParsing -OutFile $installer `
    'https://github.com/n1ghtmare-dev/t3code/raw/HEAD/scripts/windows/install-t3code-fork.bat'
  & cmd.exe /c "`"$installer`""
}
