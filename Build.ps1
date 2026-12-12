$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $compiler = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path -LiteralPath $compiler)) { throw 'Missing .NET Framework x64 C# compiler' }
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /reference:System.IO.Compression.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /out:Installer.bin Installer.cs
    if ($LASTEXITCODE -ne 0) { throw 'Installer build failed' }
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /out:Fenix-V3-to-FSiPanel.exe FSiPanel.cs
    if ($LASTEXITCODE -ne 0) { throw 'Application build failed' }
} finally {
    Pop-Location
}
