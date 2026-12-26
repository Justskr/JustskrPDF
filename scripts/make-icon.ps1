Add-Type -AssemblyName System.Drawing

$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.Clear([System.Drawing.Color]::Transparent)

# 圆角方形底
$radius = 56
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(0, 0, $radius, $radius, 180, 90)
$path.AddArc($size - $radius, 0, $radius, $radius, 270, 90)
$path.AddArc($size - $radius, $size - $radius, $radius, $radius, 0, 90)
$path.AddArc(0, $size - $radius, $radius, $radius, 90, 90)
$path.CloseFigure()

$rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 37, 99, 235)), ([System.Drawing.Color]::FromArgb(255, 29, 78, 216)), 90.0
$g.FillPath($brush, $path)

# 白色 J + 文档折角
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 17
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$g.DrawLine($pen, 149, 52, 149, 128)
$g.DrawArc($pen, 86, 96, 63, 63, 0, 180)

$font = New-Object System.Drawing.Font "Segoe UI", 30, ([System.Drawing.FontStyle]::Bold)
$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = [System.Drawing.StringAlignment]::Center
$g.DrawString("PDF", $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, 172, 256, 56), $fmt)

$g.Dispose()
$png = "C:\Users\ASUS\Doubao\chats\2026-12-24\new-chat-6\JustskrPDF\build\icon.png"
$bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

# 把 256x256 PNG 包成 ICO（单条目，PNG 负载，Vista 以上支持）
$pngBytes = [System.IO.File]::ReadAllBytes($png)
$stream = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter $stream
$writer.Write([UInt16]0)      # reserved
$writer.Write([UInt16]1)      # type = icon
$writer.Write([UInt16]1)      # count
$writer.Write([Byte]0)        # width 256
$writer.Write([Byte]0)        # height 256
$writer.Write([Byte]0)        # palette
$writer.Write([Byte]0)        # reserved
$writer.Write([UInt16]1)      # planes
$writer.Write([UInt16]32)     # bpp
$writer.Write([UInt32]$pngBytes.Length)
$writer.Write([UInt32]22)     # offset
$writer.Write($pngBytes)
$writer.Flush()
[System.IO.File]::WriteAllBytes("C:\Users\ASUS\Doubao\chats\2026-12-24\new-chat-6\JustskrPDF\build\icon.ico", $stream.ToArray())
$writer.Dispose()
Write-Output "icon.ico 已生成"
