param(
  [Parameter(Mandatory=$true)][string]$Path,
  [int]$Cols = 72
)
Add-Type -AssemblyName System.Drawing
$bmp = [System.Drawing.Bitmap]::FromFile($Path)
$W = $bmp.Width; $H = $bmp.Height
$rows = [int]($Cols * ($H / $W) * 0.5)
if ($rows -lt 8) { $rows = 8 }
Write-Output "SIZE ${W}x${H} grid ${Cols}x${rows}"

function Classify($r, $g, $b, $a) {
  if ($a -lt 30) { return '.' }
  $mx = [Math]::Max($r, [Math]::Max($g, $b))
  $mn = [Math]::Min($r, [Math]::Min($g, $b))
  $sat = $mx - $mn
  $lum = ($r * 0.299 + $g * 0.587 + $b * 0.114)
  if ($sat -lt 26) {
    if ($lum -lt 55) { return 'K' }
    if ($lum -lt 120) { return 'k' }
    if ($lum -lt 190) { return 'w' }
    return 'W'
  }
  $h = 0
  if ($mx -eq $r) { $h = (($g - $b) / $sat) }
  elseif ($mx -eq $g) { $h = 2 + (($b - $r) / $sat) }
  else { $h = 4 + (($r - $g) / $sat) }
  $h = $h * 60
  if ($h -lt 0) { $h += 360 }
  if ($h -lt 18 -or $h -ge 335) { $c = 'R' }
  elseif ($h -lt 42) { $c = 'O' }
  elseif ($h -lt 70) { $c = 'Y' }
  elseif ($h -lt 160) { $c = 'G' }
  elseif ($h -lt 200) { $c = 'C' }
  elseif ($h -lt 255) { $c = 'B' }
  elseif ($h -lt 290) { $c = 'P' }
  else { $c = 'M' }
  if ($lum -lt 70) { return $c.ToString().ToLower() }
  return $c
}

$lumMap = @()
for ($y = 0; $y -lt $rows; $y++) {
  $line = ''
  for ($x = 0; $x -lt $Cols; $x++) {
    $x0 = [int]($x * $W / $Cols); $x1 = [int](($x + 1) * $W / $Cols)
    $y0 = [int]($y * $H / $rows); $y1 = [int](($y + 1) * $H / $rows)
    if ($x1 -le $x0) { $x1 = $x0 + 1 }; if ($y1 -le $y0) { $y1 = $y0 + 1 }
    $sr = 0; $sg = 0; $sb = 0; $sa = 0; $n = 0
    $step = [Math]::Max(1, [int](($x1 - $x0) / 4))
    for ($yy = $y0; $yy -lt $y1; $yy += $step) {
      for ($xx = $x0; $xx -lt $x1; $xx += $step) {
        $p = $bmp.GetPixel($xx, $yy)
        $sr += $p.R; $sg += $p.G; $sb += $p.B; $sa += $p.A; $n++
      }
    }
    $r = $sr / $n; $g = $sg / $n; $b = $sb / $n; $a = $sa / $n
    $line += (Classify $r $g $b $a)
  }
  Write-Output $line
}

# dominant colours from a coarse sample
$buckets = @{}
$stepx = [Math]::Max(1, [int]($W / 160)); $stepy = [Math]::Max(1, [int]($H / 160))
for ($y = 0; $y -lt $H; $y += $stepy) {
  for ($x = 0; $x -lt $W; $x += $stepx) {
    $p = $bmp.GetPixel($x, $y)
    if ($p.A -lt 30) { continue }
    $key = "{0:x1}{1:x1}{2:x1}" -f ([int]($p.R / 16)), ([int]($p.G / 16)), ([int]($p.B / 16))
    if ($buckets.ContainsKey($key)) {
      $e = $buckets[$key]; $e[0] += $p.R; $e[1] += $p.G; $e[2] += $p.B; $e[3] += 1
    } else {
      $buckets[$key] = @([int]$p.R, [int]$p.G, [int]$p.B, 1)
    }
  }
}
$total = ($buckets.Values | ForEach-Object { $_[3] } | Measure-Object -Sum).Sum
$top = $buckets.Values | Sort-Object -Descending { $_[3] } | Select-Object -First 14
Write-Output "PALETTE"
foreach ($e in $top) {
  $n = $e[3]
  $r = [int]($e[0] / $n); $g = [int]($e[1] / $n); $b = [int]($e[2] / $n)
  $pct = [Math]::Round(100 * $n / $total, 1)
  Write-Output ("  #{0:x2}{1:x2}{2:x2}  {3}%" -f $r, $g, $b, $pct)
}
# coarse band palette (top / middle / bottom thirds of the subject bounding box)
Write-Output "BANDS (y thirds, dominant non-bg colours)"
for ($bx = 0; $bx -lt $W; $bx += $stepx) {}
$bands = @(
  @{n='TOP'; y0=0; y1=[int]($H/3)},
  @{n='MID'; y0=[int]($H/3); y1=[int](2*$H/3)},
  @{n='BOT'; y0=[int](2*$H/3); y1=$H}
)
foreach ($band in $bands) {
  $bb = @{}
  for ($y = $band.y0; $y -lt $band.y1; $y += $stepy) {
    for ($x = 0; $x -lt $W; $x += $stepx) {
      $p = $bmp.GetPixel($x, $y)
      if ($p.A -lt 30) { continue }
      $key = "{0:x1}{1:x1}{2:x1}" -f ([int]($p.R / 16)), ([int]($p.G / 16)), ([int]($p.B / 16))
      if ($bb.ContainsKey($key)) { $e = $bb[$key]; $e[0] += $p.R; $e[1] += $p.G; $e[2] += $p.B; $e[3] += 1 }
      else { $bb[$key] = @([int]$p.R, [int]$p.G, [int]$p.B, 1) }
    }
  }
  $tot = ($bb.Values | ForEach-Object { $_[3] } | Measure-Object -Sum).Sum
  $s = ($bb.Values | Sort-Object -Descending { $_[3] } | Select-Object -First 5 | ForEach-Object {
    $n = $_[3]
    ("#{0:x2}{1:x2}{2:x2}({3}%)" -f [int]($_[0]/$n), [int]($_[1]/$n), [int]($_[2]/$n), [Math]::Round(100*$n/$tot,0))
  }) -join ' '
  Write-Output ("  {0}: {1}" -f $band.n, $s)
}
$bmp.Dispose()
