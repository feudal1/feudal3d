# Registers the logon Scheduled Task for the Feudal3D API (port 8794).
# Idempotent: re-running overwrites. Optional -Test fires the task once.
# Same pattern as ts-assistant: conhost --headless keeps the process in the
# interactive session without any visible terminal window.
param([switch]$Test)
$ErrorActionPreference = 'Stop'

$user = "$env:USERDOMAIN\$env:USERNAME"
$conhost = "$env:SystemRoot\System32\conhost.exe"
$runApi = Join-Path $PSScriptRoot 'run-api.cmd'

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
$action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless C:\Windows\System32\cmd.exe /c `"$runApi`""
Register-ScheduledTask -TaskName 'Feudal3D-api' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Output "registered 'Feudal3D-api'"

if ($Test) {
  Start-ScheduledTask -TaskName 'Feudal3D-api'
  Write-Output 'test run dispatched'
}
