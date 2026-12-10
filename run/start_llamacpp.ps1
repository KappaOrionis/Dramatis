<#
.SYNOPSIS
    Lance les instances locales llama.cpp (llama-server) pour Dramatis :
      - Chat / Narration / Agents structurés sur le port 8080
      - Embeddings RAG (optionnel) sur le port 8081

.EXAMPLE
    .\run\start_llamacpp.ps1 -ChatModel "C:\models\Mistral-Small-24B-Q4_K_M.gguf" -EmbedModel "C:\models\bge-m3-Q8_0.gguf"
#>
param(
    [string]$LlamaServerExe = "llama-server",
    [Parameter(Mandatory = $true)]
    [string]$ChatModel,
    [string]$EmbedModel = "",
    [int]$ChatPort = 8080,
    [int]$EmbedPort = 8081,
    [int]$CtxSize = 16384,
    [string]$KvCacheType = "q8_0",
    [int]$GpuLayers = 99,
    [int]$ParallelSlots = 2,
    [switch]$DisableFlashAttn
)

$ErrorActionPreference = "Stop"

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

Write-Host "[Dramatis] Démarrage llama-server Chat sur http://127.0.0.1:$ChatPort/v1 ..." -ForegroundColor Cyan
$chatProc = Start-Process -FilePath $LlamaServerExe -ArgumentList $chatArgs -PassThru -NoNewWindow

$embedProc = $null
if (-not [string]::IsNullOrWhiteSpace($EmbedModel)) {
    $embedArgs = @(
        "-m", $EmbedModel,
        "--host", "127.0.0.1",
        "--port", $EmbedPort.ToString(),
        "--embedding",
        "--pooling", "cls",
        "-c", "8192",
        "-ngl", $GpuLayers.ToString()
    )
    Write-Host "[Dramatis] Démarrage llama-server Embeddings sur http://127.0.0.1:$EmbedPort/v1 ..." -ForegroundColor Green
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
