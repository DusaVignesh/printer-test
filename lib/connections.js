// Multi-connection printer handler
// TCP/IP (ESC/POS network), Serial/COM, Windows Driver, File output

const net = require('net');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');

// ——— TCP/IP Network Printer (ESC/POS over port 9100) ———
function printTCPIP(host, port, buffer) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    client.setTimeout(10000);

    client.connect(port || 9100, host, () => {
      client.write(buffer, (err) => {
        if (err) {
          client.destroy();
          return reject(new Error('TCP write failed: ' + err.message));
        }
        // Small delay for printer to process
        setTimeout(() => {
          client.destroy();
          resolve({ sent: buffer.length, host, port });
        }, 500);
      });
    });

    client.on('error', (err) => {
      client.destroy();
      reject(new Error('TCP connection failed: ' + err.message));
    });

    client.on('timeout', () => {
      client.destroy();
      reject(new Error('TCP connection timed out'));
    });
  });
}

// ——— Serial / COM Port Printer ———
function printSerial(port, buffer, options = {}) {
  return new Promise((resolve, reject) => {
    let SerialPort;
    try {
      SerialPort = require('serialport').SerialPort;
    } catch (e) {
      return reject(new Error('serialport module not available. Run: npm install serialport'));
    }

    const config = {
      path: port,
      baudRate: options.baudRate || 9600,
      dataBits: options.dataBits || 8,
      parity: options.parity || 'none',
      stopBits: options.stopBits || 1,
      flowControl: options.flowControl || false,
    };

    let serialPort;
    try {
      serialPort = new SerialPort(config, (err) => {
        if (err) {
          return reject(new Error('Serial port open failed: ' + err.message));
        }

        serialPort.write(buffer, (writeErr) => {
          if (writeErr) {
            try { serialPort.close(); } catch (_) {}
            return reject(new Error('Serial write failed: ' + writeErr.message));
          }

          // Drain before closing
          serialPort.drain((drainErr) => {
            serialPort.close(() => {
              if (drainErr) {
                return reject(new Error('Serial drain failed: ' + drainErr.message));
              }
              resolve({ sent: buffer.length, port, baudRate: config.baudRate });
            });
          });
        });
      });
    } catch (err) {
      reject(new Error('Serial setup failed: ' + err.message));
    }
  });
}

// ——— Windows Driver (IE COM) ———
function printWindowsDriver(html, printerName) {
  return new Promise((resolve, reject) => {
    const htmlPath = path.join(os.tmpdir(), `receipt-${Date.now()}.html`);
    const wrappedHtml = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
      body { font-family: 'Courier New', monospace; font-size: 13px; margin: 0; padding: 4mm 3mm; width: 72mm; }
      @media print { body { margin: 0; padding: 2mm; } @page { margin: 0; size: 72mm auto; } }
      .store-name { text-align: center; font-weight: 700; font-size: 1.2em; }
      .store-address, .store-phone { text-align: center; font-size: 0.85em; color: #333; }
      .divider { border: none; border-top: 1px dashed #666; margin: 4px 0; }
      .meta-row { display: flex; justify-content: space-between; font-size: 0.85em; }
      .meta-label { color: #555; } .meta-value { font-weight: 600; }
      table { width: 100%; border-collapse: collapse; margin: 4px 0; font-size: 0.85em; }
      th { text-align: left; font-size: 0.8em; color: #555; border-bottom: 1px solid #999; padding: 1px 0; }
      th.qty, th.price { text-align: center; } th.total-col { text-align: right; }
      td { padding: 2px 0; } td.qty { text-align: center; } td.price { text-align: center; }
      td.line-total { text-align: right; font-weight: 600; }
      .total-row { display: flex; justify-content: space-between; font-size: 0.85em; padding: 1px 0; }
      .total-row.grand { font-size: 1.1em; font-weight: 700; border-top: 2px solid #000; margin-top: 4px; padding-top: 4px; }
      .footer { text-align: center; margin-top: 8px; font-size: 0.8em; color: #555; }
      .barcode-placeholder { text-align: center; margin: 6px 0; }
      .barcode-placeholder svg { max-width: 180px; }
    </style></head><body>${html}</body></html>`;

    fs.writeFileSync(htmlPath, wrappedHtml, 'utf8');

    const safeName = printerName.replace(/"/g, '""');
    const script = `
$target = '${safeName.replace(/'/g, "''")}'
$prev = (Get-WmiObject -Query "SELECT * FROM Win32_Printer WHERE Default = TRUE").Name
$p = Get-WmiObject -Query "SELECT * FROM Win32_Printer WHERE Name = '$target'"
if (-not $p) { Write-Output "NOTFOUND"; exit 1 }
$p.SetDefaultPrinter() | Out-Null
$ie = New-Object -ComObject InternetExplorer.Application
$ie.Visible = $false
$ie.Navigate("file:///${htmlPath.replace(/\\/g, '/')}")
$timeout = 0
while ($ie.Busy -or $ie.ReadyState -ne 4) { Start-Sleep -Milliseconds 100; $timeout++; if ($timeout -gt 100) { break } }
Start-Sleep -Milliseconds 500
$ie.ExecWB(6, 1) | Out-Null
Start-Sleep -Seconds 2
$ie.Quit() | Out-Null
$prevP = Get-WmiObject -Query "SELECT * FROM Win32_Printer WHERE Name = '$prev'"
if ($prevP) { $prevP.SetDefaultPrinter() | Out-Null }
Write-Output "OK|$prev"
`;

    const scriptPath = path.join(os.tmpdir(), `print-${Date.now()}.ps1`);
    fs.writeFileSync(scriptPath, script, 'utf8');

    exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}"`, { maxBuffer: 1024 * 1024, timeout: 30000 }, (err, stdout, stderr) => {
      try { fs.unlinkSync(scriptPath); } catch (_) {}
      try { fs.unlinkSync(htmlPath); } catch (_) {}

      if (err) {
        return reject(new Error('Windows print failed: ' + (stderr || err.message)));
      }
      const result = stdout.trim();
      if (result.startsWith('OK')) {
        resolve({ printerName, previousDefault: result.split('|')[1] || '' });
      } else if (result.startsWith('NOTFOUND')) {
        reject(new Error('Printer not found: ' + printerName));
      } else {
        reject(new Error('Unexpected result: ' + result));
      }
    });
  });
}

// ——— List Serial/COM Ports ———
async function listCOMPorts() {
  try {
    const SerialPort = require('serialport').SerialPort;
    const ports = await require('serialport').list();
    return ports.map(p => ({
      path: p.path || p.comName,
      manufacturer: p.manufacturer || 'Unknown',
      serialNumber: p.serialNumber,
      pnpId: p.pnpId,
      vendorId: p.vendorId,
      productId: p.productId,
    }));
  } catch (e) {
    return [];
  }
}

// ——— List Windows Printers (via PowerShell) ———
function listWindowsPrinters() {
  return new Promise((resolve, reject) => {
    exec(`powershell -NoProfile -Command "Get-Printer | Select-Object Name, PrinterStatus, Type, DriverName, PortName | ConvertTo-Json"`,
      { maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err) return reject(err);
        try {
          let printers = JSON.parse(stdout.trim());
          if (!Array.isArray(printers)) printers = [printers];
          resolve(printers.map(p => ({
            name: p.Name || 'Unknown',
            status: p.PrinterStatus === 0 ? 'Ready' : 'Status-' + p.PrinterStatus,
            type: ['Local', 'Network', 'Redirected'][p.Type] || 'Unknown',
            driver: p.DriverName || 'N/A',
            port: p.PortName || 'N/A',
          })));
        } catch (e) {
          resolve([]);
        }
      });
  });
}

module.exports = {
  printTCPIP,
  printSerial,
  printWindowsDriver,
  listCOMPorts,
  listWindowsPrinters,
};
