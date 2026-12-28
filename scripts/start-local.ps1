param(
    [switch]$Fresh,
    [switch]$SkipFrontend,
    [switch]$SkipBackend
)

$ErrorActionPreference = 'Stop'

<#
.SYNOPSIS
    Full local dev stack with a single command.

.DESCRIPTION
    Docker runs only the infrastructure: database, cache, directus,
    directus-bootstrap, the SAML mock IdP (mock-idp + uni-sp, saml-mock
    profile) and edge-nginx. The API and the frontend run
    on the host in dev mode (tsx watch + Vite), so no image rebuild
    is needed while developing.

    - API (dev):      http://127.0.0.1:<API_DEV_PORT, default 8081>
    - Frontend (dev): http://localhost:5173
    - App via edge:   http://localhost:<EDGE_BIND_PORT, default 8088>/
    - Directus admin: http://127.0.0.1:<DIRECTUS_PORT, default 8055>/

    The `api` and `frontend` compose services are intentionally never
    started here. Edge-nginx proxies /api/* to the host API and /*
    to the host Vite server (see docker-compose.dev.yml).

.PARAMETER Fresh
    Recreate database and cache containers. The database bind mount is kept;
    this does not reset or delete the database.

.PARAMETER SkipFrontend
    Start everything except Vite. The frontend can be started manually:
        cd frontend
        npm run dev -- --host 0.0.0.0 --port 5173 --strictPort

.PARAMETER SkipBackend
    Start everything except the host API. Useful when only the
    frontend is being developed (requires an API elsewhere).
#>

$DEFAULT_API_DEV_PORT = '8081'
$VITE_PORT = 5173

function Write-Log {
    param([string]$Message)
    Write-Host "[start-local] $Message"
}

function Assert-Command {
    param([string]$Name)

    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Required command is not available: $Name"
    }
}

function Invoke-Native {
    param(
        [string]$FilePath,
        [string[]]$Arguments,
        [string]$Description
    )

    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Description failed with exit code $LASTEXITCODE."
    }
}

function Invoke-Compose {
    param(
        [string[]]$Arguments,
        [string]$Description
    )

    Invoke-Native `
        -FilePath 'docker' `
        -Arguments (@('compose') + $script:ComposeArguments + $Arguments) `
        -Description $Description
}

function Test-HttpEndpoint {
    param(
        [string]$Url,
        [int]$Attempts = 10
    )

    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 15
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
                Write-Log "Smoke check passed: $Url"
                return
            }
        }
        catch {
            if ($attempt -eq $Attempts) {
                throw "Smoke check failed for $Url`: $($_.Exception.Message)"
            }
        }

        Start-Sleep -Seconds 5
    }

    throw "Smoke check failed for $Url."
}

function Test-SsoEnabled {
    param(
        [string]$Url,
        [int]$Attempts = 10
    )

    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        try {
            $config = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 15 | Select-Object -ExpandProperty Content | ConvertFrom-Json
            if ($config.ssoEnabled -eq $true) {
                Write-Log "Smoke check passed: SSO enabled ($Url)"
                return
            }
        }
        catch {
            if ($attempt -eq $Attempts) {
                throw "Smoke check failed for $Url`: $($_.Exception.Message)"
            }
        }

        Start-Sleep -Seconds 5
    }

    throw "Smoke check failed for $Url`: ssoEnabled is not true (check SAML_* in .env)."
}

function Wait-ForComposeServiceExit {
    param(
        [string]$ServiceName,
        [int]$TimeoutSeconds = 180
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $containerId = [string](& docker compose @script:ComposeArguments ps --all -q $ServiceName)
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to inspect Compose service: $ServiceName"
        }
        $containerId = $containerId.Trim()

        if ($containerId) {
            $state = (& docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' $containerId).Trim()
            if ($LASTEXITCODE -ne 0) {
                throw "Failed to inspect container for Compose service: $ServiceName"
            }

            if ($state -match '^exited\s+(\d+)$') {
                $exitCode = [int]$Matches[1]
                if ($exitCode -eq 0) {
                    return
                }

                & docker compose @script:ComposeArguments logs $ServiceName
                throw "Compose service $ServiceName exited with code $exitCode."
            }
        }

        Start-Sleep -Seconds 2
    }

    throw "Timed out waiting for Compose service $ServiceName to finish."
}

function Get-DotEnvValue {
    param(
        [string]$FilePath,
        [string]$Key,
        [string]$Default
    )

    if (Test-Path $FilePath) {
        foreach ($line in (Get-Content $FilePath)) {
            if ($line -match "^\s*$([regex]::Escape($Key))\s*=\s*(.*)\s*$") {
                $value = $Matches[1].Trim().Trim('"').Trim("'")
                if ($value) {
                    return $value
                }
            }
        }
    }

    return $Default
}

function Free-DevPort {
    param(
        [int]$Port,
        [string]$Owner
    )

    $listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
    $processIds = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($processId in $processIds) {
        if ($processId -le 4 -or $processId -eq $PID) {
            throw "Cannot stop system/current process PID $processId on port $Port ($Owner)."
        }

        $process = Get-Process -Id $processId -ErrorAction SilentlyContinue
        if ($process) {
            Write-Log "Port $Port is occupied by $($process.ProcessName) (PID $processId). Stopping it for $Owner."
            try {
                Stop-Process -InputObject $process -Force -ErrorAction Stop
            }
            catch {
                if (Get-Process -Id $processId -ErrorAction SilentlyContinue) {
                    throw "Failed to stop PID $processId on port $Port`: $($_.Exception.Message)"
                }
            }
        }
    }

    $deadline = (Get-Date).AddSeconds(10)
    while (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
        if ((Get-Date) -ge $deadline) {
            throw "Port $Port is still occupied after stopping its processes ($Owner)."
        }
        Start-Sleep -Milliseconds 250
    }

    if ($processIds.Count -gt 0) {
        Write-Log "Port $Port is free for $Owner."
    }
}

function Stop-BackendDev {
    # Best-effort cleanup of the API dev window: tsx runs inside node
    # processes whose command line points at the backend directory.
    try {
        $backendProcesses = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -like "*$script:BackendRoot*" }
        foreach ($process in $backendProcesses) {
            Write-Log "Stopping leftover backend dev process (PID $($process.ProcessId))"
            Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
        }
    }
    catch {
        Write-Log "Backend dev cleanup skipped: $($_.Exception.Message)"
    }

    if ($script:BackendWindow -and -not $script:BackendWindow.HasExited) {
        try {
            $script:BackendWindow.Kill()
        }
        catch {
            Write-Log "Backend dev window cleanup skipped: $($_.Exception.Message)"
        }
    }
}

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$frontendRoot = Join-Path $projectRoot 'frontend'
$backendRoot = Join-Path $projectRoot 'backend'
$script:BackendRoot = $backendRoot
$script:BackendWindow = $null
$composeFile = Join-Path $projectRoot 'docker-compose.yml'
$composeDevFile = Join-Path $projectRoot 'docker-compose.dev.yml'
$envFile = Join-Path $projectRoot '.env'
$envExampleFile = Join-Path $projectRoot '.env.example'
$script:ComposeArguments = @('-f', $composeFile, '-f', $composeDevFile)

Assert-Command 'docker'

if (-not $SkipFrontend -or -not $SkipBackend) {
    Assert-Command 'node'
    Assert-Command 'npm'
}

if (-not $SkipFrontend) {
    Free-DevPort -Port $VITE_PORT -Owner 'Vite dev server'
}

$apiDevPort = Get-DotEnvValue -FilePath $envFile -Key 'API_DEV_PORT' -Default $DEFAULT_API_DEV_PORT
if (-not $SkipBackend) {
    Free-DevPort -Port ([int]$apiDevPort) -Owner 'API dev server'

    if (-not (Test-Path (Join-Path $backendRoot 'node_modules'))) {
        Write-Log 'backend/node_modules is missing, running npm install'
        Push-Location $backendRoot
        try {
            Invoke-Native -FilePath 'npm' -Arguments @('install') -Description 'Backend npm install'
        }
        finally {
            Pop-Location
        }
    }
}

if (-not $SkipFrontend -and -not (Test-Path (Join-Path $frontendRoot 'node_modules'))) {
    Write-Log 'frontend/node_modules is missing, running npm install'
    Push-Location $frontendRoot
    try {
        Invoke-Native -FilePath 'npm' -Arguments @('install') -Description 'Frontend npm install'
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path $envFile)) {
    if (-not (Test-Path $envExampleFile)) {
        throw "Neither .env nor .env.example found in $projectRoot."
    }

    Write-Log '.env not found, copying from .env.example - review secrets before production use'
    Copy-Item $envExampleFile $envFile
}

# The dev overlay points edge-nginx at the host processes.
$edgePort = Get-DotEnvValue -FilePath $envFile -Key 'EDGE_BIND_PORT' -Default '8088'
$edgeHost = Get-DotEnvValue -FilePath $envFile -Key 'EDGE_BIND_HOST' -Default '127.0.0.1'
if ($edgeHost -eq '0.0.0.0') {
    $edgeHost = '127.0.0.1'
}
$edgeBase = "http://${edgeHost}:${edgePort}"
$mockIdpPort = Get-DotEnvValue -FilePath $envFile -Key 'MOCK_IDP_PORT' -Default '8089'
$samlEnabled = (Get-DotEnvValue -FilePath $envFile -Key 'SAML_ENABLED' -Default 'false') -match '^(true|1|yes|on)$'
if (-not $samlEnabled -and -not $SkipBackend) {
    throw 'SAML_ENABLED=true is required in .env: SSO is the only login, locally through the mock IdP.'
}

Push-Location $projectRoot
try {
    Write-Log 'Validating Compose configuration'
    Invoke-Compose -Arguments @('config', '-q') -Description 'Compose configuration validation'

    # Dev mode runs the API and the frontend on the host, so stale
    # containers from the image-based flow must not keep running.
    Write-Log 'Removing stale api/frontend containers if they exist'
    Invoke-Compose -Arguments @('rm', '-s', '-f', 'api', 'frontend') -Description 'Stale container cleanup'

    if ($Fresh) {
        Write-Log 'Fresh mode: recreating database and cache containers (database files are kept)'
        Invoke-Compose `
            -Arguments @('up', '-d', '--force-recreate', '--no-deps', '--wait', '--wait-timeout', '240', 'database', 'cache') `
            -Description 'Database and cache startup'
    }
    else {
        Write-Log 'Starting database and cache (volumes are kept)'
        Invoke-Compose `
            -Arguments @('up', '-d', '--no-deps', '--wait', '--wait-timeout', '240', 'database', 'cache') `
            -Description 'Database and cache startup'
    }

    Write-Log 'Starting Directus'
    Invoke-Compose `
        -Arguments @('up', '-d', '--no-deps', '--wait', '--wait-timeout', '300', 'directus') `
        -Description 'Directus startup'

    Write-Log 'Building the schema migrator'
    Invoke-Compose -Arguments @('build', 'directus-bootstrap') -Description 'Schema migrator build'

    Write-Log 'Applying the version-controlled Directus schema and indexes'
    Invoke-Compose `
        -Arguments @('up', '-d', '--force-recreate', '--no-deps', 'directus-bootstrap') `
        -Description 'Directus bootstrap migration startup'
    Wait-ForComposeServiceExit -ServiceName 'directus-bootstrap'

    if ($samlEnabled) {
        Write-Log 'Starting SAML mock IdP (saml-mock profile) for SSO login'
        Invoke-Compose `
            -Arguments @('--profile', 'saml-mock', 'up', '-d', '--no-deps', '--wait', '--wait-timeout', '240', 'mock-idp', 'uni-sp') `
            -Description 'SAML mock IdP startup'
    }

    if (-not $SkipBackend) {
        # The backend reads plain process.env (no dotenv), so every value
        # it needs on the host is passed explicitly. Hostnames point at
        # the published container ports (see docker-compose.dev.yml).
        $backendEnv = @{
            PORT                        = $apiDevPort
            DIRECTUS_URL                = 'http://localhost:8055'
            FILES_UPSTREAM              = 'http://localhost:8055'
            PROXY_REDIS_URL             = 'redis://localhost:6379'
            DIRECTUS_TOKEN              = Get-DotEnvValue -FilePath $envFile -Key 'DIRECTUS_TOKEN' -Default ''
            DIRECTUS_ADMIN_EMAIL        = Get-DotEnvValue -FilePath $envFile -Key 'ADMIN_EMAIL' -Default ''
            DIRECTUS_ADMIN_PASSWORD     = Get-DotEnvValue -FilePath $envFile -Key 'ADMIN_PASSWORD' -Default ''
            SUPERADMIN_EMAIL            = Get-DotEnvValue -FilePath $envFile -Key 'ADMIN_EMAIL' -Default ''
            SUPERADMIN_PASSWORD         = Get-DotEnvValue -FilePath $envFile -Key 'ADMIN_PASSWORD' -Default ''
            CORS_ORIGIN                = "http://localhost:${edgePort},http://localhost:${VITE_PORT}"
            WORKFLOW_FILE_STAGING_TTL_SECONDS = Get-DotEnvValue -FilePath $envFile -Key 'WORKFLOW_FILE_STAGING_TTL_SECONDS' -Default '86400'
            ADMIN_ALLOWLIST_EMAILS      = Get-DotEnvValue -FilePath $envFile -Key 'ADMIN_ALLOWLIST_EMAILS' -Default ''
            SAML_ENABLED = Get-DotEnvValue -FilePath $envFile -Key 'SAML_ENABLED' -Default ''
            SAML_SP_ENTITY_ID = Get-DotEnvValue -FilePath $envFile -Key 'SAML_SP_ENTITY_ID' -Default ''
            SAML_SP_ACS_URL = Get-DotEnvValue -FilePath $envFile -Key 'SAML_SP_ACS_URL' -Default ''
            SAML_SP_METADATA_URL = Get-DotEnvValue -FilePath $envFile -Key 'SAML_SP_METADATA_URL' -Default ''
            SAML_IDP_METADATA_PATH = Get-DotEnvValue -FilePath $envFile -Key 'SAML_IDP_METADATA_PATH' -Default ''
            SAML_SP_PRIVATE_KEY_PATH = Get-DotEnvValue -FilePath $envFile -Key 'SAML_SP_PRIVATE_KEY_PATH' -Default ''
            SAML_SP_CERT_PATH = Get-DotEnvValue -FilePath $envFile -Key 'SAML_SP_CERT_PATH' -Default ''
            SAML_JIT_PROVISIONING = Get-DotEnvValue -FilePath $envFile -Key 'SAML_JIT_PROVISIONING' -Default ''
            SAML_FRONTEND_BASE_URL = Get-DotEnvValue -FilePath $envFile -Key 'SAML_FRONTEND_BASE_URL' -Default ''
        }

        $envAssignments = ($backendEnv.GetEnumerator() | ForEach-Object {
            $escaped = $_.Value -replace "'", "''"
            "`$env:$($_.Key)='$escaped'"
        }) -join '; '

        $backendCommand = "$envAssignments; `$Host.UI.RawUI.WindowTitle='formworkflow-api (dev)'; cd '$backendRoot'; npm run dev"
        $runtimeRoot = Join-Path $projectRoot '.runtime'
        New-Item -ItemType Directory -Path $runtimeRoot -Force | Out-Null
        Write-Log "Starting API dev server on port $apiDevPort (logs: .runtime/backend.log and backend-error.log)"
        $script:BackendWindow = Start-Process -FilePath 'powershell.exe' `
            -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $backendCommand) `
            -WorkingDirectory $backendRoot `
            -RedirectStandardOutput (Join-Path $runtimeRoot 'backend.log') `
            -RedirectStandardError (Join-Path $runtimeRoot 'backend-error.log') `
            -WindowStyle Hidden -PassThru

        Write-Log 'Waiting for the API dev server to become healthy'
        Test-HttpEndpoint "http://127.0.0.1:${apiDevPort}/api/healthz" -Attempts 24
    }

    Write-Log 'Starting edge Nginx'
    Invoke-Compose `
        -Arguments @('up', '-d', '--force-recreate', '--no-deps', '--wait', '--wait-timeout', '240', 'edge-nginx') `
        -Description 'Edge Nginx startup'

    Write-Log 'Running smoke checks through edge Nginx'
    Test-HttpEndpoint "$edgeBase/healthz"
    if (-not $SkipBackend) {
        Test-HttpEndpoint "$edgeBase/api/healthz"
    }
    Test-HttpEndpoint "$edgeBase/cms/server/ping"
    if ($samlEnabled) {
        Test-HttpEndpoint "http://127.0.0.1:${mockIdpPort}/simplesaml/saml2/idp/metadata.php"
        if (-not $SkipBackend) {
            Test-SsoEnabled "$edgeBase/api/auth/config"
        }
    }

    if ($SkipFrontend) {
        Write-Log 'Stack is up (frontend was skipped).'
        Write-Log 'Start the frontend manually:'
        Write-Log '    cd frontend'
        Write-Log '    npm run dev -- --host 0.0.0.0 --port 5173 --strictPort'
        Write-Log "Then open: $edgeBase/"
        Write-Log 'Stop the Docker services with: docker compose -f docker-compose.yml -f docker-compose.dev.yml down'
        return
    }

    Write-Log "Opening the app at $edgeBase/ - starting Vite on 0.0.0.0:${VITE_PORT}"
    Write-Log 'Press Ctrl+C to stop Vite and the API dev server (Docker services keep running).'

    Push-Location $frontendRoot
    try {
        & npm run dev -- --host 0.0.0.0 --port $VITE_PORT --strictPort
        if ($LASTEXITCODE -ne 0) {
            throw "Vite exited with code $LASTEXITCODE."
        }
    }
    finally {
        Pop-Location
    }

    # Vite stopped, so the dev session ends here: take the API dev
    # server down as well, otherwise the next run would fail on the
    # port check. Docker services keep running for a fast restart.
    Write-Log 'Vite stopped, shutting down the API dev server'
    Stop-BackendDev
}
finally {
    Pop-Location
}
