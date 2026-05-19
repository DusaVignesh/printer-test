# Comprehensive API Test Suite
$Base = "http://localhost:3099"
$Passed = 0
$Failed = 0
$Failures = @()

function Assert($condition, $label) {
    if ($condition) { $script:Passed++; return $true }
    $script:Failed++
    $script:Failures += $label
    Write-Host "  FAIL: $label" -ForegroundColor Red
    return $false
}

function Api($method, $path, $body) {
    $uri = "$Base$path"
    $bodyJson = ''
    if ($body) { $bodyJson = (ConvertTo-Json $body -Depth 10 -Compress) }

    # Use raw HttpWebRequest for reliable error-body capture (PS 5.1 doesn't expose error body via Invoke-WebRequest)
    $req = [System.Net.HttpWebRequest]::Create($uri)
    $req.Method = $method
    $req.ContentType = 'application/json'
    $req.Timeout = 15000

    if ($bodyJson) {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($bodyJson)
        $req.ContentLength = $bytes.Length
        $stream = $req.GetRequestStream()
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Close()
    }

    try {
        $resp = $req.GetResponse()
        $sc = [int]$resp.StatusCode
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $raw = $reader.ReadToEnd()
        $reader.Close(); $resp.Close()
        try { $json = $raw | ConvertFrom-Json } catch { $json = $raw }
        return @{ status = $sc; body = $json; raw = $raw }
    } catch [System.Net.WebException] {
        $resp = $_.Exception.Response
        $sc = [int]$resp.StatusCode
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $raw = $reader.ReadToEnd()
        $reader.Close(); $resp.Close()
        try { $json = $raw | ConvertFrom-Json } catch { $json = $raw }
        return @{ status = $sc; body = $json; raw = $raw }
    }
}

Write-Host "=== API Endpoint Tests ===" -ForegroundColor Cyan

# ---- GET / (static HTML) ----
Write-Host "`n--- GET / (static HTML) ---" -ForegroundColor Yellow
$r = Api GET "/"
Assert ($r.status -eq 200) "GET / -> 200"
Assert ($r.raw -match '<!DOCTYPE html>') "GET / -> returns HTML doctype"
Assert ($r.raw -match 'Receipt Printing Demo') "GET / -> contains page title"
Assert ($r.raw -match 'receipt') "GET / -> contains receipt content"

# ---- GET /api/printers ----
Write-Host "`n--- GET /api/printers ---" -ForegroundColor Yellow
$r = Api GET "/api/printers"
Assert ($r.status -eq 200) "GET /api/printers -> 200"
Assert ($r.body.windows -is [array]) "GET /api/printers -> windows is array"
Assert ($r.body.com -is [array]) "GET /api/printers -> com is array"
Assert ($r.body.defaultPrinter -is [string] -or $null -eq $r.body.defaultPrinter) "GET /api/printers -> defaultPrinter present"
if ($r.body.windows.Count -gt 0) {
    $w = $r.body.windows[0]
    Assert ($w.name -is [string]) "GET /api/printers -> windows entry has name"
    Assert ($w.connectionType -eq 'windows') "GET /api/printers -> windows entry connectionType=windows"
}
if ($r.body.com.Count -gt 0) {
    Assert ($r.body.com[0].path -is [string]) "GET /api/printers -> com entry has path"
    Assert ($r.body.com[0].connectionType -eq 'serial') "GET /api/printers -> com entry connectionType=serial"
}

# ---- GET /api/com-ports ----
Write-Host "`n--- GET /api/com-ports ---" -ForegroundColor Yellow
$r = Api GET "/api/com-ports"
Assert ($r.status -eq 200) "GET /api/com-ports -> 200"
Assert ($r.body -is [array]) "GET /api/com-ports -> returns array"

# ---- POST /api/print: Validation ----
$baseData = @{
    storeName = 'Test Store'
    storeAddress = '123 Test St'
    storePhone = '555-0000'
    orderNo = 'TST-001'
    cashier = 'TestCashier'
    paymentMethod = 'Cash'
    date = 'Jan 1, 2026'
    time = '12:00 PM'
    items = @(
        @{ name = 'Item A'; qty = 2; price = 5.00 }
        @{ name = 'Item B'; qty = 1; price = 10.00 }
    )
    subtotal = '20.00'
    taxRate = '8.5'
    tax = '1.70'
    discount = '0'
    total = '21.70'
}

Write-Host "`n--- POST /api/print: Validation ---" -ForegroundColor Yellow

$r = Api POST "/api/print" @{}
Assert ($r.status -eq 400) "POST empty body -> 400"
Assert ($r.body.error -match 'connectionType') "POST empty body -> error mentions connectionType"

$r = Api POST "/api/print" @{ connectionType = 'tcp' }
Assert ($r.status -eq 400) "POST missing receiptData -> 400"

$r = Api POST "/api/print" @{ receiptData = $baseData }
Assert ($r.status -eq 400) "POST missing connectionType -> 400"

$r = Api POST "/api/print" @{ connectionType = 'bluetooth'; receiptData = $baseData }
Assert ($r.status -eq 400) "POST unknown type 'bluetooth' -> 400"
Assert ($r.body.error -match 'Unknown connection type') "POST unknown type -> descriptive error"

$r = Api POST "/api/print" @{ connectionType = ''; receiptData = $baseData }
Assert ($r.status -eq 400) "POST empty string connectionType -> 400"

# ---- POST /api/print: TCP ----
Write-Host "`n--- POST /api/print: TCP ---" -ForegroundColor Yellow

$r = Api POST "/api/print" @{ connectionType = 'tcp'; config = @{}; receiptData = $baseData }
Assert ($r.status -eq 400) "POST TCP no host -> 400"

$r = Api POST "/api/print" @{ connectionType = 'tcp'; config = @{ host = '' }; receiptData = $baseData }
Assert ($r.status -eq 400) "POST TCP empty host -> 400"

$r = Api POST "/api/print" @{ connectionType = 'tcp'; config = @{ host = '192.0.2.1' }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST TCP unreachable IP -> 500"
Assert ($r.body.error -eq 'Print failed') "POST TCP unreachable -> error=Print failed"
Assert ($null -ne $r.body.details) "POST TCP unreachable -> has details"

$r = Api POST "/api/print" @{ connectionType = 'tcp'; config = @{ host = 'invalid.invalid.invalid' }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST TCP invalid DNS -> 500"

$r = Api POST "/api/print" @{ connectionType = 'tcp'; config = @{ host = '192.0.2.1'; port = 12345 }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST TCP custom port unreachable -> 500"

# ---- POST /api/print: Serial ----
Write-Host "`n--- POST /api/print: Serial ---" -ForegroundColor Yellow

$r = Api POST "/api/print" @{ connectionType = 'serial'; config = @{}; receiptData = $baseData }
Assert ($r.status -eq 400) "POST serial no port -> 400"

$r = Api POST "/api/print" @{ connectionType = 'serial'; config = @{ port = '' }; receiptData = $baseData }
Assert ($r.status -eq 400) "POST serial empty port -> 400"

$r = Api POST "/api/print" @{ connectionType = 'serial'; config = @{ port = 'COM99' }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST serial bad port -> 500"

$r = Api POST "/api/print" @{ connectionType = 'serial'; config = @{ port = 'COM99'; baudRate = 115200; dataBits = 7; parity = 'even'; stopBits = 2; flowControl = $true }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST serial full options bad port -> 500"

$r = Api POST "/api/print" @{ connectionType = 'serial'; config = @{ port = 'COM99'; baudRate = 0 }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST serial baudRate 0 -> 500"

$r = Api POST "/api/print" @{ connectionType = 'serial'; config = @{ port = 'COM99'; baudRate = -1 }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST serial negative baudRate -> 500"

# ---- POST /api/print: Windows ----
Write-Host "`n--- POST /api/print: Windows ---" -ForegroundColor Yellow

$r = Api POST "/api/print" @{ connectionType = 'windows'; config = @{}; receiptData = $baseData }
Assert ($r.status -eq 400) "POST windows no printerName -> 400"

$r = Api POST "/api/print" @{ connectionType = 'windows'; config = @{ printerName = '' }; receiptData = $baseData }
Assert ($r.status -eq 400) "POST windows empty printerName -> 400"

$r = Api POST "/api/print" @{ connectionType = 'windows'; config = @{ printerName = 'Nonexistent Printer XYZ 999' }; receiptData = $baseData }
Assert ($r.status -eq 500) "POST windows bad printer -> 500"

# ---- POST /api/print: File (should always work) ----
Write-Host "`n--- POST /api/print: File Output ---" -ForegroundColor Yellow

$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $baseData }
Assert ($r.status -eq 200) "POST file basic -> 200"
Assert ($r.body.success -eq $true) "POST file -> success=true"
Assert ($r.body.filePath -match '\.bin$') "POST file -> path ends with .bin"
Assert ($r.body.size -gt 0) "POST file -> size > 0"
Assert (Test-Path $r.body.filePath) "POST file -> file exists on disk"
$stat = Get-Item $r.body.filePath
Assert ($stat.Length -eq $r.body.size) "POST file -> reported size matches file size"

# ---- POST /api/print: Edge Cases (File output) ----
Write-Host "`n--- POST /api/print: Data Edge Cases ---" -ForegroundColor Yellow

# Empty items array
$ed = $baseData.Clone(); $ed.items = @(); $ed.subtotal = '0.00'; $ed.tax = '0.00'; $ed.total = '0.00'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST empty items -> 200"
Assert ($r.body.size -gt 0) "POST empty items -> has output"

# Zero price
$ed = $baseData.Clone(); $ed.items = @(@{ name = 'Free'; qty = 1; price = 0 }); $ed.subtotal = '0.00'; $ed.tax = '0.00'; $ed.total = '0.00'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST zero price -> 200"

# Zero qty
$ed = $baseData.Clone(); $ed.items = @(@{ name = 'ZeroQty'; qty = 0; price = 5.00 }); $ed.subtotal = '0.00'; $ed.tax = '0.00'; $ed.total = '0.00'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST zero qty -> 200"

# Negative values
$ed = $baseData.Clone(); $ed.items = @(@{ name = 'Neg'; qty = -1; price = -5.00 })
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST negative qty/price -> 200"

# Large quantity
$ed = $baseData.Clone(); $ed.items = @(@{ name = 'Bulk'; qty = 99999; price = 0.01 })
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST huge qty -> 200"

# Long item name
$ed = $baseData.Clone(); $ed.items = @(@{ name = ('A' * 200); qty = 1; price = 9.99 })
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST 200-char name -> 200"

# Empty strings
$ed = $baseData.Clone(); $ed.storeName = ''; $ed.storeAddress = ''; $ed.storePhone = ''; $ed.cashier = ''
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST empty strings -> 200"

# Special characters
$ed = $baseData.Clone(); $ed.storeName = "Café & Bistro <script>alert('xss')</script>"
$ed.orderNo = 'ORD-001<img src=x>'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST HTML/script in fields -> 200"

# Unicode / emoji
$ed = $baseData.Clone(); $ed.storeName = "Café 咖啡 ☕"
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST unicode/emoji -> 200"

# 100 items
$ed = $baseData.Clone(); $ed.items = @()
for ($i = 0; $i -lt 100; $i++) {
    $ed.items += @{ name = "Item $i"; qty = 1; price = [math]::Round((Get-Random -Minimum 1 -Maximum 99), 2) }
}
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST 100 items -> 200"
Assert ($r.body.size -gt 500) "POST 100 items -> large output"

# Very large total values
$ed = $baseData.Clone(); $ed.items = @(@{ name = 'Expensive'; qty = 1; price = 999999.99 })
$ed.subtotal = '999999.99'; $ed.tax = '84999.99'; $ed.total = '1084999.98'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST large prices -> 200"

# Missing 'items' key entirely
$ed = $baseData.Clone(); $ed.PSObject.Properties.Remove('items')
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST no items key -> 200"

# Discount edge cases
$ed = $baseData.Clone(); $ed.discount = '5.00'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST with discount -> 200"

$ed = $baseData.Clone(); $ed.discount = '1000000.00'
$r = Api POST "/api/print" @{ connectionType = 'file'; receiptData = $ed }
Assert ($r.status -eq 200) "POST huge discount -> 200"

# ==================== POST /api/test-tcp ====================
Write-Host "`n--- POST /api/test-tcp ---" -ForegroundColor Yellow

$r = Api POST "/api/test-tcp" @{}
Assert ($r.status -eq 400) "POST test-tcp no body -> 400"

$r = Api POST "/api/test-tcp" @{ host = '' }
Assert ($r.status -eq 400) "POST test-tcp empty host -> 400"

$r = Api POST "/api/test-tcp" @{ host = '192.0.2.1' }
Assert (($r.status -eq 400) -or ($r.status -eq 200)) "POST test-tcp unreachable -> status 400 or 200"
if ($r.status -eq 400) {
    Assert ($r.body.success -eq $false) "POST test-tcp unreachable -> success=false"
    Assert ($null -ne $r.body.message) "POST test-tcp unreachable -> has message"
}

$r = Api POST "/api/test-tcp" @{ host = '192.0.2.1'; port = 12345 }
Assert (($r.status -eq 400) -or ($r.status -eq 200)) "POST test-tcp custom port unreachable -> 400 or 200"

# ==================== POST /api/test-serial ====================
Write-Host "`n--- POST /api/test-serial ---" -ForegroundColor Yellow

$r = Api POST "/api/test-serial" @{}
Assert ($r.status -eq 400) "POST test-serial no body -> 400"

$r = Api POST "/api/test-serial" @{ port = '' }
Assert ($r.status -eq 400) "POST test-serial empty port -> 400"

$r = Api POST "/api/test-serial" @{ port = 'COM99' }
Assert ($r.status -eq 400) "POST test-serial bad port -> 400"
Assert ($r.body.success -eq $false) "POST test-serial bad port -> success=false"

$r = Api POST "/api/test-serial" @{ port = 'COM99'; baudRate = 115200 }
Assert ($r.status -eq 400) "POST test-serial bad port + custom baud -> 400"

# ==================== MODULE TESTS ====================
Write-Host "`n=== Module Unit Tests ===" -ForegroundColor Cyan
Set-Location "D:\demo\receipt-printing"

Write-Host "`n--- lib/escpos.js ---" -ForegroundColor Yellow
$escpos = . { node -e "
const { buildReceipt, EscPosBuilder } = require('./lib/escpos');
const baseData = {
  storeName: 'Test', storeAddress: 'Addr', storePhone: '555-0000',
  orderNo: 'TST-001', cashier: 'TC', paymentMethod: 'Cash',
  date: 'Jan 1, 2026', time: '12:00 PM',
  items: [{ name: 'Item A', qty: 2, price: 5.00 }, { name: 'Item B', qty: 1, price: 10.00 }],
  subtotal: '20.00', taxRate: '8.5', tax: '1.70', discount: '0', total: '21.70'
};

const buf = buildReceipt(baseData);
const results = [];

results.push('buf_is_buffer:' + Buffer.isBuffer(buf));
results.push('buf_len_gt_0:' + (buf.length > 0));
results.push('buf_starts_init:' + (buf[0] === 0x1B && buf[1] === 0x40));

// Empty data
const empty = buildReceipt({ storeName:'',storeAddress:'',storePhone:'',orderNo:'',cashier:'',paymentMethod:'',date:'',time:'',items:[],subtotal:'0',taxRate:'0',tax:'0',discount:0,total:'0' });
results.push('empty_len_gt_0:' + (empty.length > 0));

// Builder
const b = new EscPosBuilder();
b.init().textLine('Hello').cut();
results.push('builder_basic:' + (b.build().length > 0));

// Barcode
const b2 = new EscPosBuilder();
b2.init().barcode('1234567890', 'CODE128', 100, 3).cut();
results.push('barcode:' + (b2.build().length > 0));

// QR code
const b3 = new EscPosBuilder();
b3.init().qrCode('https://example.com', 'M', 4).cut();
results.push('qrcode:' + (b3.build().length > 0));

// Cash drawer
const b4 = new EscPosBuilder();
b4.init().kickDrawer(0).cut();
results.push('drawer:' + (b4.build().length > 0));

// Font switch
const b5 = new EscPosBuilder();
b5.init().font('B').textLine('compact').cut();
results.push('font:' + (b5.build().length > 0));

// Underline clamped
const b6 = new EscPosBuilder();
b6.init().underline(99).textLine('c').cut();
results.push('underline_clamp:' + (b6.build().length > 0));

// Invert
const b7 = new EscPosBuilder();
b7.init().invert(true).textLine('inv').invert(false).cut();
results.push('invert:' + (b7.build().length > 0));

// Line spacing
const b8 = new EscPosBuilder();
b8.init().lineSpacing(50).defaultLineSpacing().cut();
results.push('spacing:' + (b8.build().length > 0));

// toString
const b9 = new EscPosBuilder();
b9.init().textLine('test');
results.push('tostring:' + (typeof b9.toString() === 'string' && b9.toString().length > 0));

// Pair and row
const b10 = new EscPosBuilder();
b10.init().pair('Label', 'Value').row('Name', 3, '\$15.00').cut();
results.push('pair_row:' + (b10.build().length > 0));

// Raw
const b11 = new EscPosBuilder();
b11.init().raw('\x1B\x70\x00').cut();
results.push('raw:' + (b11.build().length > 0));

// Double width/height individually
const b12 = new EscPosBuilder();
b12.init().doubleWidth(true).textLine('wide').doubleWidth(false).doubleHeight(true).textLine('tall').cut();
results.push('dh_dw:' + (b12.build().length > 0));

// Feed + feedDots
const b13 = new EscPosBuilder();
b13.init().feed(3).feedDots(20).cut();
results.push('feed:' + (b13.build().length > 0));

// Many items in buildReceipt
const many = {...baseData, items: Array.from({length:50},(_,i)=>({name:'Item'+i,qty:1,price:1}))};
results.push('many_items:' + (buildReceipt(many).length > 500));

console.log(results.join('\n'));
" }

$escpos -split '\n' | ForEach-Object {
    $key, $val = $_ -split ':', 2
    Assert ($val -eq 'true') "ESC/POS: $key"
}

# ---- Connections Module ----
Write-Host "`n--- lib/connections.js ---" -ForegroundColor Yellow
$conn = . { node -e "
const { listCOMPorts, listWindowsPrinters, printTCPIP, printSerial } = require('./lib/connections');
(async () => {
  const results = [];

  // listCOMPorts
  try {
    const ports = await listCOMPorts();
    results.push('com_list_array:' + Array.isArray(ports));
    if (ports.length > 0) {
      results.push('com_has_path:' + (typeof ports[0].path === 'string'));
      results.push('com_has_mfr:' + (typeof ports[0].manufacturer === 'string'));
    }
  } catch(e) { results.push('com_list_array:false'); }

  // listWindowsPrinters
  try {
    const printers = await listWindowsPrinters();
    results.push('win_list_array:' + Array.isArray(printers));
    if (printers.length > 0) {
      const p = printers[0];
      results.push('win_has_name:' + (typeof p.name === 'string'));
      results.push('win_has_status:' + (typeof p.status === 'string'));
      results.push('win_has_driver:' + (typeof p.driver === 'string'));
      results.push('win_has_port:' + (typeof p.port === 'string'));
    }
  } catch(e) { results.push('win_list_array:false'); }

  // printTCPIP unreachable
  try {
    await printTCPIP('192.0.2.1', 9100, Buffer.from('test'));
    results.push('tcp_throws:false');
  } catch(e) { results.push('tcp_throws:' + e.message.includes('TCP')); }

  // printSerial bad port
  try {
    await printSerial('COM99', Buffer.from('test'), { baudRate: 9600 });
    results.push('serial_throws:false');
  } catch(e) { results.push('serial_throws:' + e.message.includes('Serial')); }

  console.log(results.join('\n'));
})();
" }

$conn -split '\n' | ForEach-Object {
    $key, $val = $_ -split ':', 2
    Assert ($val -eq 'true') "Connections: $key"
}

# ==================== SUMMARY ====================
Write-Host "`n============================" -ForegroundColor Cyan
Write-Host "  PASSED: $Passed" -ForegroundColor Green
Write-Host "  FAILED: $Failed" -ForegroundColor Red
Write-Host "  TOTAL:  $($Passed + $Failed)" -ForegroundColor White
Write-Host "============================" -ForegroundColor Cyan

if ($Failures.Count -gt 0) {
    Write-Host "`nFAILED TESTS:" -ForegroundColor Red
    $i = 1
    foreach ($f in $Failures) {
        Write-Host "  $i. $f" -ForegroundColor Red
        $i++
    }
    exit 1
} else {
    Write-Host "`nALL TESTS PASSED!" -ForegroundColor Green
    exit 0
}
