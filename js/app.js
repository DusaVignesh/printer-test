// --- State ---
let items = [
  { id: 1, name: 'Coffee Latte', qty: 2, price: 4.50 },
  { id: 2, name: 'Blueberry Muffin', qty: 1, price: 3.75 },
  { id: 3, name: 'Caesar Salad', qty: 1, price: 8.99 },
];
let nextId = 4;
let windowsPrinters = [];
let comPorts = [];

// --- DOM refs ---
const $ = (sel) => document.querySelector(sel);
const storeNameEl = $('#storeName');
const storeAddressEl = $('#storeAddress');
const storePhoneEl = $('#storePhone');
const orderNoEl = $('#orderNo');
const cashierEl = $('#cashier');
const paymentMethodEl = $('#paymentMethod');
const itemsContainer = $('#itemsContainer');
const taxRateEl = $('#taxRate');
const discountTypeEl = $('#discountType');
const discountValueEl = $('#discountValue');
const discountValueField = $('#discountValueField');
const receiptEl = $('#receipt');
const receiptWrapper = $('#receiptWrapper');
const connectionTypeEl = $('#connectionType');
const confirmModal = $('#confirmModal');
const confirmTarget = $('#confirmTarget');
const confirmDetail = $('#confirmDetail');
const toast = $('#toast');

// --- Render item rows ---
function renderItems() {
  itemsContainer.innerHTML = items.map(item => `
    <div class="item-row" data-id="${item.id}">
      <input type="text" class="item-name" value="${escHtml(item.name)}" placeholder="Item name">
      <input type="number" class="item-qty" value="${item.qty}" min="1" step="1" placeholder="Qty">
      <input type="number" class="item-price" value="${item.price.toFixed(2)}" min="0" step="0.01" placeholder="Price">
      <button type="button" class="btn-icon remove-item" title="Remove">&#x2715;</button>
    </div>
  `).join('');
}

function readItemsFromDOM() {
  const rows = itemsContainer.querySelectorAll('.item-row');
  items = [];
  rows.forEach(row => {
    const nameEl = row.querySelector('.item-name');
    const qtyEl = row.querySelector('.item-qty');
    const priceEl = row.querySelector('.item-price');
    items.push({
      id: parseInt(row.dataset.id),
      name: nameEl.value.trim() || 'Item',
      qty: Math.max(1, parseInt(qtyEl.value) || 1),
      price: Math.max(0, parseFloat(priceEl.value) || 0),
    });
  });
}

// --- Calculations ---
function calcSubtotal() { return items.reduce((sum, i) => sum + i.qty * i.price, 0); }
function calcTax(sub) { return sub * (parseFloat(taxRateEl.value) / 100); }
function calcDiscount(sub) {
  const t = discountTypeEl.value;
  const v = parseFloat(discountValueEl.value) || 0;
  if (t === 'percent') return sub * (v / 100);
  if (t === 'fixed') return v;
  return 0;
}

// --- Build receipt data object ---
function getReceiptData() {
  readItemsFromDOM();
  const now = new Date();
  const sub = calcSubtotal();
  const tax = calcTax(sub);
  const disc = calcDiscount(sub);

  return {
    storeName: storeNameEl.value || 'Store Name',
    storeAddress: storeAddressEl.value || '',
    storePhone: storePhoneEl.value || '',
    orderNo: orderNoEl.value,
    cashier: cashierEl.value,
    paymentMethod: paymentMethodEl.value,
    date: now.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
    time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    items: items.map(i => ({ name: i.name, qty: i.qty, price: i.price })),
    subtotal: sub.toFixed(2),
    taxRate: taxRateEl.value,
    tax: tax.toFixed(2),
    discount: disc > 0 ? disc.toFixed(2) : 0,
    total: (sub + tax - disc).toFixed(2),
  };
}

// --- Render receipt preview ---
function renderReceipt() {
  const d = getReceiptData();
  receiptEl.innerHTML = `
    <div class="store-name">${escHtml(d.storeName)}</div>
    <div class="store-address">${escHtml(d.storeAddress)}</div>
    <div class="store-phone">${escHtml(d.storePhone)}</div>
    <hr class="divider">
    <div class="meta-row"><span class="meta-label">Date:</span><span class="meta-value">${d.date} ${d.time}</span></div>
    <div class="meta-row"><span class="meta-label">Order #:</span><span class="meta-value">${escHtml(d.orderNo)}</span></div>
    <div class="meta-row"><span class="meta-label">Cashier:</span><span class="meta-value">${escHtml(d.cashier)}</span></div>
    <div class="meta-row"><span class="meta-label">Payment:</span><span class="meta-value">${d.paymentMethod}</span></div>
    <hr class="divider">
    <table>
      <thead><tr><th>Item</th><th class="qty">Qty</th><th class="price">Price</th><th class="total-col">Total</th></tr></thead>
      <tbody>${d.items.map(i => `
        <tr><td>${escHtml(i.name)}</td><td class="qty">${i.qty}</td><td class="price">$${i.price.toFixed(2)}</td><td class="line-total">$${(i.qty*i.price).toFixed(2)}</td></tr>
      `).join('')}</tbody>
    </table>
    <hr class="divider">
    <div class="totals">
      <div class="total-row"><span>Subtotal</span><span>$${d.subtotal}</span></div>
      <div class="total-row"><span>Tax (${d.taxRate}%)</span><span>$${d.tax}</span></div>
      ${d.discount > 0 ? `<div class="total-row"><span>Discount</span><span>-$${d.discount}</span></div>` : ''}
      <div class="total-row grand"><span>TOTAL</span><span>$${d.total}</span></div>
    </div>
    <hr class="divider">
    <div class="barcode-placeholder">
      <svg width="200" height="40" viewBox="0 0 200 40">${genBarcodeSVG(40, d.orderNo)}</svg>
    </div>
    <div class="footer">
      <p>Thank you for your purchase!</p>
      <p>Returns accepted within 30 days with receipt.</p>
    </div>
  `;
}

function genBarcodeSVG(bars, seed) {
  let hash = 0, html = '', x = 2;
  for (let i = 0; i < seed.length; i++) hash = ((hash << 5) - hash) + seed.charCodeAt(i) | 0;
  for (let i = 0; i < bars; i++) {
    const w = Math.abs((hash * (i + 1)) % 4) + 1;
    hash = ((hash << 5) - hash) + i | 0;
    if (i % 2 === 0) html += `<rect x="${x}" y="0" width="${w}" height="35" fill="#000"/>`;
    x += w + 0.8;
  }
  return html;
}

// --- Connection type switching ---
const configPanels = {
  tcp: $('#configTcp'),
  serial: $('#configSerial'),
  windows: $('#configWindows'),
  file: $('#configFile'),
};

function switchConnectionType() {
  const type = connectionTypeEl.value;
  Object.entries(configPanels).forEach(([key, el]) => {
    el.style.display = key === type ? '' : 'none';
  });
}

// --- Load printers & COM ports ---
async function loadPrinters() {
  try {
    const resp = await fetch('/api/printers');
    if (!resp.ok) throw new Error('Failed to fetch printers');
    const data = await resp.json();

    windowsPrinters = data.windows || [];
    comPorts = data.com || [];

    // Populate Windows printer dropdown
    const wpSelect = $('#windowsPrinter');
    wpSelect.innerHTML = windowsPrinters.map(p =>
      `<option value="${escHtml(p.name)}">${escHtml(p.name)}${p.isDefault ? ' (Default)' : ''} — ${p.port}</option>`
    ).join('');
    if (windowsPrinters.length === 0) {
      wpSelect.innerHTML = '<option value="">No Windows printers found</option>';
    }

    // Populate COM port dropdown
    const comSelect = $('#serialPort');
    comSelect.innerHTML = comPorts.map(p =>
      `<option value="${escHtml(p.path)}">${escHtml(p.path)} — ${escHtml(p.manufacturer)}</option>`
    ).join('');
    if (comPorts.length === 0) {
      comSelect.innerHTML = '<option value="">No COM ports found</option>';
    }

    return true;
  } catch (err) {
    console.warn('Printer API unavailable:', err.message);
    return false;
  }
}

// --- Get current connection config ---
function getConnectionConfig() {
  const type = connectionTypeEl.value;
  const config = {};

  switch (type) {
    case 'tcp':
      config.host = $('#tcpHost').value.trim();
      config.port = parseInt($('#tcpPort').value) || 9100;
      break;
    case 'serial':
      config.port = $('#serialPort').value;
      config.baudRate = parseInt($('#serialBaud').value) || 9600;
      break;
    case 'windows':
      config.printerName = $('#windowsPrinter').value;
      break;
    case 'file':
      // No config needed
      break;
  }

  return { connectionType: type, config };
}

function getConnectionLabel(connType, config) {
  switch (connType) {
    case 'tcp': return `TCP/IP → ${config.host}:${config.port}`;
    case 'serial': return `Serial → ${config.port} @ ${config.baudRate} baud`;
    case 'windows': return `Windows → ${config.printerName}`;
    case 'file': return `File output (debug)`;
    default: return 'Unknown';
  }
}

// --- Toast notification ---
function showToast(message, type = 'info') {
  toast.textContent = message;
  toast.className = 'toast ' + type + ' show';
  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(() => { toast.classList.remove('show'); }, 3500);
}

// --- Confirm modal ---
function showConfirmModal() {
  const conn = getConnectionConfig();
  confirmTarget.textContent = getConnectionLabel(conn.connectionType, conn.config);
  confirmDetail.textContent = conn.connectionType === 'tcp'
    ? 'Sends ESC/POS commands directly over TCP/IP — no driver needed'
    : conn.connectionType === 'serial'
      ? 'Sends ESC/POS commands over serial — compatible with most receipt printers'
      : '';
  confirmModal.classList.add('active');
}

function hideConfirmModal() {
  confirmModal.classList.remove('active');
}

// --- Print ---
async function doPrint() {
  const conn = getConnectionConfig();
  const receiptData = getReceiptData();

  // Validate
  if (conn.connectionType === 'tcp' && !conn.config.host) {
    showToast('Please enter the printer IP address', 'error');
    return;
  }
  if (conn.connectionType === 'serial' && !conn.config.port) {
    showToast('Please select a COM port', 'error');
    return;
  }
  if (conn.connectionType === 'windows' && !conn.config.printerName) {
    showToast('Please select a printer', 'error');
    return;
  }

  hideConfirmModal();

  try {
    const resp = await fetch('/api/print', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectionType: conn.connectionType, config: conn.config, receiptData }),
    });
    const result = await resp.json();

    if (!resp.ok) {
      throw new Error(result.details || result.error || 'Print failed');
    }

    if (result.filePath) {
      showToast(`ESC/POS saved: ${result.filePath} (${result.size} bytes)`, 'success');
    } else if (result.host) {
      showToast(`Sent ${result.sent} bytes to ${result.host}:${result.port}`, 'success');
    } else if (result.port) {
      showToast(`Sent ${result.sent} bytes to ${result.port}`, 'success');
    } else {
      showToast('Print completed successfully', 'success');
    }
  } catch (err) {
    showToast('Print failed: ' + err.message, 'error');
  }
}

// --- Test connections ---
async function testTCP() {
  const host = $('#tcpHost').value.trim();
  const port = parseInt($('#tcpPort').value) || 9100;
  const resultEl = $('#testTcpResult');

  if (!host) { resultEl.textContent = 'Enter IP first'; resultEl.className = 'test-result fail'; return; }

  resultEl.textContent = 'Testing...';
  resultEl.className = 'test-result';

  try {
    const resp = await fetch('/api/test-tcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host, port }),
    });
    const data = await resp.json();
    if (data.success) {
      resultEl.textContent = 'OK - Reachable';
      resultEl.className = 'test-result ok';
    } else {
      resultEl.textContent = data.message;
      resultEl.className = 'test-result fail';
    }
  } catch (err) {
    resultEl.textContent = 'Test failed';
    resultEl.className = 'test-result fail';
  }
}

async function testSerial() {
  const port = $('#serialPort').value;
  const baudRate = parseInt($('#serialBaud').value) || 9600;
  const resultEl = $('#testSerialResult');

  if (!port) { resultEl.textContent = 'Select COM port first'; resultEl.className = 'test-result fail'; return; }

  resultEl.textContent = 'Testing...';
  resultEl.className = 'test-result';

  try {
    const resp = await fetch('/api/test-serial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ port, baudRate }),
    });
    const data = await resp.json();
    if (data.success) {
      resultEl.textContent = 'OK - Opened';
      resultEl.className = 'test-result ok';
    } else {
      resultEl.textContent = data.message;
      resultEl.className = 'test-result fail';
    }
  } catch (err) {
    resultEl.textContent = 'Test failed';
    resultEl.className = 'test-result fail';
  }
}

// --- Events ---
function setupEvents() {
  itemsContainer.addEventListener('input', renderReceipt);
  itemsContainer.addEventListener('click', (e) => {
    if (e.target.closest('.remove-item')) {
      e.target.closest('.item-row').remove();
      renderReceipt();
    }
  });

  $('#addItem').addEventListener('click', () => {
    items.push({ id: nextId++, name: '', qty: 1, price: 0 });
    renderItems();
    renderReceipt();
  });

  [storeNameEl, storeAddressEl, storePhoneEl, orderNoEl, cashierEl,
   paymentMethodEl, taxRateEl, discountValueEl].forEach(el => {
    el.addEventListener('input', renderReceipt);
  });

  discountTypeEl.addEventListener('change', () => {
    discountValueField.style.display = discountTypeEl.value !== 'none' ? '' : 'none';
    renderReceipt();
  });

  // Connection type switching
  connectionTypeEl.addEventListener('change', switchConnectionType);

  // Print flow
  $('#printBtn').addEventListener('click', showConfirmModal);
  $('#confirmPrint').addEventListener('click', doPrint);
  $('#confirmCancel').addEventListener('click', hideConfirmModal);
  $('#confirmClose').addEventListener('click', hideConfirmModal);
  confirmModal.addEventListener('click', (e) => {
    if (e.target === confirmModal) hideConfirmModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && confirmModal.classList.contains('active')) {
      hideConfirmModal();
    }
  });

  // Test connections
  $('#testTcp').addEventListener('click', testTCP);
  $('#testSerial').addEventListener('click', testSerial);

  // Refresh
  $('#refreshWindows').addEventListener('click', async () => {
    await loadPrinters();
    showToast('Printer list refreshed', 'info');
  });

  // Reset
  $('#resetBtn').addEventListener('click', () => {
    items = [
      { id: 1, name: 'Coffee Latte', qty: 2, price: 4.50 },
      { id: 2, name: 'Blueberry Muffin', qty: 1, price: 3.75 },
      { id: 3, name: 'Caesar Salad', qty: 1, price: 8.99 },
    ];
    nextId = 4;
    storeNameEl.value = 'Demo Store';
    storeAddressEl.value = '123 Main Street, Cityville';
    storePhoneEl.value = '(555) 123-4567';
    orderNoEl.value = 'ORD-2026-0042';
    cashierEl.value = 'John D.';
    paymentMethodEl.value = 'Cash';
    taxRateEl.value = '8.5';
    discountTypeEl.value = 'none';
    discountValueEl.value = '0';
    discountValueField.style.display = 'none';
    connectionTypeEl.value = 'tcp';
    switchConnectionType();
    renderItems();
    renderReceipt();
  });
}

function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// --- Init ---
async function init() {
  renderItems();
  renderReceipt();
  setupEvents();
  switchConnectionType();
  await loadPrinters();
}

document.addEventListener('DOMContentLoaded', init);
