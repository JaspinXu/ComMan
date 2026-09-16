[CmdletBinding()]
param([string]$CondaEnv = "")

$ErrorActionPreference = "Stop"
$envName = $CondaEnv
$projectRoot = Split-Path -Parent $PSScriptRoot

function Invoke-InProjectEnvironment {
  param([Parameter(Mandatory = $true)][string[]]$Command)
  if ($envName) { & conda run --no-capture-output -n $envName @Command }
  else { & $Command[0] @($Command | Select-Object -Skip 1) }
  if ($LASTEXITCODE -ne 0) { throw "Verification failed in '$envName': $($Command -join ' ')" }
}

if ($envName -and -not (Get-Command conda -ErrorAction SilentlyContinue)) {
  throw "Conda was not found. Open Anaconda Prompt or add Conda to PATH."
}

Push-Location $projectRoot
try {
  Write-Host "Verifying full stack (Conda override: $envName)" -ForegroundColor Cyan
  Invoke-InProjectEnvironment @("python", "-m", "pip", "install", "-r", "backend/requirements-dev.txt")
  Invoke-InProjectEnvironment @("python", "-c", "import sys, fastapi, uvicorn, httpx, pydantic; print('Python:', sys.version.split()[0], '|', sys.executable)")
  Invoke-InProjectEnvironment @("python", "-m", "unittest", "discover", "-s", "backend/tests", "-v")
  Invoke-InProjectEnvironment @("python", "-m", "ruff", "check", "backend")
  Invoke-InProjectEnvironment @("python", "-m", "mypy")
  Invoke-InProjectEnvironment @("lint-imports")
  Invoke-InProjectEnvironment @("node", "--version")
  Invoke-InProjectEnvironment @("npm", "--version")
  Invoke-InProjectEnvironment @("npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund")
  Invoke-InProjectEnvironment @("npm", "run", "verify")
  Invoke-InProjectEnvironment @("npm", "run", "test:contract")
  Write-Host "Full-stack local verification passed." -ForegroundColor Green
}
finally { Pop-Location }
