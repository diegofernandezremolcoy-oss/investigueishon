param(
    [string]$NombreTarea = "SteamCotizarPanelDiario"
)

if (Get-ScheduledTask -TaskName $NombreTarea -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $NombreTarea -Confirm:$false
    Write-Host "Tarea programada '$NombreTarea' eliminada." -ForegroundColor Yellow
} else {
    Write-Host "No existe la tarea programada '$NombreTarea'."
}
