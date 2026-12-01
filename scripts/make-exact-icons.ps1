# Exact-logo icon pipeline: copy/resize the provided JPEG with standard pixel
# scaling (HighQualityBicubic). No tracing, no vectorizing, no generated shapes.
# The source has white corner areas (squircle on a white page); those are
# flood-filled with the image's own dark background colour before scaling.
param(
    [string]$Source = "C:\Users\anton\.qoder\tmp\C--Users-anton-OneDrive-Documents-qoder\images\ce0d08b5-b251-43a7-a0b5-1cab99644d9b\29573916-50b2-4b1e-a5d3-171ca31e29b3.jpg"
)

Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot   # polaris/
$Src  = [System.Drawing.Image]::FromFile($Source)
if ($Src.Width -ne $Src.Height) { throw "source not square: $($Src.Width)x$($Src.Height)" }

function Scale-To([System.Drawing.Image]$img, [int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($img, 0, 0, $size, $size)
    $g.Dispose()
    return $bmp
}

function Save-Png([System.Drawing.Image]$img, [string]$path) {
    $dir = Split-Path -Parent $path
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $img.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    Write-Host "png $($img.Width)x$($img.Height) -> $path"
}

# Flood-fill bright corner areas with the image's own background colour,
# sampled just inside the squircle edge along each corner diagonal.
function Clean-Corners([System.Drawing.Bitmap]$bmp) {
    $w = $bmp.Width; $h = $bmp.Height
    $clean = New-Object System.Drawing.Bitmap($bmp)
    $inset = [int]($w * 0.10)
    $corners = @(
        @(0, 0, ($inset), ($inset)),
        @(($w - 1), 0, ($w - 1 - $inset), ($inset)),
        @(0, ($h - 1), ($inset), ($h - 1 - $inset)),
        @(($w - 1), ($h - 1), ($w - 1 - $inset), ($h - 1 - $inset))
    )
    foreach ($c in $corners) {
        $cx = $c[0]; $cy = $c[1]; $sx = $c[2]; $sy = $c[3]
        $start = $bmp.GetPixel($cx, $cy)
        $bg = $bmp.GetPixel($sx, $sy)
        if (($start.R + $start.G + $start.B) -lt 600) { continue }   # corner already dark
        $seen = New-Object 'System.Collections.Generic.HashSet[int]'
        $stack = New-Object 'System.Collections.Generic.Stack[int]'
        $key = $cy * $w + $cx
        $seen.Add($key) | Out-Null
        $stack.Push($key)
        $replaced = 0
        while ($stack.Count -gt 0 -and $replaced -lt 400000) {
            $k = $stack.Pop()
            $x = $k % $w; $y = [int]([Math]::Floor($k / $w))
            $p = $bmp.GetPixel($x, $y)
            $bright = ($p.R + $p.G + $p.B)
            if ($bright -ge 540) {
                $clean.SetPixel($x, $y, $bg)
                $replaced++
                foreach ($n in @(@(($x + 1), $y), @(($x - 1), $y), @($x, ($y + 1)), @($x, ($y - 1)))) {
                    if ($n[0] -lt 0 -or $n[0] -ge $w -or $n[1] -lt 0 -or $n[1] -ge $h) { continue }
                    $nk = $n[1] * $w + $n[0]
                    if (-not $seen.Contains($nk)) { $seen.Add($nk) | Out-Null; $stack.Push($nk) }
                }
            }
        }
        Write-Host "corner ($cx,$cy) filled $replaced px with $($bg.R),$($bg.G),$($bg.B)"
    }
    return $clean
}

function Write-Ico([System.Drawing.Image]$img, [string]$path, [int[]]$sizes) {
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $bw.Write([UInt16]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    $blobs = @()
    foreach ($s in ($sizes | Sort-Object -Descending)) {
        $b = Scale-To $img $s
        $png = New-Object System.IO.MemoryStream
        $b.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
        $bytes = $png.ToArray()
        $bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([Byte]0)
        $bw.Write([UInt16]1); $bw.Write([UInt16]32)
        $bw.Write([UInt32]$bytes.Length)
        $bw.Write([UInt32]$offset)
        $offset += $bytes.Length
        $blobs += ,$bytes
        $b.Dispose()
    }
    foreach ($bytes in $blobs) { $bw.Write($bytes) }
    $bw.Flush()
    [System.IO.File]::WriteAllBytes($path, $ms.ToArray())
    Write-Host "ico $($sizes -join '/') -> $path"
}

function Write-Icns([System.Drawing.Image]$img, [string]$path) {
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $map = @{ 128 = "ic07"; 256 = "ic08"; 512 = "ic09"; 1024 = "ic10" }
    $chunks = @()
    foreach ($s in @(128, 256, 512, 1024)) {
        $b = Scale-To $img $s
        $png = New-Object System.IO.MemoryStream
        $b.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
        $bytes = $png.ToArray()
        $chunks += [pscustomobject]@{ Tag = $map[$s]; Data = $bytes }
        $b.Dispose()
    }
    $total = 8 + ($chunks | ForEach-Object { 8 + $_.Data.Length } | Measure-Object -Sum).Sum
    $bw.Write("icns".ToCharArray())
    $bw.Write([UInt32]$total)
    foreach ($c in $chunks) {
        $bw.Write($c.Tag.ToCharArray())
        $bw.Write([UInt32](8 + $c.Data.Length))
        $bw.Write($c.Data)
    }
    $bw.Flush()
    [System.IO.File]::WriteAllBytes($path, $ms.ToArray())
    Write-Host "icns -> $path"
}

# Full-bleed cover-fit: the image fills the whole canvas, centre-cropped.
function Write-Splash([System.Drawing.Image]$img, [string]$path, [int]$w, [int]$h) {
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $scale = [Math]::Max($w / $img.Width, $h / $img.Height)
    $dw = [int]($img.Width * $scale); $dh = [int]($img.Height * $scale)
    $g.DrawImage($img, [int](($w - $dw) / 2), [int](($h - $dh) / 2), $dw, $dh)
    $g.Dispose()
    Save-Png $bmp $path
    $bmp.Dispose()
}

$clean = Clean-Corners ([System.Drawing.Bitmap]$Src)

# --- flat icons ---
Save-Png (Scale-To $clean 1024)  "$Root\build\icon.png"
Save-Png (Scale-To $clean 256)   "$Root\src\renderer\assets\track-logo.png"
Save-Png (Scale-To $clean 1024)  "$Root\iphone\resources\icon.png"
Write-Ico  $clean "$Root\build\icon.ico" @(256, 128, 64, 48, 32, 16)
Write-Icns $clean "$Root\build\icon.icns"

# --- splash: full-bleed ---
Write-Splash $clean "$Root\iphone\resources\splash.png"      2732 2732
Write-Splash $clean "$Root\iphone\resources\splash-dark.png" 2732 2732

# --- android mipmaps (full-bleed: the image fills the square) ---
$mip = "$Root\iphone\android\app\src\main\res"
$dens = @{ "mdpi" = 48; "hdpi" = 72; "xhdpi" = 96; "xxhdpi" = 144; "xxxhdpi" = 192 }
foreach ($d in $dens.Keys) {
    $s = $dens[$d]
    $b = Scale-To $clean $s
    Save-Png $b "$mip\mipmap-$d\ic_launcher.png"
    Save-Png $b "$mip\mipmap-$d\ic_launcher_round.png"
    Save-Png $b "$mip\mipmap-$d\ic_launcher_foreground.png"
    $b.Dispose()
}

# --- android splash drawables, full-bleed cover, existing dimensions ---
$splashes = @(
    @{ p = "drawable\splash.png";               w = 480;  h = 320  },
    @{ p = "drawable-land-mdpi\splash.png";     w = 480;  h = 320  },
    @{ p = "drawable-land-hdpi\splash.png";     w = 800;  h = 480  },
    @{ p = "drawable-land-xhdpi\splash.png";    w = 1280; h = 720  },
    @{ p = "drawable-land-xxhdpi\splash.png";   w = 1600; h = 960  },
    @{ p = "drawable-land-xxxhdpi\splash.png";  w = 1920; h = 1280 },
    @{ p = "drawable-port-mdpi\splash.png";     w = 320;  h = 480  },
    @{ p = "drawable-port-hdpi\splash.png";     w = 480;  h = 800  },
    @{ p = "drawable-port-xhdpi\splash.png";    w = 720;  h = 1280 },
    @{ p = "drawable-port-xxhdpi\splash.png";   w = 960;  h = 1600 },
    @{ p = "drawable-port-xxxhdpi\splash.png";  w = 1280; h = 1920 }
)
foreach ($s in $splashes) { Write-Splash $clean "$mip\$($s.p)" $s.w $s.h }

$clean.Dispose()
$Src.Dispose()
Write-Host "done: exact-logo icon set regenerated"
