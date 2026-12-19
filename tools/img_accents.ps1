param([Parameter(Mandatory=$true)][string]$Path)
Add-Type -AssemblyName System.Drawing
$bmp = [System.Drawing.Bitmap]::FromFile($Path)
$W = $bmp.Width; $H = $bmp.Height
$step = [Math]::Max(1, [int]($W / 300))
$acc = @{}
for ($y = 0; $y -lt $H; $y += $step) {
  for ($x = 0; $x -lt $W; $x += $step) {
    $p = $bmp.GetPixel($x, $y)
    if ($p.A -lt 40) { continue }
    $mx = [Math]::Max($p.R, [Math]::Max($p.G, $p.B)); $mn = [Math]::Min($p.R, [Math]::Min($p.G, $p.B))
    $sat = $mx - $mn; $lum = 0.299*$p.R + 0.587*$p.G + 0.114*$p.B
    if ($sat -lt 45) { continue }
    $key = "{0:x1}{1:x1}{2:x1}" -f ([int]($p.R/24)), ([int]($p.G/24)), ([int]($p.B/24))
    if ($acc.ContainsKey($key)) { $e = $acc[$key]; $e[0]+=$p.R; $e[1]+=$p.G; $e[2]+=$p.B; $e[3]++; $e[4]+=$y }
    else { $acc[$key] = @([int]$p.R,[int]$p.G,[int]$p.B,1,[double]$y) }
  }
}
$tot = ($acc.Values | ForEach-Object { $_[3] } | Measure-Object -Sum).Sum
Write-Output "ACCENT COLOURS (saturated, total $tot samples)"
$acc.Values | Sort-Object -Descending { $_[3] } | Select-Object -First 16 | ForEach-Object {
  $n = $_[3]
  $r = [int]($_[0]/$n); $g = [int]($_[1]/$n); $b = [int]($_[2]/$n)
  $cy = [int](100 * ($_[4]/$n) / $H)
  $sat = [Math]::Max($r,[Math]::Max($g,$b)) - [Math]::Min($r,[Math]::Min($g,$b))
  Write-Output ("  #{0:x2}{1:x2}{2:x2}  {3}%  y~{4}%  sat {5}" -f $r,$g,$b,[Math]::Round(100*$n/$tot,1),$cy,$sat)
}
# light/bright region colours (for hair, skin, metal highlights) with sat < 45 but lum > 140
$lt = @{}
for ($y = 0; $y -lt $H; $y += $step) {
  for ($x = 0; $x -lt $W; $x += $step) {
    $p = $bmp.GetPixel($x, $y)
    if ($p.A -lt 40) { continue }
    $lum = 0.299*$p.R + 0.587*$p.G + 0.114*$p.B
    if ($lum -lt 130 -or $lum -gt 245) { continue }
    $key = "{0:x1}{1:x1}{2:x1}" -f ([int]($p.R/16)), ([int]($p.G/16)), ([int]($p.B/16))
    if ($lt.ContainsKey($key)) { $e = $lt[$key]; $e[0]+=$p.R; $e[1]+=$p.G; $e[2]+=$p.B; $e[3]++; $e[4]+=$y }
    else { $lt[$key] = @([int]$p.R,[int]$p.G,[int]$p.B,1,[double]$y) }
  }
}
$t2 = ($lt.Values | ForEach-Object { $_[3] } | Measure-Object -Sum).Sum
Write-Output "LIGHT/MID GREY-TONE COLOURS (lum 130-245, total $t2)"
$lt.Values | Sort-Object -Descending { $_[3] } | Select-Object -First 10 | ForEach-Object {
  $n = $_[3]; $r = [int]($_[0]/$n); $g = [int]($_[1]/$n); $b = [int]($_[2]/$n)
  Write-Output ("  #{0:x2}{1:x2}{2:x2}  {3}%  y~{4}%" -f $r,$g,$b,[Math]::Round(100*$n/$t2,1),[int](100*($_[4]/$n)/$H))
}
$bmp.Dispose()
