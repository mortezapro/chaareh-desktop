param([int]$Repeats = 2, [string]$Model = 'chareh/ai')

$ErrorActionPreference = 'Stop'
if ($Repeats -lt 2) { throw 'Use at least two repetitions.' }
if ($env:CHAREH_LIVE_BENCHMARK -ne '1' -or !$env:BENCHMARK_DATABASE_URL -or !$env:DEEPSEEK_API_KEY) {
    throw 'Set CHAREH_LIVE_BENCHMARK=1 and provide the isolated database and provider credentials.'
}
if (Get-NetTCPConnection -LocalPort 55440 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 55440 must be free for the isolated backend.'
}
$desktop = (Resolve-Path "$PSScriptRoot/..").Path
$backend = (Resolve-Path "$desktop/../chareh-backend").Path
$batch = 'matrix-' + [guid]::NewGuid().ToString('N')
$output = Join-Path "$desktop/../.tmp/efficiency-benchmark" $batch
New-Item -ItemType Directory -Path $output | Out-Null
$binary = Join-Path $output 'ai-benchmark.exe'
Push-Location $backend
try {
    go build -o $binary ./cmd/ai-benchmark
    if ($LASTEXITCODE -ne 0) { throw 'Benchmark backend build failed.' }
} finally { Pop-Location }

$variants = @('baseline', 'evidence', 'prompt', 'effort')
$variables = @('BENCHMARK_SESSION_TOKEN', 'BENCHMARK_RUN', 'BENCHMARK_SCENARIO',
    'BENCHMARK_MANAGED_MODEL', 'BENCHMARK_DISABLE_EVIDENCE', 'CHAREH_EVIDENCE_PROMPT_EXPERIMENT',
    'AI_ACTION_EFFORT_EXPERIMENT', 'CHAREH_MANAGED_CONTEXT_MODE', 'chareh_AI_API_URL')
$saved = @{}
foreach ($name in $variables) { $saved[$name] = [Environment]::GetEnvironmentVariable($name) }
$results = @()
try {
    $env:chareh_AI_API_URL = 'http://127.0.0.1:55440/v1'
    $env:BENCHMARK_MANAGED_MODEL = $Model
    $env:CHAREH_MANAGED_CONTEXT_MODE = 'legacy'
    foreach ($scenario in @('ui', 'multifile', 'large')) {
        foreach ($variant in $variants) {
            $env:BENCHMARK_SESSION_TOKEN = [guid]::NewGuid().ToString('N')
            $env:BENCHMARK_SCENARIO = $scenario
            $env:BENCHMARK_DISABLE_EVIDENCE = if ($variant -eq 'baseline') { '1' } else { '0' }
            $env:CHAREH_EVIDENCE_PROMPT_EXPERIMENT = if ($variant -eq 'prompt') { 'direct_ranges' } else { $null }
            $env:AI_ACTION_EFFORT_EXPERIMENT = if ($variant -eq 'effort') { 'verified_handoff' } else { $null }
            $log = Join-Path $output "$scenario-$variant"
            $server = Start-Process -FilePath $binary -WorkingDirectory $backend -WindowStyle Hidden -PassThru -RedirectStandardOutput "$log.stdout" -RedirectStandardError "$log.stderr"
            try {
                $ready = $false
                for ($attempt = 0; $attempt -lt 60; $attempt++) {
                    if ($server.HasExited) { throw "Benchmark backend exited. See $log.stderr" }
                    try {
                        $null = Invoke-RestMethod 'http://127.0.0.1:55440/benchmark/usage' -TimeoutSec 2
                        $ready = $true
                        break
                    } catch { Start-Sleep -Seconds 1 }
                }
                if (!$ready) { throw "Benchmark backend unavailable. See $log.stderr" }
                Push-Location $desktop
                try {
                    for ($i = 1; $i -le $Repeats; $i++) {
                        $env:BENCHMARK_RUN = "$batch-$scenario-$variant-$i"
                        & npx vitest run src/testing/live_efficiency_benchmark.test.ts
                        $code = $LASTEXITCODE
                        $report = Join-Path "$desktop/../.tmp/efficiency-benchmark" "$env:BENCHMARK_RUN/report.json"
                        $data = if (Test-Path $report) { Get-Content $report -Raw | ConvertFrom-Json }
                        $results += [pscustomobject]@{
                            scenario = $scenario
                            variant = $variant
                            repetition = $i
                            cache = if ($null -eq $data.firstStepCachedInputTokens) { 'unknown' }
                                elseif ($data.firstStepCachedInputTokens -gt 0) { 'hit' } else { 'no-hit' }
                            exitCode = $code
                            report = $data
                        }
                        $results | ConvertTo-Json -AsArray -Depth 15 | Set-Content (Join-Path $output 'matrix.json')
                    }
                } finally { Pop-Location }
            } finally {
                if (!$server.HasExited) {
                    Stop-Process -Id $server.Id
                    $server.WaitForExit()
                }
            }
        }
    }
} finally {
    foreach ($name in $variables) { [Environment]::SetEnvironmentVariable($name, $saved[$name]) }
}
$summary = foreach ($group in ($results | Group-Object scenario, variant, cache)) {
    $metered = @($group.Group | Where-Object { $_.report.usage.Count -gt 0 -and $_.report.unknownSteps -eq 0 })
    $passed = @($metered | Where-Object { $_.exitCode -eq 0 -and $_.report.accepted })
    $charge = ($metered | ForEach-Object { $_.report.chargeMicrocredits } | Measure-Object -Sum).Sum
    [pscustomobject]@{
        scenario = $group.Group[0].scenario
        variant = $group.Group[0].variant
        cache = $group.Group[0].cache
        attempts = $group.Count
        fullyMetered = $metered.Count
        acceptedAndMetered = $passed.Count
        chargePerAcceptedMicrocredits = if ($passed.Count -gt 0 -and $metered.Count -eq $group.Count) { $charge / $passed.Count }
    }
}
$summary | ConvertTo-Json -AsArray -Depth 5 | Set-Content (Join-Path $output 'summary.json')
Write-Output (Join-Path $output 'matrix.json')
