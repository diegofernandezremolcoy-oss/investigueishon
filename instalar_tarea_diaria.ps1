param(
    [string]$Hora = "09:00",
    [string]$NombreTarea = "SteamCotizarPanelDiario"
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pythonCmd = (Get-Command python -ErrorAction Stop).Source
$updaterScript = Join-Path $scriptDir "update_deals.py"

$action = New-ScheduledTaskAction `
    -Execute $pythonCmd `
    -Argument "`"$updaterScript`"" `
    -WorkingDirectory $scriptDir

$trigger = New-ScheduledTaskTrigger -Daily -At $Hora

$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

Register-ScheduledTask `
    -TaskName $NombreTarea `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Actualiza diariamente los precios, descuentos y reseñas de juegos de Steam para el Panel de Cotización." `
    -Force | Out-Null

Write-Host "Tarea programada '$NombreTarea' instalada correctamente." -ForegroundColor Green
Write-Host "Se ejecutará todos los días a las $Hora (o apenas enciendas el PC si estuvo apagado)."
