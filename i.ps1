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
  # GitHub serves the file with LF line endings, as git stores it; cmd misreads a UTF-8 batch
  # file without CRLF.
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $text = [IO.File]::ReadAllText($installer, $utf8) -replace "`r?`n", "`r`n"
  [IO.File]::WriteAllText($installer, $text, $utf8)
  & cmd.exe /c "`"$installer`""
}
