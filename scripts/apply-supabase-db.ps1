$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$envPath = Join-Path $root '.env.db.local'
$rootEnvPath = Join-Path $root '.env'
$frontendEnvPath = Join-Path $root '.env.local'

if (-not (Test-Path $envPath)) {
  throw "Missing .env.db.local"
}

function Import-DotEnv($path) {
  if (-not (Test-Path $path)) {
    return
  }

  Get-Content $path | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#') -or -not $line.Contains('=')) {
      return
    }

    $parts = $line.Split('=', 2)
    $name = $parts[0].Trim()
    $value = $parts[1].Trim().Trim('"').Trim("'")
    if ([string]::IsNullOrWhiteSpace($value)) {
      return
    }

    [Environment]::SetEnvironmentVariable($name, $value, 'Process')
  }
}

Import-DotEnv $rootEnvPath
Import-DotEnv $frontendEnvPath
Import-DotEnv $envPath

if (-not $env:SUPABASE_PROJECT_REF -and $env:VITE_SUPABASE_URL) {
  $uri = [Uri]$env:VITE_SUPABASE_URL
  $env:SUPABASE_PROJECT_REF = $uri.Host.Split('.')[0]
}

Push-Location $root
try {
  if ($env:SUPABASE_DB_URL) {
    supabase db push --db-url $env:SUPABASE_DB_URL --yes
    exit $LASTEXITCODE
  }

  if ($env:SUPABASE_PROJECT_REF -and $env:SUPABASE_DB_PASSWORD) {
    $encodedPassword = [Uri]::EscapeDataString($env:SUPABASE_DB_PASSWORD)
    $dbUrl = "postgresql://postgres:$encodedPassword@db.$($env:SUPABASE_PROJECT_REF).supabase.co:5432/postgres"
    supabase db push --db-url $dbUrl --yes
    exit $LASTEXITCODE
  }

  throw "Fill SUPABASE_DB_URL or SUPABASE_DB_PASSWORD in .env.db.local"
}
finally {
  Pop-Location
}
