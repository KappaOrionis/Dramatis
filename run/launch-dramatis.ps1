<#
.SYNOPSIS
    Lanceur tout-en-un de Dramatis (Windows) :
      1. Démarre llama.cpp local (Chat :8080 + Embeddings :8081) si présent et inactif
      2. Démarre dramatis-server (:4780) si inactif
      3. Ouvre automatiquement http://127.0.0.1:4780/ dans le navigateur

.EXAMPLE
    .\run\launch-dramatis.ps1
    .\run\launch-dramatis.ps1 -NoLocalLlm
    .\run\launch-dramatis.ps1 -NoBrowser
#>
param(
    [switch]$NoLocalLlm,
    [switch]$NoBrowser,
    [string]$ChatModel = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = "Dramatis — Lanceur Tout-en-Un"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $repoRoot

function Test-LocalPortOpen {
    param([int]$Port)
    $client = $null
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $wait = $iar.AsyncWaitHandle.WaitOne(250, $false)
        if ($wait -and $client.Connected) {
            $client.EndConnect($iar) | Out-Null
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        if ($client) { $client.Dispose() }
    }
}

Write-Host "========================================================" -ForegroundColor Yellow
Write-Host "  DRAMATIS — Lancement complet de l'environnement" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host ""

# ------------------------------------------------------------------
# 1. Moteur IA local llama.cpp (si installé et non déjà actif)
# ------------------------------------------------------------------
$llamaExe = Join-Path $repoRoot "llm\bin\llama-server.exe"
$startLlamaScript = Join-Path $PSScriptRoot "start_llamacpp.ps1"
$modelsDir = Join-Path $repoRoot "llm\models"

if (-not $NoLocalLlm -and (Test-Path $llamaExe) -and (Test-Path $startLlamaScript)) {
    if (Test-LocalPortOpen -Port 8080) {
        Write-Host "[1/3] Serveur LLM local déjà actif sur :8080." -ForegroundColor Green
    } else {
        $chosenChat = $ChatModel
        if ([string]::IsNullOrWhiteSpace($chosenChat) -and (Test-Path $modelsDir)) {
            $preferred = @(
                (Join-Path $modelsDir "Qwen3.5-9B-Q4_K_M.gguf"),
                (Join-Path $modelsDir "Qwen_Qwen3-8B-Q5_K_M.gguf"),
                (Join-Path $modelsDir "Qwen3-8B-Q4_K_M.gguf")
            )
            foreach ($cand in $preferred) {
                if (Test-Path $cand) { $chosenChat = $cand; break }
            }
            if ([string]::IsNullOrWhiteSpace($chosenChat)) {
                $firstGguf = Get-ChildItem -Path $modelsDir -Filter "*.gguf" -File -ErrorAction SilentlyContinue |
                    Where-Object { $_.Name -notmatch "bge|embed" } |
                    Select-Object -First 1
                if ($firstGguf) { $chosenChat = $firstGguf.FullName }
            }
        }
        if (-not [string]::IsNullOrWhiteSpace($chosenChat) -and (Test-Path $chosenChat)) {
            Write-Host "[1/3] Lancement de llama.cpp (modèle : $(Split-Path -Leaf $chosenChat))..." -ForegroundColor Cyan
            Start-Process -FilePath "powershell.exe" -WorkingDirectory $repoRoot -ArgumentList @(
                "-NoProfile",
                "-ExecutionPolicy", "Bypass",
                "-File", $startLlamaScript,
                "-ChatModel", $chosenChat
            ) | Out-Null
            Start-Sleep -Seconds 2
        } else {
            Write-Host "[1/3] Aucun modèle .gguf local trouvé — démarrage sans LLM local." -ForegroundColor Yellow
        }
    }
} elseif ($NoLocalLlm) {
    Write-Host "[1/3] Mode -NoLocalLlm : démarrage sans llama.cpp local." -ForegroundColor Gray
} else {
    Write-Host "[1/3] llama.cpp non installé — utilisation du mode Cloud / hors-ligne uniquement." -ForegroundColor Gray
}

# ------------------------------------------------------------------
# 2. Ouverture différée du navigateur dès que :4780 répond
# ------------------------------------------------------------------
if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        $url = "http://127.0.0.1:4780/"
        for ($i = 0; $i -lt 90; $i++) {
            try {
                $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
                if ($r.StatusCode -eq 200) {
                    Start-Process $url | Out-Null
                    break
                }
            } catch {}
            Start-Sleep -Seconds 1
        }
    } | Out-Null
}

# ------------------------------------------------------------------
# 3. Serveur Dramatis (dramatis-server)
# ------------------------------------------------------------------
if (Test-LocalPortOpen -Port 4780) {
    Write-Host "[2/3] dramatis-server est déjà actif sur http://127.0.0.1:4780/." -ForegroundColor Green
    if (-not $NoBrowser) {
        Write-Host "[3/3] Ouverture du navigateur..." -ForegroundColor Cyan
        Start-Process "http://127.0.0.1:4780/" | Out-Null
    }
    exit 0
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host "[ERREUR] Rust / Cargo introuvable. Lancez d'abord .\run\install-dramatis.ps1" -ForegroundColor Red
    exit 1
}

$workspacesDir = Join-Path $repoRoot "workspaces"
if (-not (Test-Path $workspacesDir)) {
    New-Item -ItemType Directory -Path $workspacesDir -Force | Out-Null
}

Write-Host "[2/3] Démarrage de dramatis-server sur http://127.0.0.1:4780/ ..." -ForegroundColor Green
if (-not $NoBrowser) {
    Write-Host "[3/3] Le navigateur s'ouvrira automatiquement dès que le serveur sera prêt." -ForegroundColor Cyan
}
Write-Host "[INFO] Pressez Ctrl+C pour arrêter Dramatis." -ForegroundColor Gray
Write-Host ""

cargo run -p dramatis-server
