# =====================================================================
#  Bootstrap do Emissor de NFS-e
#  - Verifica e instala Node.js (via winget) se necessario
#  - Instala dependencias do projeto e o navegador da automacao
#  - Cria o .env na primeira execucao
#  - Sobe o servidor e abre o navegador no sistema
# =====================================================================

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Raiz do projeto = pasta acima de scripts/
$Raiz = Split-Path -Parent $PSScriptRoot
Set-Location $Raiz

function Escrever($texto, $cor = 'White') { Write-Host $texto -ForegroundColor $cor }

# Recarrega o PATH a partir das variaveis de Maquina + Usuario.
# Necessario para enxergar o Node recem-instalado sem reabrir o terminal.
function Atualizar-Path {
  $maquina = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $usuario = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = ($maquina, $usuario | Where-Object { $_ }) -join ';'
}

function Tem-Comando($nome) {
  return [bool](Get-Command $nome -ErrorAction SilentlyContinue)
}

Escrever "=====================================================" 'Cyan'
Escrever "  Emissor de NFS-e - inicializando..." 'Cyan'
Escrever "=====================================================" 'Cyan'

# --- 1) Node.js ------------------------------------------------------
if (-not (Tem-Comando 'node')) {
  Escrever "[1/4] Node.js nao encontrado. Instalando (pode demorar)..." 'Yellow'
  if (-not (Tem-Comando 'winget')) {
    Escrever "ERRO: 'winget' nao esta disponivel nesta maquina." 'Red'
    Escrever "Instale o Node.js LTS manualmente em https://nodejs.org e rode novamente." 'Red'
    exit 1
  }
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  Atualizar-Path
  if (-not (Tem-Comando 'node')) {
    Escrever "Node.js instalado, mas e necessario reabrir o INICIAR.bat para concluir." 'Yellow'
    exit 1
  }
} else {
  Escrever "[1/4] Node.js encontrado ($(node --version))." 'Green'
}

# --- 2) Dependencias do projeto -------------------------------------
if (-not (Test-Path (Join-Path $Raiz 'node_modules'))) {
  Escrever "[2/4] Instalando dependencias do projeto..." 'Yellow'
  npm install
} else {
  Escrever "[2/4] Dependencias ja instaladas." 'Green'
}

# --- 3) Arquivo de configuracao .env --------------------------------
$envPath = Join-Path $Raiz '.env'
if (-not (Test-Path $envPath)) {
  Escrever "[3/4] Criando arquivo de configuracao (.env)..." 'Yellow'
  Copy-Item (Join-Path $Raiz '.env.example') $envPath
} else {
  Escrever "[3/4] Configuracao (.env) ja existe." 'Green'
}

# Descobre a porta configurada (padrao 3000) para abrir o navegador.
$porta = 3000
$linhaPorta = Select-String -Path $envPath -Pattern '^\s*PORTA\s*=\s*(\d+)' -ErrorAction SilentlyContinue
if ($linhaPorta) { $porta = [int]$linhaPorta.Matches[0].Groups[1].Value }
$url = "http://localhost:$porta"

# --- 4) Sobe o servidor e abre o navegador --------------------------
Escrever "[4/4] Iniciando o sistema em $url ..." 'Green'

# Abre o navegador assim que a porta responder (em paralelo ao servidor).
Start-Job -ScriptBlock {
  param($u, $p)
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 700
    try {
      $c = New-Object Net.Sockets.TcpClient
      $c.Connect('127.0.0.1', [int]$p); $c.Close()
      Start-Process $u
      break
    } catch { }
  }
} -ArgumentList $url, $porta | Out-Null

# Servidor em primeiro plano (Ctrl+C encerra).
npm start
