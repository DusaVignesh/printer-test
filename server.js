const express = require('express');
const path = require('path');
const { buildReceipt } = require('./lib/escpos');
const { printTCPIP, printSerial, printWindowsDriver, listCOMPorts, listWindowsPrinters } = require('./lib/connections');
const { exec } = require('child_process');

const app = express();
const PORT = 3099;

app.use(express.static(path.join(__dirname)));
app.use(express.json());

// ——— List all available printers (Windows + COM ports) ———
app.get('/api/printers', async (req, res) => {
  try {
    const [windowsPrinters, comPorts] = await Promise.all([
      listWindowsPrinters(),
      listCOMPorts(),
    ]);

    // Get default printer
    let defaultName = '';
    try {
      const defResp = await new Promise((resolve, reject) => {
        exec(`powershell -NoProfile -Command "(Get-WmiObject -Query 'SELECT * FROM Win32_Printer WHERE Default = TRUE').Name"`,
          { maxBuffer: 1024 * 1024 }, (err, stdout) => {
            if (err) return resolve('');
            resolve(stdout.trim());
          });
      });
      defaultName = defResp;
    } catch (_) {}

    const result = {
      windows: windowsPrinters.map(p => ({
        ...p,
        isDefault: p.name === defaultName,
        connectionType: 'windows',
      })),
      com: comPorts.map(p => ({
        ...p,
        name: p.path + ' (' + p.manufacturer + ')',
        connectionType: 'serial',
      })),
      defaultPrinter: defaultName,
    };

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to list printers', details: err.message });
  }
});

// ——— List COM ports ———
app.get('/api/com-ports', async (req, res) => {
  try {
    const ports = await listCOMPorts();
    res.json(ports);
  } catch (err) {
    res.status(500).json({ error: 'Failed to list COM ports', details: err.message });
  }
});

// ——— Print Receipt ———
app.post('/api/print', async (req, res) => {
  const { connectionType, config, receiptData } = req.body;

  if (!connectionType || !receiptData) {
    return res.status(400).json({ error: 'connectionType and receiptData are required' });
  }

  try {
    const escposBuffer = buildReceipt(receiptData);

    switch (connectionType) {
      case 'tcp': {
        if (!config || !config.host) {
          return res.status(400).json({ error: 'TCP requires host (IP address)' });
        }
        const result = await printTCPIP(config.host, config.port || 9100, escposBuffer);
        return res.json({ success: true, connectionType, ...result });
      }

      case 'serial': {
        if (!config || !config.port) {
          return res.status(400).json({ error: 'Serial requires COM port' });
        }
        const result = await printSerial(config.port, escposBuffer, {
          baudRate: config.baudRate || 9600,
          dataBits: config.dataBits || 8,
          parity: config.parity || 'none',
          stopBits: config.stopBits || 1,
          flowControl: config.flowControl || false,
        });
        return res.json({ success: true, connectionType, ...result });
      }

      case 'windows': {
        if (!config || !config.printerName) {
          return res.status(400).json({ error: 'Windows requires printerName' });
        }
        // For windows: build HTML version and send through driver
        const html = buildReceiptHTML(receiptData);
        const result = await printWindowsDriver(html, config.printerName);
        return res.json({ success: true, connectionType, ...result });
      }

      case 'file': {
        // Output ESC/POS bytes to file for debugging
        const fs = require('fs');
        const os = require('os');
        const filePath = path.join(os.tmpdir(), `receipt-escpos-${Date.now()}.bin`);
        fs.writeFileSync(filePath, escposBuffer);
        return res.json({
          success: true,
          connectionType,
          filePath,
          size: escposBuffer.length,
          note: 'ESC/POS binary saved. Can be sent to printer directly.',
        });
      }

      default:
        return res.status(400).json({ error: 'Unknown connection type: ' + connectionType });
    }
  } catch (err) {
    console.error('Print error:', err);
    res.status(500).json({ error: 'Print failed', details: err.message });
  }
});

// ——— Test connection to TCP printer ———
app.post('/api/test-tcp', async (req, res) => {
  const { host, port } = req.body;
  if (!host) return res.status(400).json({ error: 'host is required' });

  try {
    const net = require('net');
    await new Promise((resolve, reject) => {
      const sock = new net.Socket();
      sock.setTimeout(5000);
      sock.connect(port || 9100, host, () => { sock.destroy(); resolve(); });
      sock.on('error', reject);
      sock.on('timeout', () => { sock.destroy(); reject(new Error('Connection timed out')); });
    });
    res.json({ success: true, message: `Printer reachable at ${host}:${port || 9100}` });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ——— Test connection to Serial printer ———
app.post('/api/test-serial', async (req, res) => {
  const { port, baudRate } = req.body;
  if (!port) return res.status(400).json({ error: 'port is required' });

  try {
    const SerialPort = require('serialport').SerialPort;
    await new Promise((resolve, reject) => {
      const sp = new SerialPort({ path: port, baudRate: baudRate || 9600 }, (err) => {
        if (err) return reject(err);
        sp.close(() => resolve());
      });
    });
    res.json({ success: true, message: `Serial port ${port} opened successfully` });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ——— Helper: Build HTML receipt for Windows driver fallback ———
function buildReceiptHTML(data) {
  const itemsHTML = (data.items || []).map(item => {
    const total = (item.qty * item.price).toFixed(2);
    return `<tr><td>${esc(item.name)}</td><td class="qty">${item.qty}</td><td class="price">$${item.price.toFixed(2)}</td><td class="line-total">$${total}</td></tr>`;
  }).join('');

  return `
    <div class="store-name">${esc(data.storeName)}</div>
    <div class="store-address">${esc(data.storeAddress)}</div>
    <div class="store-phone">${esc(data.storePhone)}</div>
    <hr class="divider">
    <div class="meta-row"><span class="meta-label">Date:</span><span class="meta-value">${esc(data.date)} ${esc(data.time)}</span></div>
    <div class="meta-row"><span class="meta-label">Order #:</span><span class="meta-value">${esc(data.orderNo)}</span></div>
    <div class="meta-row"><span class="meta-label">Cashier:</span><span class="meta-value">${esc(data.cashier)}</span></div>
    <div class="meta-row"><span class="meta-label">Payment:</span><span class="meta-value">${esc(data.paymentMethod)}</span></div>
    <hr class="divider">
    <table><thead><tr><th>Item</th><th class="qty">Qty</th><th class="price">Price</th><th class="total-col">Total</th></tr></thead><tbody>${itemsHTML}</tbody></table>
    <hr class="divider">
    <div class="totals">
      <div class="total-row"><span>Subtotal</span><span>$${data.subtotal}</span></div>
      <div class="total-row"><span>Tax (${esc(data.taxRate)}%)</span><span>$${data.tax}</span></div>
      ${data.discount > 0 ? `<div class="total-row"><span>Discount</span><span>-$${data.discount}</span></div>` : ''}
      <div class="total-row grand"><span>TOTAL</span><span>$${data.total}</span></div>
    </div>
    <hr class="divider">
    <div class="barcode-placeholder">
      <svg width="180" height="35" viewBox="0 0 180 35">${generateBarcodeSVG(35, data.orderNo)}</svg>
    </div>
    <div class="footer">
      <p>Thank you for your purchase!</p>
      <p>Returns accepted within 30 days with receipt.</p>
    </div>
  `;
}

function esc(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function generateBarcodeSVG(bars, seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) { hash = ((hash << 5) - hash) + seed.charCodeAt(i) | 0; }
  let html = ''; let x = 2;
  for (let i = 0; i < bars; i++) {
    const w = Math.abs((hash * (i + 1)) % 4) + 1;
    hash = ((hash << 5) - hash) + i | 0;
    if (i % 2 === 0) html += `<rect x="${x}" y="0" width="${w}" height="30" fill="#000"/>`;
    x += w + 0.8;
  }
  return html;
}

app.listen(PORT, () => {
  console.log(`Receipt printing demo running at http://localhost:${PORT}`);
  console.log('Supported connection types: TCP/IP (ESC/POS), Serial/COM, Windows Driver, File');
  console.log('Press Ctrl+C to stop');
});
