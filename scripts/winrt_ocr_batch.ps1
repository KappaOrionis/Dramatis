param(
    [Parameter(Mandatory = $true)][string]$InputDir,
    [Parameter(Mandatory = $true)][string]$OutputFile,
    [string]$StatusFile = "",
    [int]$TotalPages = 0
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod
})[0]

function Await-WinRt($WinRtTask, $ResultType) {
    $t = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
    $t.Wait()
    return $t.Result
}

function Write-ImportStatus([string]$Stage, [string]$Detail, [int]$Cur, [int]$Tot) {
    if ([string]::IsNullOrWhiteSpace($StatusFile)) { return }
    try {
        $dir = Split-Path -Parent $StatusFile
        if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        $obj = @{
            stage = $Stage
            detail = $Detail
            page_current = $Cur
            page_total = $Tot
        } | ConvertTo-Json -Compress
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($StatusFile, $obj, $utf8NoBom)
    } catch {}
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) {
    $frLang = New-Object Windows.Globalization.Language("fr-FR")
    if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($frLang)) {
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($frLang)
    }
}
if (-not $engine) {
    $enLang = New-Object Windows.Globalization.Language("en-US")
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($enLang)
}
if (-not $engine) {
    throw "Windows WinRT OcrEngine unavailable"
}

$langTag = $engine.RecognizerLanguage.LanguageTag
$files = Get-ChildItem -Path $InputDir -Filter "*.png" | Sort-Object Name
if ($TotalPages -le 0) { $TotalPages = $files.Count }

$sb = New-Object System.Text.StringBuilder
$idx = 0
foreach ($f in $files) {
    $idx++
    if ($idx -eq 1 -or $idx -eq $TotalPages -or ($idx % 4 -eq 0)) {
        Write-ImportStatus "ocr" ("OCR Windows (" + $langTag + ") : page " + $idx + " / " + $TotalPages) $idx $TotalPages
    }

    $stream = $null
    $bitmap = $null
    try {
        $sFile = Await-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.FullName)) ([Windows.Storage.StorageFile])
        $stream = Await-WinRt ($sFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $ocrRes = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        if ($ocrRes -and $ocrRes.Lines.Count -gt 0) {
            $pageLines = @()
            foreach ($line in $ocrRes.Lines) {
                $pageLines += $line.Text
            }
            $null = $sb.AppendLine(($pageLines -join "`n"))
            $null = $sb.AppendLine("")
        }
    } catch {
        # Skip single corrupted/unreadable rendered page without aborting whole document
    } finally {
        if ($bitmap -is [System.IDisposable]) { $bitmap.Dispose() }
        if ($stream -is [System.IDisposable]) { $stream.Dispose() }
    }
}

$utf8NoBomOut = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($OutputFile, $sb.ToString(), $utf8NoBomOut)
