# r84 训练完成后自动关机看门狗
# 条件：结果 JSON + MP4 都存在 且 训练 python 进程(23272) 已退出 -> shutdown /s /t 120
$runs = "E:\code\feudal3d-summit\simulation\hexapod\runs"
$json = Join-Path $runs "spider-11step-chain24-r84-20261107.json"
$mp4  = Join-Path $runs "spider-11step-chain24-r84-20261107.mp4"
$flag = Join-Path $runs "watchdog-r84-done.txt"

while ($true) {
    Start-Sleep -Seconds 60
    $proc = Get-Process -Id 23272 -ErrorAction SilentlyContinue
    $filesReady = (Test-Path $json) -and (Test-Path $mp4)
    if ($filesReady -and -not $proc) {
        "r84 done at $(Get-Date -Format o)" | Out-File $flag -Encoding utf8
        shutdown /s /t 120 /c "hexapod r84 training finished - auto shutdown"
        exit 0
    }
    if (-not $proc -and -not (Test-Path $json)) {
        # 进程没了但没产出结果 = 训练崩了，不关机，留标记给人看
        "r84 process gone without result at $(Get-Date -Format o)" | Out-File $flag -Encoding utf8
        exit 1
    }
}
