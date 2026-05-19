// Comprehensive API & Module Test Suite
const http = require('http');
const path = require('path');
const fs = require('fs');

const BASE = 'http://localhost:3099';
let passed = 0;
let failed = 0;
const failures = [];

function assert(condition, label) {
  if (condition) { passed++; return true; }
  failed++;
  failures.push(label);
  console.error(`  FAIL: ${label}`);
  return false;
}

function api(method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const opts = {
      hostname: url.hostname, port: url.port, path: url.pathname,
      method, headers: { 'Content-Type': 'application/json' },
      timeout: 8000,
    };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data), raw: data });
        } catch (_) {
          resolve({ status: res.statusCode, headers: res.headers, body: data, raw: data });
        }
      });
    });
    req.on('error', (e) => reject(e));
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function run() {
  console.log('=== API Endpoint Tests ===\n');

  // ---- GET / (static file) ----
  console.log('--- GET / (static HTML) ---');
  let r = await api('GET', '/');
  assert(r.status === 200, 'GET / -> 200');
  assert(r.headers['content-type'].includes('text/html'), 'GET / -> Content-Type is HTML');
  assert(r.body.includes('<!DOCTYPE html>'), 'GET / -> returns HTML doctype');
  assert(r.body.includes('Receipt Printing Demo'), 'GET / -> contains page title');

  // ---- GET /api/printers ----
  console.log('--- GET /api/printers ---');
  r = await api('GET', '/api/printers');
  assert(r.status === 200, 'GET /api/printers -> 200');
  assert(r.body && typeof r.body === 'object', 'GET /api/printers -> JSON response');
  assert(Array.isArray(r.body.windows), 'GET /api/printers -> windows is array');
  assert(Array.isArray(r.body.com), 'GET /api/printers -> com is array');
  assert(typeof r.body.defaultPrinter === 'string', 'GET /api/printers -> defaultPrinter is string');

  // Check structure of entries if any exist
  if (r.body.windows.length > 0) {
    const w = r.body.windows[0];
    assert(typeof w.name === 'string', 'GET /api/printers -> windows entry has name');
    assert(typeof w.connectionType === 'string' && w.connectionType === 'windows', 'GET /api/printers -> windows entry has connectionType=windows');
    assert(typeof w.isDefault === 'boolean', 'GET /api/printers -> windows entry has isDefault boolean');
  }
  if (r.body.com.length > 0) {
    const c = r.body.com[0];
    assert(typeof c.path === 'string', 'GET /api/printers -> com entry has path');
    assert(c.connectionType === 'serial', 'GET /api/printers -> com entry has connectionType=serial');
  }

  // ---- GET /api/com-ports ----
  console.log('--- GET /api/com-ports ---');
  r = await api('GET', '/api/com-ports');
  assert(r.status === 200, 'GET /api/com-ports -> 200');
  assert(Array.isArray(r.body), 'GET /api/com-ports -> returns array');

  // ==================== POST /api/print ====================
  console.log('\n--- POST /api/print ---');

  const baseData = {
    storeName: 'Test Store',
    storeAddress: '123 Test St',
    storePhone: '555-0000',
    orderNo: 'TST-001',
    cashier: 'TestCashier',
    paymentMethod: 'Cash',
    date: 'Jan 1, 2026',
    time: '12:00 PM',
    items: [
      { name: 'Item A', qty: 2, price: 5.00 },
      { name: 'Item B', qty: 1, price: 10.00 },
    ],
    subtotal: '20.00',
    taxRate: '8.5',
    tax: '1.70',
    discount: '0',
    total: '21.70',
  };

  // --- Missing fields ---
  r = await api('POST', '/api/print', {});
  assert(r.status === 400, 'POST /api/print empty body -> 400');
  assert(r.body.error && r.body.error.includes('connectionType'), 'POST /api/print empty body -> error mentions connectionType');

  r = await api('POST', '/api/print', { connectionType: 'tcp' });
  assert(r.status === 400, 'POST /api/print missing receiptData -> 400');

  r = await api('POST', '/api/print', { receiptData: baseData });
  assert(r.status === 400, 'POST /api/print missing connectionType -> 400');

  // --- Unknown connection type ---
  r = await api('POST', '/api/print', { connectionType: 'bluetooth', receiptData: baseData });
  assert(r.status === 400, 'POST /api/print unknown type "bluetooth" -> 400');
  assert(r.body.error.includes('Unknown connection type'), 'POST /api/print unknown type -> descriptive error');

  // --- TCP printing: missing host ---
  r = await api('POST', '/api/print', { connectionType: 'tcp', config: {}, receiptData: baseData });
  assert(r.status === 400, 'POST /api/print TCP without host -> 400');

  // --- TCP printing: unreachable host (should fail gracefully) ---
  r = await api('POST', '/api/print', {
    connectionType: 'tcp',
    config: { host: '192.0.2.1', port: 9100 },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print TCP unreachable -> 500');
  assert(r.body.error === 'Print failed', 'POST /api/print TCP unreachable -> error message');
  assert(r.body.details, 'POST /api/print TCP unreachable -> has details');

  // --- TCP printing: invalid host (DNS unresolvable) ---
  r = await api('POST', '/api/print', {
    connectionType: 'tcp',
    config: { host: 'invalid.invalid.invalid', port: 9100 },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print TCP invalid DNS -> 500');

  // --- TCP printing: default port (no port specified) ---
  r = await api('POST', '/api/print', {
    connectionType: 'tcp',
    config: { host: '192.0.2.1' },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print TCP without port defaults to 9100 -> 500');

  // --- Serial: missing port ---
  r = await api('POST', '/api/print', {
    connectionType: 'serial',
    config: {},
    receiptData: baseData,
  });
  assert(r.status === 400, 'POST /api/print serial missing port -> 400');

  // --- Serial: non-existent COM port ---
  r = await api('POST', '/api/print', {
    connectionType: 'serial',
    config: { port: 'COM99', baudRate: 9600 },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print serial bad port -> 500');

  // --- Serial: custom baud rate, data bits, parity, stop bits, flow control ---
  r = await api('POST', '/api/print', {
    connectionType: 'serial',
    config: { port: 'COM99', baudRate: 115200, dataBits: 7, parity: 'even', stopBits: 2, flowControl: true },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print serial with all options -> 500 (expected, port invalid)');

  // --- Serial: edge baud rate ---
  r = await api('POST', '/api/print', {
    connectionType: 'serial',
    config: { port: 'COM99', baudRate: 0 },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print serial baudRate 0 -> 500');

  // --- Windows: missing printerName ---
  r = await api('POST', '/api/print', {
    connectionType: 'windows',
    config: {},
    receiptData: baseData,
  });
  assert(r.status === 400, 'POST /api/print windows missing printerName -> 400');

  // --- Windows: non-existent printer ---
  r = await api('POST', '/api/print', {
    connectionType: 'windows',
    config: { printerName: 'Nonexistent Printer XYZ' },
    receiptData: baseData,
  });
  assert(r.status === 500, 'POST /api/print windows bad printer -> 500');

  // --- File output: no config needed ---
  console.log('\n--- File Output Tests ---');
  r = await api('POST', '/api/print', {
    connectionType: 'file',
    config: {},
    receiptData: baseData,
  });
  assert(r.status === 200, 'POST /api/print file output -> 200');
  assert(r.body.success === true, 'POST /api/print file -> success=true');
  assert(r.body.connectionType === 'file', 'POST /api/print file -> connectionType=file');
  assert(typeof r.body.filePath === 'string', 'POST /api/print file -> has filePath');
  assert(typeof r.body.size === 'number' && r.body.size > 0, 'POST /api/print file -> size > 0');
  assert(r.body.filePath.endsWith('.bin'), 'POST /api/print file -> filePath ends with .bin');
  // Verify file exists
  assert(fs.existsSync(r.body.filePath), 'POST /api/print file -> file actually exists on disk');
  const stat = fs.statSync(r.body.filePath);
  assert(stat.size === r.body.size, 'POST /api/print file -> reported size matches file size');

  // --- Edge cases: receipt data ---
  console.log('\n--- Receipt Data Edge Cases ---');

  // Empty items array
  const emptyItems = { ...baseData, items: [], subtotal: '0.00', tax: '0.00', total: '0.00' };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: emptyItems });
  assert(r.status === 200, 'POST /api/print empty items -> 200');
  assert(r.body.size > 0, 'POST /api/print empty items -> has output');

  // Single item with zero price
  const zeroPrice = { ...baseData, items: [{ name: 'Free Item', qty: 1, price: 0 }], subtotal: '0.00', tax: '0.00', total: '0.00' };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: zeroPrice });
  assert(r.status === 200, 'POST /api/print zero price -> 200');

  // Single item with zero qty (should this error? currently server doesn't validate)
  const zeroQty = { ...baseData, items: [{ name: 'Zero Qty', qty: 0, price: 5.00 }], subtotal: '0.00', tax: '0.00', total: '0.00' };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: zeroQty });
  assert(r.status === 200, 'POST /api/print zero qty -> 200');

  // Huge quantity
  const hugeQty = { ...baseData, items: [{ name: 'Bulk', qty: 99999, price: 0.01 }], subtotal: '999.99', tax: '85.00', total: '1084.99' };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: hugeQty });
  assert(r.status === 200, 'POST /api/print huge qty -> 200');

  // Long name (edge: receipt printer typically has 42 chars per line)
  const longName = { ...baseData, items: [{ name: 'Super Duper Extra Long Item Name That Goes On And On', qty: 1, price: 9.99 }] };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: longName });
  assert(r.status === 200, 'POST /api/print long item name -> 200');

  // Empty strings
  const emptyStrings = { ...baseData, storeName: '', storeAddress: '', storePhone: '', cashier: '' };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: emptyStrings });
  assert(r.status === 200, 'POST /api/print empty strings -> 200');

  // XSS attempt in fields
  const xss = { ...baseData, storeName: '<script>alert("xss")</script>', orderNo: '<img src=x onerror=alert(1)>' };
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: xss });
  assert(r.status === 200, 'POST /api/print XSS in fields -> 200');
  // For file output, ESC/POS bytes are raw - the XSS would be in the buffer but not executable in a printer
  // For Windows driver, the esc() function in server.js HTML-encodes

  // Null-like values
  r = await api('POST', '/api/print', {
    connectionType: 'file',
    receiptData: { ...baseData, items: null },
  });
  assert(r.status === 200, 'POST /api/print null items -> 200');

  r = await api('POST', '/api/print', {
    connectionType: 'file',
    receiptData: { ...baseData, items: undefined },
  });
  assert(r.status === 200, 'POST /api/print undefined items -> 200');

  // Very nested receipt data
  const manyItems = { ...baseData };
  manyItems.items = [];
  for (let i = 0; i < 100; i++) {
    manyItems.items.push({ name: `Item ${i}`, qty: 1, price: (Math.random() * 10).toFixed(2) });
  }
  r = await api('POST', '/api/print', { connectionType: 'file', receiptData: manyItems });
  assert(r.status === 200, 'POST /api/print 100 items -> 200');
  assert(r.body.size > 500, 'POST /api/print 100 items -> large output');

  // ==================== POST /api/test-tcp ====================
  console.log('\n--- POST /api/test-tcp ---');

  r = await api('POST', '/api/test-tcp', {});
  assert(r.status === 400, 'POST /api/test-tcp no host -> 400');

  r = await api('POST', '/api/test-tcp', { host: '' });
  assert(r.status === 400, 'POST /api/test-tcp empty host -> 400');

  r = await api('POST', '/api/test-tcp', { host: '192.0.2.1' });
  if (r.status === 200) {
    assert(r.body.success === true, 'POST /api/test-tcp unreachable host -> 200 or 400');
  } else {
    assert(r.status === 400, 'POST /api/test-tcp unreachable host -> 400');
    assert(r.body.success === false, 'POST /api/test-tcp unreachable -> success=false');
    assert(r.body.message, 'POST /api/test-tcp unreachable -> has message');
  }

  r = await api('POST', '/api/test-tcp', { host: '192.0.2.1', port: 12345 });
  assert(r.status === 400, 'POST /api/test-tcp unreachable custom port -> 400');

  r = await api('POST', '/api/test-tcp', { host: '192.0.2.1', port: 9100 });
  if (r.status === 200) {
    assert(r.body.success === true && r.body.message.includes('reachable'), 'POST /api/test-tcp unreachable -> message');
  }

  // ==================== POST /api/test-serial ====================
  console.log('\n--- POST /api/test-serial ---');

  r = await api('POST', '/api/test-serial', {});
  assert(r.status === 400, 'POST /api/test-serial no port -> 400');

  r = await api('POST', '/api/test-serial', { port: '' });
  assert(r.status === 400, 'POST /api/test-serial empty port -> 400');

  r = await api('POST', '/api/test-serial', { port: 'COM99' });
  assert(r.status === 400, 'POST /api/test-serial bad port -> 400');
  assert(r.body.success === false, 'POST /api/test-serial bad port -> success=false');

  r = await api('POST', '/api/test-serial', { port: 'COM99', baudRate: 115200 });
  assert(r.status === 400, 'POST /api/test-serial bad port + custom baud -> 400');

  // ==================== Module Tests ====================
  console.log('\n=== Module Unit Tests ===');

  // --- ESC/POS module ---
  console.log('--- lib/escpos.js ---');
  const { buildReceipt, EscPosBuilder } = require('./lib/escpos');

  // Basic receipt
  const buf = buildReceipt(baseData);
  assert(Buffer.isBuffer(buf), 'buildReceipt returns Buffer');
  assert(buf.length > 0, 'buildReceipt produces non-empty output');
  assert(buf[0] === 0x1B && buf[1] === 0x40, 'buildReceipt starts with ESC @ (init)');

  // Empty data
  const empty = buildReceipt({ storeName: '', storeAddress: '', storePhone: '', orderNo: '', cashier: '', paymentMethod: '', date: '', time: '', items: [], subtotal: '0', taxRate: '0', tax: '0', discount: 0, total: '0' });
  assert(Buffer.isBuffer(empty) && empty.length > 0, 'buildReceipt empty data -> still produces output');

  // EscPosBuilder class
  const b = new EscPosBuilder();
  b.init().textLine('Hello').cut();
  const result = b.build();
  assert(result.length > 0, 'EscPosBuilder basic flow works');

  // Builder chaining
  const b2 = new EscPosBuilder();
  b2.init().center().bold(true).size(3).textLine('HEADER')
    .size(0).bold(false).left().textLine('normal')
    .divider().cut('partial');
  const r2 = b2.build();
  assert(r2.length > 0, 'EscPosBuilder chaining works');

  // Barcode generation
  const b3 = new EscPosBuilder();
  b3.init().barcode('1234567890', 'CODE128', 100, 3).cut();
  const r3 = b3.build();
  assert(r3.length > 0, 'EscPosBuilder barcode works');

  // QR code generation
  const b4 = new EscPosBuilder();
  b4.init().qrCode('https://example.com', 'M', 4).cut();
  const r4 = b4.build();
  assert(r4.length > 0, 'EscPosBuilder QR code works');

  // Cash drawer kick
  const b5 = new EscPosBuilder();
  b5.init().kickDrawer(0).cut();
  const r5 = b5.build();
  assert(r5.length > 0, 'EscPosBuilder cash drawer kick works');

  // Font switching
  const b6 = new EscPosBuilder();
  b6.init().font('A').textLine('Font A').font('B').textLine('Font B').cut();
  const r6 = b6.build();
  assert(r6.length > 0, 'EscPosBuilder font switching works');

  // Underline styles
  const b7 = new EscPosBuilder();
  b7.init().underline(1).textLine('underlined').underline(0).textLine('normal').underline(2).textLine('double').cut();
  const r7 = b7.build();
  assert(r7.length > 0, 'EscPosBuilder underline styles work');

  // Invalid underline clamped
  const b8 = new EscPosBuilder();
  b8.init().underline(99).textLine('clamped').cut(); // should clamp to 2
  const r8 = b8.build();
  assert(r8.length > 0, 'EscPosBuilder invalid underline clamped');

  // Invert mode
  const b9 = new EscPosBuilder();
  b9.init().invert(true).textLine('inverted').invert(false).cut();
  const r9 = b9.build();
  assert(r9.length > 0, 'EscPosBuilder invert works');

  // Line spacing custom + default
  const b10 = new EscPosBuilder();
  b10.init().lineSpacing(50).textLine('spaced').defaultLineSpacing().textLine('default').cut();
  const r10 = b10.build();
  assert(r10.length > 0, 'EscPosBuilder line spacing works');

  // Feed dots
  const b11 = new EscPosBuilder();
  b11.init().feedDots(30).cut();
  const r11 = b11.build();
  assert(r11.length > 0, 'EscPosBuilder feedDots works');

  // Pair and row formatting
  const b12 = new EscPosBuilder();
  b12.init().pair('Label', 'Value', 26, 16).row('Name', 3, '$15.00').cut();
  const r12 = b12.build();
  assert(r12.length > 0, 'EscPosBuilder pair and row work');

  // Raw command insertion
  const b13 = new EscPosBuilder();
  b13.init().raw('\x1B\x70\x00\x32\xFA').cut(); // manual drawer kick
  const r13 = b13.build();
  assert(r13.length > 0, 'EscPosBuilder raw command works');

  // toString method
  const b14 = new EscPosBuilder();
  b14.init().textLine('test');
  const str = b14.toString();
  assert(typeof str === 'string' && str.length > 0, 'EscPosBuilder toString works');

  // --- Connections module ---
  console.log('--- lib/connections.js ---');
  const { printTCPIP, printSerial, listCOMPorts, listWindowsPrinters } = require('./lib/connections');

  // listCOMPorts (should work without errors)
  try {
    const ports = await listCOMPorts();
    assert(Array.isArray(ports), 'listCOMPorts returns array');
    for (const p of ports) {
      assert(typeof p.path === 'string', 'listCOMPorts entries have path');
      assert(typeof p.manufacturer === 'string', 'listCOMPorts entries have manufacturer');
    }
  } catch (e) {
    assert(false, `listCOMPorts threw: ${e.message}`);
  }

  // listWindowsPrinters
  try {
    const printers = await listWindowsPrinters();
    assert(Array.isArray(printers), 'listWindowsPrinters returns array');
    for (const p of printers) {
      assert(typeof p.name === 'string', 'listWindowsPrinters entries have name');
      assert(typeof p.status === 'string', 'listWindowsPrinters entries have status');
      assert(typeof p.type === 'string', 'listWindowsPrinters entries have type');
      assert(typeof p.driver === 'string', 'listWindowsPrinters entries have driver');
      assert(typeof p.port === 'string', 'listWindowsPrinters entries have port');
    }
  } catch (e) {
    assert(false, `listWindowsPrinters threw: ${e.message}`);
  }

  // printTCPIP: unreachable host
  try {
    await printTCPIP('192.0.2.1', 9100, Buffer.from('test'));
    assert(false, 'printTCPIP unreachable should throw');
  } catch (e) {
    assert(e.message.includes('TCP'), 'printTCPIP unreachable -> TCP error');
  }

  // printTCPIP: timeout (use a TEST-NET address that will be dropped)
  try {
    await printTCPIP('10.255.255.1', 9999, Buffer.from('test'));
    assert(false, 'printTCPIP bad address should throw');
  } catch (e) {
    assert(true, 'printTCPIP bad address throws');
  }

  // printSerial: non-existent port
  try {
    await printSerial('COM99', Buffer.from('test'), { baudRate: 9600 });
    assert(false, 'printSerial COM99 should throw');
  } catch (e) {
    assert(e.message.includes('Serial'), 'printSerial bad port -> Serial error');
  }

  // ==================== Summary ====================
  console.log(`\n============================`);
  console.log(`  PASSED: ${passed}`);
  console.log(`  FAILED: ${failed}`);
  console.log(`  TOTAL:  ${passed + failed}`);
  console.log(`============================`);

  if (failures.length > 0) {
    console.log('\nFAILED TESTS:');
    failures.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
    process.exit(1);
  }
}

run().catch((e) => {
  console.error('Test runner error:', e);
  process.exit(1);
});
