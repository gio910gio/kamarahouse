Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing

$pdfPath = 'C:\Users\Gio\Videos\web or app\KamaraHouse\.codex_tmp\payroll-docx-render\KamaraHouse_Payroll_Module_Requirements_v1.0.pdf'
$pageDir = 'C:\Users\Gio\Videos\web or app\KamaraHouse\.codex_tmp\payroll-docx-render\pages'
$contactDir = 'C:\Users\Gio\Videos\web or app\KamaraHouse\.codex_tmp\payroll-docx-render\contact-sheets'

New-Item -ItemType Directory -Path $pageDir -Force | Out-Null
New-Item -ItemType Directory -Path $contactDir -Force | Out-Null

function Await-Result($operation, [Type]$resultType) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object {
      $_.Name -eq 'AsTask' -and
      $_.IsGenericMethod -and
      $_.GetGenericArguments().Count -eq 1 -and
      $_.GetParameters().Count -eq 1
    } |
    Select-Object -First 1

  $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
  $task.Wait()
  return $task.Result
}

function Await-Action($operation) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object {
      $_.Name -eq 'AsTask' -and
      -not $_.IsGenericMethod -and
      $_.GetParameters().Count -eq 1
    } |
    Select-Object -First 1

  $task = $method.Invoke($null, @($operation))
  $task.Wait()
}

$storageFileType = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$pdfType = [Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
$streamType = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$readerType = [Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime]

$file = Await-Result ($storageFileType::GetFileFromPathAsync($pdfPath)) $storageFileType
$pdf = Await-Result ($pdfType::LoadFromFileAsync($file)) $pdfType

$pagePaths = @()
for ($pageIndex = 0; $pageIndex -lt $pdf.PageCount; $pageIndex++) {
  $page = $pdf.GetPage($pageIndex)
  $stream = New-Object $streamType
  Await-Action ($page.RenderToStreamAsync($stream))
  $stream.Seek(0)
  $reader = New-Object $readerType($stream.GetInputStreamAt(0))
  [void](Await-Result ($reader.LoadAsync([uint32]$stream.Size)) ([uint32]))
  $bytes = New-Object byte[] $stream.Size
  $reader.ReadBytes($bytes)
  $output = Join-Path $pageDir ('page-{0:D2}.png' -f ($pageIndex + 1))
  [IO.File]::WriteAllBytes($output, $bytes)
  $pagePaths += $output
  $reader.Dispose()
  $stream.Dispose()
  $page.Dispose()
}

$sample = [System.Drawing.Image]::FromFile($pagePaths[0])
$pageWidth = $sample.Width
$pageHeight = $sample.Height
$sample.Dispose()

$gutter = 24
$labelHeight = 32
$sheetWidth = $pageWidth * 2 + $gutter * 3
$sheetHeight = ($pageHeight + $labelHeight) * 2 + $gutter * 3
$font = New-Object System.Drawing.Font('Arial', 13, [System.Drawing.FontStyle]::Bold)
$labelBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(23, 54, 93))
$labelFill = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(232, 238, 245))
$backgroundBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(199, 205, 212))

for ($start = 0; $start -lt $pagePaths.Count; $start += 4) {
  $bitmap = New-Object System.Drawing.Bitmap($sheetWidth, $sheetHeight)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.FillRectangle($backgroundBrush, 0, 0, $sheetWidth, $sheetHeight)
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

  for ($offset = 0; $offset -lt 4; $offset++) {
    $index = $start + $offset
    if ($index -ge $pagePaths.Count) {
      break
    }

    $row = [math]::Floor($offset / 2)
    $col = $offset % 2
    $left = $gutter + $col * ($pageWidth + $gutter)
    $top = $gutter + $row * ($pageHeight + $labelHeight + $gutter)
    $graphics.FillRectangle($labelFill, $left, $top, $pageWidth, $labelHeight)
    $graphics.DrawString(('Page {0}' -f ($index + 1)), $font, $labelBrush, $left + 10, $top + 7)
    $image = [System.Drawing.Image]::FromFile($pagePaths[$index])
    $graphics.DrawImage($image, $left, $top + $labelHeight, $pageWidth, $pageHeight)
    $image.Dispose()
  }

  $contactNumber = [int]([math]::Floor($start / 4) + 1)
  $contactPath = Join-Path $contactDir ('contact-{0:D2}.jpg' -f $contactNumber)
  $bitmap.Save($contactPath, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $graphics.Dispose()
  $bitmap.Dispose()
}

$font.Dispose()
$labelBrush.Dispose()
$labelFill.Dispose()
$backgroundBrush.Dispose()

[pscustomobject]@{
  Pages = $pdf.PageCount
  PageWidth = $pageWidth
  PageHeight = $pageHeight
  PageDirectory = $pageDir
  ContactDirectory = $contactDir
} | ConvertTo-Json
