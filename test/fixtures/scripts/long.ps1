$enfant = Start-Process -FilePath powershell.exe -ArgumentList "-NoProfile","-Command","Start-Sleep 30" -WindowStyle Hidden -PassThru
Write-Output "ENFANT:$($enfant.Id)"
Write-Output "SCRIPT:$PID"
Start-Sleep 30
