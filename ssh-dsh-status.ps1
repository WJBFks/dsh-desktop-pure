& {
  $ErrorActionPreference = 'Stop'
  $installed = 'missing'
  $state = 'unknown'
  $ports = @()
  if (Get-Command dsh -CommandType Application,ExternalScript -ErrorAction SilentlyContinue) { $installed = 'yes' }
  try {
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $nodes = Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='dsh.exe'"
    $web = foreach ($node in $nodes) {
      if ($node.CommandLine -notmatch '(?:^|[\\/"\s])(?:dsh(?:\.exe)?|@deepseek-ai[\\/]dsh[\\/](?:(?:lib|dist|bin)[\\/])?(?:bin|cli|index|dsh)\.[cm]?js)"?\s+(?:--profile[=\s]+)?"?web"?(?:\s|$)') { continue }
      if ((Invoke-CimMethod -InputObject $node -MethodName GetOwnerSid).Sid -eq $sid) { $node.ProcessId }
    }
    $state = 'unseen'
    if ($web) {
      $installed = 'yes'
      $state = 'running'
      $ports = @(Get-NetTCPConnection -State Listen -OwningProcess $web -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort -Unique)
    }
  } catch { }
  Write-Output (("PURE_DSH_V1 $installed $state " + ($ports -join ' ')).TrimEnd())
}
