# quadarm autopilot watchdog: relaunch the relay if the process is gone
# (sleep/hibernate kills it several times a night).  Scheduled every 10 min.
$wd = "E:\code\feudal3d-summit\simulation\hexapod"
$alive = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
    Where-Object { $_.CommandLine -match 'autopilot_realquad' }
if (-not $alive) {
    Start-Process -FilePath "python" -ArgumentList "-u autopilot_realquad.py" `
        -WorkingDirectory $wd -WindowStyle Hidden
    "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') relaunched autopilot_realquad" |
        Out-File "$wd\runs\watchdog.log" -Append -Encoding utf8
}
