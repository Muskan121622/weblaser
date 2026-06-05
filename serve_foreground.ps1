param(
  [int]$Port = 8081,
  [string]$Root = $(Get-Location)
)

Add-Type -AssemblyName System.Net.Sockets
Add-Type -AssemblyName System.Text

Write-Host "Serving folder: $Root on port $Port (foreground). Press Ctrl+C to stop."

function Get-ContentType($path){
  $ext = [System.IO.Path]::GetExtension($path).ToLower()
  switch ($ext){
    '.html' { 'text/html' }
    '.htm'  { 'text/html' }
    '.js'   { 'application/javascript' }
    '.css'  { 'text/css' }
    '.json' { 'application/json' }
    '.png'  { 'image/png' }
    '.jpg'  { 'image/jpeg' }
    '.jpeg' { 'image/jpeg' }
    '.gif'  { 'image/gif' }
    '.svg'  { 'image/svg+xml' }
    '.pdf'  { 'application/pdf' }
    '.txt'  { 'text/plain' }
    '.csv'  { 'text/csv' }
    default { 'application/octet-stream' }
  }
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Port)
$listener.Start()

try{
  while ($true){
    $client = $listener.AcceptTcpClient()
    Start-Job -ScriptBlock {
      param($client, $root)
      try{
        $stream = $client.GetStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $writer = New-Object System.IO.StreamWriter($stream)
        $requestLine = $reader.ReadLine()
        if (-not $requestLine){ $client.Close(); return }
        $tokens = $requestLine -split ' '
        $method = $tokens[0]
        $rawPath = $tokens[1]
        # Drain headers
        while (($line = $reader.ReadLine()) -and $line -ne ''){ }

        $path = [System.Uri]::UnescapeDataString($rawPath)
        if ($path -eq '/') { $path = '/detailed_dashboard.html' }
        $localPath = Join-Path $root ($path.TrimStart('/').Replace('/','\\'))
        $localPath = [System.IO.Path]::GetFullPath($localPath)
        if (-not $localPath.StartsWith((Get-Item $root).FullName, [System.StringComparison]::OrdinalIgnoreCase)){
          $response = "HTTP/1.1 403 Forbidden`r`nContent-Length: 0`r`n`r`n"
          $bytes = [System.Text.Encoding]::UTF8.GetBytes($response)
          $stream.Write($bytes,0,$bytes.Length)
          $client.Close(); return
        }

        if (Test-Path $localPath -PathType Leaf){
          $bytes = [System.IO.File]::ReadAllBytes($localPath)
          $ct = Get-ContentType $localPath
          $header = "HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
          $hbytes = [System.Text.Encoding]::ASCII.GetBytes($header)
          $stream.Write($hbytes,0,$hbytes.Length)
          $stream.Write($bytes,0,$bytes.Length)
        } else {
          $body = "404 Not Found"
          $header = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
          $hbytes = [System.Text.Encoding]::ASCII.GetBytes($header)
          $bbytes = [System.Text.Encoding]::UTF8.GetBytes($body)
          $stream.Write($hbytes,0,$hbytes.Length)
          $stream.Write($bbytes,0,$bbytes.Length)
        }
        $stream.Flush()
        $client.Close()
      } catch {
        try{ $client.Close() } catch {}
      }
    } -ArgumentList $client, $Root | Out-Null
  }
} finally {
  $listener.Stop()
}
