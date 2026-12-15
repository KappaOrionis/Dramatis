<#
.SYNOPSIS
    Assistant d'installation et de vérification des dépendances Dramatis pour Windows.
    Vérifie Rust, Node.js, llama.cpp, les modèles GGUF locaux et compile l'application.
    Demande toujours validation à l'utilisateur avant chaque téléchargement ou installation.

.EXAMPLE
    .\run\install-dramatis.ps1
    .\run\install-dramatis.ps1 -CheckOnly
    .\run\install-dramatis.ps1 -Yes
#>
param(
    [switch]$CheckOnly,
    [switch]$Yes
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
$Host.UI.RawUI.WindowTitle = "Dramatis — Assistant d'Installation Windows"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$llmBinDir = Join-Path $repoRoot "llm\bin"
$llmModelsDir = Join-Path $repoRoot "llm\models"
$webUiDir = Join-Path $repoRoot "web-ui"
$workspacesDir = Join-Path $repoRoot "workspaces"

function Write-Header {
    Write-Host "========================================================" -ForegroundColor Yellow
    Write-Host "  DRAMATIS — Assistant d'Installation (Windows)" -ForegroundColor Cyan
    Write-Host "  Vérification & installation guidée des dépendances" -ForegroundColor White
    Write-Host "========================================================" -ForegroundColor Yellow
    Write-Host ""
    if ($CheckOnly) {
        Write-Host "[MODE] Diagnostic uniquement (-CheckOnly : aucune modification ne sera effectuée)." -ForegroundColor Gray
        Write-Host ""
    }
}

function Confirm-Action {
    param([string]$Message)
    if ($CheckOnly) { return $false }
    if ($Yes) {
        Write-Host "  -> Validation automatique (-Yes) : $Message" -ForegroundColor Gray
        return $true
    }
    $reply = Read-Host "  $Message [O/n]"
    if ([string]::IsNullOrWhiteSpace($reply)) { return $true }
    $norm = $reply.Trim().ToLowerInvariant()
    return ($norm -eq "o" -or $norm -eq "oui" -or $norm -eq "y" -or $norm -eq "yes")
}

function Refresh-SessionPath {
    $machinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machinePath;$userPath"
    $cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
    if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) {
        $env:Path = "$cargoBin;$env:Path"
    }
}

function Download-FileWithProgress {
    param(
        [string]$Url,
        [string]$DestinationPath
    )
    $parent = Split-Path -Parent $DestinationPath
    if (-not (Test-Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    $tmpPath = "$DestinationPath.part"
    if (Test-Path $tmpPath) { Remove-Item $tmpPath -Force -ErrorAction SilentlyContinue }

    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
        Write-Host "  Téléchargement en cours : $Url" -ForegroundColor Gray
        & curl.exe -fL --progress-bar -o $tmpPath $Url
        if ($LASTEXITCODE -ne 0) {
            if (Test-Path $tmpPath) { Remove-Item $tmpPath -Force -ErrorAction SilentlyContinue }
            throw "Échec du téléchargement depuis $Url (code $LASTEXITCODE)"
        }
    } else {
        Write-Host "  Téléchargement en cours : $Url" -ForegroundColor Gray
        Invoke-WebRequest -Uri $Url -OutFile $tmpPath -UseBasicParsing
    }
    Move-Item -Path $tmpPath -Destination $DestinationPath -Force
}

function Install-WingetPackage {
    param(
        [string]$PackageId,
        [string]$FriendlyName,
        [string]$FallbackUrl
    )
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "  Installation de $FriendlyName via winget..." -ForegroundColor Cyan
        & winget install -e --id $PackageId --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -eq 0) {
            Refresh-SessionPath
            return $true
        }
        Write-Host "  [AVERTISSEMENT] winget a retourné le code $LASTEXITCODE." -ForegroundColor Yellow
    } else {
        Write-Host "  [INFO] winget n'est pas disponible sur ce poste." -ForegroundColor Yellow
    }
    Write-Host "  Installez manuellement $FriendlyName depuis : $FallbackUrl" -ForegroundColor Yellow
    return $false
}

Write-Header
Set-Location $repoRoot

$missingCount = 0
$hasWinget = [bool](Get-Command winget -ErrorAction SilentlyContinue)
$hasGpuNvidia = [bool](Get-Command nvidia-smi -ErrorAction SilentlyContinue)

# ------------------------------------------------------------------
# 1. Rust (rustc + cargo)
# ------------------------------------------------------------------
Write-Host "[1/5] Langage Rust (cargo / rustc)..." -ForegroundColor Cyan
$cargoCmd = Get-Command cargo -ErrorAction SilentlyContinue
if ($cargoCmd) {
    $rustVer = (& rustc --version 2>$null)
    Write-Host "  [OK] $rustVer" -ForegroundColor Green
} else {
    $missingCount++
    Write-Host "  [MANQUANT] Rust / Cargo introuvable." -ForegroundColor Red
    if (Confirm-Action "Télécharger et installer Rust (Rustlang.Rustup) ?") {
        $ok = Install-WingetPackage -PackageId "Rustlang.Rustup" -FriendlyName "Rust (rustup)" -FallbackUrl "https://rustup.rs/"
        if ($ok -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
            $missingCount--
            Write-Host "  [OK] Rust installé." -ForegroundColor Green
        }
    }
}

# ------------------------------------------------------------------
# 2. Node.js & npm (pour web-ui)
# ------------------------------------------------------------------
Write-Host "[2/5] Node.js & npm (interface Web)..." -ForegroundColor Cyan
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if ($nodeCmd -and $npmCmd) {
    $nodeVer = (& node --version 2>$null)
    $npmVer = (& npm --version 2>$null)
    Write-Host "  [OK] Node $nodeVer / npm $npmVer" -ForegroundColor Green
} else {
    $missingCount++
    Write-Host "  [MANQUANT] Node.js ou npm introuvable." -ForegroundColor Red
    if (Confirm-Action "Télécharger et installer Node.js LTS (OpenJS.NodeJS.LTS) ?") {
        $ok = Install-WingetPackage -PackageId "OpenJS.NodeJS.LTS" -FriendlyName "Node.js LTS" -FallbackUrl "https://nodejs.org/"
        if ($ok -and (Get-Command node -ErrorAction SilentlyContinue)) {
            $missingCount--
            Write-Host "  [OK] Node.js installé." -ForegroundColor Green
        }
    }
}

# ------------------------------------------------------------------
# 3. Moteur IA local llama.cpp (llm/bin/llama-server.exe)
# ------------------------------------------------------------------
Write-Host "[3/5] Moteur IA local llama.cpp (llm/bin/llama-server.exe)..." -ForegroundColor Cyan
$llamaExe = Join-Path $llmBinDir "llama-server.exe"
if (Test-Path $llamaExe) {
    Write-Host "  [OK] llama-server.exe présent dans llm/bin/" -ForegroundColor Green
} else {
    $missingCount++
    $variantHint = if ($hasGpuNvidia) { "CUDA 12.4 (GPU NVIDIA détecté)" } else { "Vulkan/CPU (aucun GPU NVIDIA détecté)" }
    Write-Host "  [MANQUANT] llama-server.exe absent — profil recommandé : $variantHint" -ForegroundColor Yellow
    if (Confirm-Action "Télécharger la dernière version officielle de llama.cpp ($variantHint) dans llm/bin/ ?") {
        try {
            $rels = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=5" -Headers @{ "User-Agent" = "Dramatis-Setup" } -TimeoutSec 15
            $rel = $rels | Where-Object { $_.assets.Count -gt 0 } | Select-Object -First 1
            if (-not $rel) { throw "Aucune release GitHub trouvée avec des binaires." }

            $assetsToDownload = @()
            if ($hasGpuNvidia) {
                $mainZip = $rel.assets | Where-Object { $_.name -match "^llama-.*-bin-win-cuda-12\..*-x64\.zip$" } | Select-Object -First 1
                if (-not $mainZip) {
                    $mainZip = $rel.assets | Where-Object { $_.name -match "^llama-.*-bin-win-cuda-.*-x64\.zip$" } | Select-Object -First 1
                }
                if ($mainZip) {
                    $assetsToDownload += $mainZip
                    $cudaTag = if ($mainZip.name -match "cuda-([0-9]+\.[0-9]+)-x64") { $Matches[1] } else { "12.4" }
                    $cudartZip = $rel.assets | Where-Object { $_.name -eq ("cudart-llama-bin-win-cuda-" + $cudaTag + "-x64.zip") } | Select-Object -First 1
                    if ($cudartZip) { $assetsToDownload += $cudartZip }
                }
            }
            if ($assetsToDownload.Count -eq 0) {
                $fallbackZip = $rel.assets | Where-Object { $_.name -match "^llama-.*-bin-win-vulkan-x64\.zip$" } | Select-Object -First 1
                if (-not $fallbackZip) {
                    $fallbackZip = $rel.assets | Where-Object { $_.name -match "^llama-.*-bin-win-cpu-x64\.zip$" } | Select-Object -First 1
                }
                if ($fallbackZip) { $assetsToDownload += $fallbackZip }
            }
            if ($assetsToDownload.Count -eq 0) { throw "Aucun zip Windows x64 trouvé dans la release $($rel.tag_name)." }

            if (-not (Test-Path $llmBinDir)) { New-Item -ItemType Directory -Path $llmBinDir -Force | Out-Null }
            foreach ($asset in $assetsToDownload) {
                $zipPath = Join-Path $env:TEMP $asset.name
                Download-FileWithProgress -Url $asset.browser_download_url -DestinationPath $zipPath
                Write-Host "  Extraction de $($asset.name) vers llm/bin/ ..." -ForegroundColor Gray
                Expand-Archive -Path $zipPath -DestinationPath $llmBinDir -Force
                Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
            }
            if (Test-Path $llamaExe) {
                $missingCount--
                Write-Host "  [OK] llama.cpp ($($rel.tag_name)) installé dans llm/bin/" -ForegroundColor Green
            }
        } catch {
            Write-Host "  [ERREUR] Impossible d'installer llama.cpp : $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

# ------------------------------------------------------------------
# 4. Modèles GGUF locaux (llm/models/)
# ------------------------------------------------------------------
Write-Host "[4/5] Modèles IA locaux (.gguf dans llm/models/)..." -ForegroundColor Cyan
if (-not (Test-Path $llmModelsDir)) {
    New-Item -ItemType Directory -Path $llmModelsDir -Force | Out-Null
}
$allGgufs = Get-ChildItem -Path $llmModelsDir -Filter "*.gguf" -File -ErrorAction SilentlyContinue
$chatGgufs = $allGgufs | Where-Object { $_.Name -notmatch "bge|embed" }
$embedGgufs = $allGgufs | Where-Object { $_.Name -match "bge|embed" }

if ($chatGgufs -and $chatGgufs.Count -gt 0) {
    $names = ($chatGgufs | Select-Object -ExpandProperty Name) -join ", "
    Write-Host "  [OK] Modèle(s) Chat : $names" -ForegroundColor Green
} else {
    $missingCount++
    Write-Host "  [MANQUANT] Aucun modèle Chat (.gguf) trouvé dans llm/models/." -ForegroundColor Yellow
    if (Confirm-Action "Télécharger le modèle recommandé Qwen3-8B-Q4_K_M.gguf (~5 Go, Hugging Face) ?") {
        try {
            $destChat = Join-Path $llmModelsDir "Qwen3-8B-Q4_K_M.gguf"
            Download-FileWithProgress -Url "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf" -DestinationPath $destChat
            $missingCount--
            Write-Host "  [OK] Qwen3-8B-Q4_K_M.gguf téléchargé." -ForegroundColor Green
        } catch {
            Write-Host "  [ERREUR] Téléchargement Qwen3-8B échoué : $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

if ($embedGgufs -and $embedGgufs.Count -gt 0) {
    $eNames = ($embedGgufs | Select-Object -ExpandProperty Name) -join ", "
    Write-Host "  [OK] Modèle(s) Embeddings : $eNames" -ForegroundColor Green
} else {
    $missingCount++
    Write-Host "  [MANQUANT] Aucun modèle Embeddings (*bge* / *embed*) trouvé dans llm/models/." -ForegroundColor Yellow
    if (Confirm-Action "Télécharger le modèle d'embeddings bge-m3-q8_0.gguf (~635 Mo, Hugging Face) ?") {
        try {
            $destEmbed = Join-Path $llmModelsDir "bge-m3-q8_0.gguf"
            Download-FileWithProgress -Url "https://huggingface.co/gpustack/bge-m3-GGUF/resolve/main/bge-m3-Q8_0.gguf" -DestinationPath $destEmbed
            $missingCount--
            Write-Host "  [OK] bge-m3-q8_0.gguf téléchargé." -ForegroundColor Green
        } catch {
            Write-Host "  [ERREUR] Téléchargement bge-m3 échoué : $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

# ------------------------------------------------------------------
# 5. Dépendances Web (web-ui) & vérification Cargo + dossier workspaces
# ------------------------------------------------------------------
Write-Host "[5/5] Préparation de l'application (web-ui & Rust)..." -ForegroundColor Cyan
$distIndex = Join-Path $webUiDir "dist\index.html"
$nodeModules = Join-Path $webUiDir "node_modules"
if ((Test-Path $nodeModules) -and (Test-Path $distIndex)) {
    Write-Host "  [OK] Interface Web déjà installée et compilée (web-ui/dist/)." -ForegroundColor Green
} else {
    Write-Host "  [À PRÉPARER] web-ui nécessite npm install + npm run build." -ForegroundColor Yellow
    if ((Get-Command npm -ErrorAction SilentlyContinue) -and (Confirm-Action "Installer et compiler l'interface Web (npm install && npm run build) ?")) {
        Set-Location $webUiDir
        if (-not (Test-Path $nodeModules)) {
            & npm install
            if ($LASTEXITCODE -ne 0) { Set-Location $repoRoot; throw "npm install a échoué" }
        }
        & npm run build
        if ($LASTEXITCODE -ne 0) { Set-Location $repoRoot; throw "npm run build a échoué" }
        Set-Location $repoRoot
        Write-Host "  [OK] Interface Web compilée." -ForegroundColor Green
    }
}

if (-not (Test-Path $workspacesDir)) {
    if (-not $CheckOnly) {
        New-Item -ItemType Directory -Path $workspacesDir -Force | Out-Null
        Write-Host "  [OK] Répertoire workspaces/ créé." -ForegroundColor Green
    } else {
        Write-Host "  [INFO] Le répertoire workspaces/ sera créé au premier lancement." -ForegroundColor Gray
    }
} else {
    Write-Host "  [OK] Répertoire workspaces/ présent." -ForegroundColor Green
}

if (-not $CheckOnly -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
    if (Confirm-Action "Pré-compiler le serveur Dramatis maintenant (cargo check --workspace) ?") {
        & cargo check --workspace
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  [OK] Workspace Rust prêt." -ForegroundColor Green
        } else {
            Write-Host "  [AVERTISSEMENT] cargo check a signalé des erreurs." -ForegroundColor Yellow
        }
    }
}

# ------------------------------------------------------------------
# Récapitulatif final
# ------------------------------------------------------------------
Write-Host ""
Write-Host "========================================================" -ForegroundColor Yellow
if ($missingCount -le 0) {
    Write-Host "  Tout est prêt pour lancer Dramatis !" -ForegroundColor Green
    Write-Host "  • Lanceur tout-en-un : double-cliquez sur run\launch-dramatis.bat" -ForegroundColor White
    Write-Host "    (démarre llama.cpp local + serveur Dramatis + ouvre le navigateur)" -ForegroundColor Gray
    Write-Host "  • Adresse Web        : http://127.0.0.1:4780/" -ForegroundColor Cyan
} else {
    Write-Host "  Diagnostic terminé : $missingCount élément(s) manquant(s) ou ignoré(s)." -ForegroundColor Yellow
    Write-Host "  Relancez .\run\install-dramatis.ps1 quand vous souhaiterez compléter l'installation." -ForegroundColor Gray
}
Write-Host "========================================================" -ForegroundColor Yellow

if (-not $CheckOnly -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
    $launchScript = Join-Path $PSScriptRoot "launch-dramatis.ps1"
    if ((Test-Path $launchScript) -and (Confirm-Action "Voulez-vous lancer Dramatis maintenant ?")) {
        Write-Host ""
        & $launchScript
    }
}
