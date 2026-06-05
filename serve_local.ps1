param(
  [int]$Port = 8081
)

# Serve the workspace folder where this script lives
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
Set-Location $scriptDir
Write-Host "Serving folder: $scriptDir"

function Test-PortFree([int]$p){
  try{
    $ln = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any,$p);
    $ln.Start(); $ln.Stop();
    return $true
  } catch { return $false }
}

# choose a free port starting at requested Port
$tryPort = $Port
while (-not (Test-PortFree $tryPort)){
  $tryPort = $tryPort + 1
  if ($tryPort -gt ($Port + 100)) { Write-Error "Could not find free port near $Port"; exit 1 }
}
if ($tryPort -ne $Port){ Write-Host "Port $Port in use, selected free port $tryPort instead" }
$Port = $tryPort

# Create a firewall rule only if running as Administrator
function Test-IsAdmin(){
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

$ruleName = "Allow-Webscrap-$Port"
if (Test-IsAdmin){
  if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)){
    try{ New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -LocalPort $Port -Protocol TCP -Action Allow | Out-Null; Write-Host "Firewall rule created: $ruleName" }catch{ Write-Warning "Failed to create firewall rule: $_" }
  } else { Write-Host "Firewall rule already present: $ruleName" }
} else { Write-Warning "Not running as Administrator - firewall rule not created. Run PowerShell as Administrator to allow the port if needed." }

# Prefer private-range IPv4 (192.168.*, 10.* or 172.16-31.*), prefer Ethernet interface
$ip = $null
try{
  $addrs = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.*' -and $_.PrefixLength -gt 1 }
  $private = $addrs | Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)' }
  $eth = $private | Where-Object { $_.InterfaceAlias -match 'Ethernet' -or $_.InterfaceAlias -match 'Local Area Connection' } | Select-Object -First 1
  if ($eth){ $ip = $eth.IPAddress } elseif ($private){ $ip = ($private | Select-Object -First 1).IPAddress } else { $ip = ($addrs | Select-Object -First 1).IPAddress }
} catch { }
if (-not $ip){ $ip = '127.0.0.1' }

Write-Host ""
Write-Host "Access URLs:" -ForegroundColor Green
Write-Host ("  Local: http://localhost:{0}/" -f $Port)
Write-Host ("  LAN:   http://{0}:{1}/" -f $ip, $Port)
Write-Host ""

# Copy LAN URL to clipboard for easy paste on other PCs
try{ ("http://{0}:{1}/" -f $ip, $Port) | Set-Clipboard; Write-Host "LAN URL copied to clipboard." } catch {}

# Start a simple static server. Prefer npx/http-server, fallback to python.
if (Get-Command npx -ErrorAction SilentlyContinue){
  Write-Host "Starting http-server via npx in a new window (press Ctrl+C there to stop)..."
  Start-Process -FilePath "powershell.exe" -ArgumentList ("-NoExit","-Command","npx http-server -p $Port -a 0.0.0.0") -WindowStyle Normal
} elseif (Get-Command http-server -ErrorAction SilentlyContinue){
  Write-Host "Starting http-server (global) in a new window (press Ctrl+C there to stop)..."
  Start-Process -FilePath "powershell.exe" -ArgumentList ("-NoExit","-Command","http-server -p $Port -a 0.0.0.0") -WindowStyle Normal
} elseif (Get-Command python -ErrorAction SilentlyContinue){
  Write-Host "Starting Python http.server in a new window (press Ctrl+C there to stop)..."
  Start-Process -FilePath "powershell.exe" -ArgumentList ("-NoExit","-Command","python -m http.server $Port --bind 0.0.0.0") -WindowStyle Normal
} elseif (Get-Command node -ErrorAction SilentlyContinue){
  Write-Host "Starting built-in Node static server in a new window (press Ctrl+C there to stop)..."
  Start-Process -FilePath "powershell.exe" -ArgumentList ("-NoExit","-Command","node simple_static_server.js $Port") -WindowStyle Normal
} else {
  Write-Host "No npx/http-server or python found. Run one of these manually:" -ForegroundColor Yellow
  Write-Host "  npx http-server -p $Port -a 0.0.0.0"
  Write-Host "  python -m http.server $Port --bind 0.0.0.0"
}

# open default browser to the dashboard
try {
  $url = ("http://{0}:{1}/detailed_dashboard.html" -f $ip, $Port)
  Start-Process $url
} catch {
  # ignore
}
