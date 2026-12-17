<#
.SYNOPSIS
    Lance les instances locales llama.cpp (llama-server.exe) autonomes dans llm/ :
      - Chat / Narration / Agents structurés sur le port 8080 (GPU RTX)
      - Embeddings RAG sur le port 8081 (CPU -ngl 0 pour préserver 100 % de la VRAM)

.EXAMPLE
    .\run\start_llamacpp.ps1
#>
param(
    [string]$LlamaServerExe = (Join-Path $PSScriptRoot "..\llm\bin\llama-server.exe"),
    [string]$ChatModel = (Join-Path $PSScriptRoot "..\llm\models\Qwen3.5-9B-Q4_K_M.gguf"),
    [string]$EmbedModel = (Join-Path $PSScriptRoot "..\llm\models\bge-m3-q8_0.gguf"),
    [int]$ChatPort = 8080,
    [int]$EmbedPort = 8081,
    [int]$CtxSize = 16384,
    [string]$KvCacheType = "q8_0",
    [int]$GpuLayers = 99,
    [int]$ParallelSlots = 1,
    [switch]$DisableFlashAttn
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $LlamaServerExe)) {
    throw "Binaire introuvable : $LlamaServerExe"
}
if (-not (Test-Path $ChatModel)) {
    throw "Modèle Chat introuvable : $ChatModel"
}

$chatArgs = @(
    "-m", $ChatModel,
    "--host", "127.0.0.1",
    "--port", $ChatPort.ToString(),
    "-c", $CtxSize.ToString(),
    "-ngl", $GpuLayers.ToString(),
    "-np", $ParallelSlots.ToString(),
    "-ctk", $KvCacheType,
    "-ctv", $KvCacheType,
    "--jinja",
    "--slots"
)

if (-not $DisableFlashAttn) {
    $chatArgs += @("-fa", "on")
}

Write-Host "[Dramatis] Démarrage llama-server Chat sur http://127.0.0.1:$ChatPort/v1 ($ChatModel)..." -ForegroundColor Cyan
$chatProc = Start-Process -FilePath $LlamaServerExe -ArgumentList $chatArgs -PassThru -NoNewWindow

$embedProc = $null
if (-not [string]::IsNullOrWhiteSpace($EmbedModel) -and (Test-Path $EmbedModel)) {
    $embedArgs = @(
        "-m", $EmbedModel,
        "--host", "127.0.0.1",
        "--port", $EmbedPort.ToString(),
        "--embedding",
        "--pooling", "cls",
        "-c", "8192",
        "-ngl", "0"
    )
    Write-Host "[Dramatis] Démarrage llama-server Embeddings (CPU) sur http://127.0.0.1:$EmbedPort/v1 ($EmbedModel)..." -ForegroundColor Green
    $embedProc = Start-Process -FilePath $LlamaServerExe -ArgumentList $embedArgs -PassThru -NoNewWindow
}

Write-Host "[Dramatis] Instances llama-server actives. Appuyez sur Ctrl+C pour arrêter." -ForegroundColor Yellow

try {
    Wait-Process -Id $chatProc.Id
} finally {
    if ($chatProc -and -not $chatProc.HasExited) {
        Stop-Process -Id $chatProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($embedProc -and -not $embedProc.HasExited) {
        Stop-Process -Id $embedProc.Id -Force -ErrorAction SilentlyContinue
    }
}
