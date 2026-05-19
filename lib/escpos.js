// ESC/POS Command Builder — pure JavaScript, no dependencies
// Reference: Epson ESC/POS Command Specification

const ESC = '\x1b';
const GS = '\x1d';
const FS = '\x1c';

class EscPosBuilder {
  constructor() {
    this.buffer = [];
  }

  // ——— Initialization ———
  init() {
    this.buffer.push(ESC + '@');
    return this;
  }

  // ——— Text Formatting ———
  bold(on = true) {
    this.buffer.push(ESC + 'E' + (on ? '\x01' : '\x00'));
    return this;
  }

  underline(style = 1) {
    // 0=off, 1=1-dot, 2=2-dot
    this.buffer.push(ESC + '-' + String.fromCharCode(Math.min(2, Math.max(0, style))));
    return this;
  }

  invert(on = true) {
    this.buffer.push(GS + 'B' + (on ? '\x01' : '\x00'));
    return this;
  }

  // size: 0=normal, 1=double-height, 2=double-width, 3=double both
  size(mode) {
    this.buffer.push(ESC + '!' + String.fromCharCode(mode & 0xff));
    return this;
  }

  doubleWidth(on = true) {
    this.buffer.push(ESC + '!' + String.fromCharCode(on ? 0x20 : 0x00));
    return this;
  }

  doubleHeight(on = true) {
    this.buffer.push(ESC + '!' + String.fromCharCode(on ? 0x10 : 0x00));
    return this;
  }

  font(font) {
    // 'A' = 12x24, 'B' = 9x17, 'C' = compact (some printers)
    this.buffer.push(ESC + 'M' + (font === 'B' ? '\x01' : '\x00'));
    return this;
  }

  // ——— Alignment ———
  align(pos) {
    // 0=left, 1=center, 2=right
    this.buffer.push(ESC + 'a' + String.fromCharCode(pos));
    return this;
  }

  left() { return this.align(0); }
  center() { return this.align(1); }
  right() { return this.align(2); }

  // ——— Line Spacing ———
  lineSpacing(dots) {
    // 0-255, default ~30
    this.buffer.push(ESC + '3' + String.fromCharCode(dots & 0xff));
    return this;
  }

  defaultLineSpacing() {
    this.buffer.push(ESC + '2');
    return this;
  }

  // ——— Paper Feed ———
  feed(lines = 1) {
    for (let i = 0; i < lines; i++) {
      this.buffer.push('\n');
    }
    return this;
  }

  feedDots(dots) {
    this.buffer.push(ESC + 'J' + String.fromCharCode(dots & 0xff));
    return this;
  }

  // ——— Paper Cut ———
  cut(type = 'full') {
    // full cut: GS V 65 0, partial cut: GS V 66 0
    // partial leaves a small uncut section
    if (type === 'partial') {
      this.buffer.push(GS + 'V' + '\x42\x01');
    } else {
      this.buffer.push(GS + 'V' + '\x41\x01');
    }
    return this;
  }

  // ——— Cash Drawer ———
  kickDrawer(pin = 0) {
    // pin 0 = drawer 1, pin 1 = drawer 2
    // t1=50, t2=250 (on-time in 2ms increments)
    this.buffer.push(ESC + 'p' + String.fromCharCode(pin) + '\x32\xfa');
    return this;
  }

  // ——— Barcode ———
  barcode(data, type = 'CODE128', height = 162, width = 3, hri = 2) {
    // type: UPC-A, UPC-E, EAN13, EAN8, CODE39, ITF, CODABAR, CODE93, CODE128
    const types = {
      'UPCA': 0, 'UPCE': 1, 'EAN13': 2, 'EAN8': 3,
      'CODE39': 4, 'ITF': 5, 'CODABAR': 6, 'CODE93': 72, 'CODE128': 73
    };
    const code = types[type.toUpperCase()] || 73;

    // Set barcode height (1-255)
    this.buffer.push(GS + 'h' + String.fromCharCode(Math.min(255, Math.max(1, height))));
    // Set barcode width (2-6)
    this.buffer.push(GS + 'w' + String.fromCharCode(Math.min(6, Math.max(2, width))));
    // HRI position: 0=none, 1=above, 2=below, 3=both
    this.buffer.push(GS + 'H' + String.fromCharCode(Math.min(3, Math.max(0, hri))));
    // Print barcode
    this.buffer.push(GS + 'k' + String.fromCharCode(code) + data + '\x00');
    return this;
  }

  // ——— QR Code ———
  qrCode(data, ecLevel = 'M', moduleSize = 4) {
    // ecLevel: L=7%, M=15%, Q=25%, H=30%
    const ecMap = { L: 0x30, M: 0x31, Q: 0x32, H: 0x33 };
    const ec = ecMap[ecLevel.toUpperCase()] || 0x31;

    const len = data.length + 3;
    const pL = len & 0xff;
    const pH = (len >> 8) & 0xff;

    // QR Code model
    this.buffer.push(GS + '(k' + '\x04\x00' + '\x31\x41' + '\x32\x00');

    // Module size
    this.buffer.push(GS + '(k' + '\x03\x00' + '\x31\x43' + String.fromCharCode(moduleSize & 0xff));

    // Error correction level
    this.buffer.push(GS + '(k' + '\x03\x00' + '\x31\x45' + String.fromCharCode(ec));

    // Data
    this.buffer.push(GS + '(k' + String.fromCharCode(pL) + String.fromCharCode(pH) + '\x31\x50\x30' + data);

    // Print QR code
    this.buffer.push(GS + '(k' + '\x03\x00' + '\x31\x51\x30');

    return this;
  }

  // ——— Tables / Column Formatting ———
  // Draw a divider line
  divider(char = '-', width = 42) {
    this.buffer.push(char.repeat(width) + '\n');
    return this;
  }

  // Two columns: label on left, value on right
  pair(left, right, leftWidth = 26, rightWidth = 16) {
    const l = left.padEnd(leftWidth).substring(0, leftWidth);
    const r = right.padStart(rightWidth).substring(0, rightWidth);
    this.buffer.push(l + r + '\n');
    return this;
  }

  // Three columns: name, qty, price
  row(name, qty, price, nameW = 20, qtyW = 8, priceW = 14) {
    const n = name.padEnd(nameW).substring(0, nameW);
    const q = String(qty).padStart(qtyW).substring(0, qtyW);
    const p = String(price).padStart(priceW).substring(0, priceW);
    this.buffer.push(n + q + p + '\n');
    return this;
  }

  // ——— Raw Commands ———
  raw(cmd) {
    this.buffer.push(cmd);
    return this;
  }

  text(str) {
    this.buffer.push(str);
    return this;
  }

  textLine(str) {
    this.buffer.push(str + '\n');
    return this;
  }

  // ——— Build ———
  build() {
    return Buffer.from(this.buffer.join(''), 'ascii');
  }

  toString() {
    return this.buffer.join('');
  }
}

// ——— Receipt Template Generator ———
function buildReceipt(data) {
  const esc = new EscPosBuilder();
  esc.init();

  // Header
  esc.center().bold(true).size(3); // double height + width
  esc.textLine(data.storeName || 'STORE NAME');
  esc.size(0).bold(false);

  esc.center();
  esc.textLine(data.storeAddress || '');
  esc.textLine(data.storePhone || '');
  esc.feed();

  // Divider
  esc.divider('=');
  esc.textLine('Date: ' + data.date + '  ' + data.time);
  esc.textLine('Order #: ' + data.orderNo);
  esc.textLine('Cashier: ' + data.cashier);
  esc.textLine('Payment: ' + data.paymentMethod);
  esc.divider('=');

  // Items header
  esc.bold(true);
  esc.pair('Item', 'Total');
  esc.bold(false);
  esc.divider('-');

  // Items
  if (data.items) {
    data.items.forEach(item => {
      const name = item.name.length > 20 ? item.name.substring(0, 18) + '..' : item.name;
      const lineTotal = (item.qty * item.price).toFixed(2);
      if (item.qty > 1) {
        esc.textLine(name);
        esc.textLine('  ' + item.qty + ' x $' + item.price.toFixed(2) + ' = $' + lineTotal);
      } else {
        esc.pair(name, '$' + lineTotal, 30, 12);
      }
    });
  }

  esc.divider('=');

  // Totals
  esc.right();
  esc.textLine('Subtotal: $' + data.subtotal);
  esc.textLine('Tax (' + data.taxRate + '%): $' + data.tax);
  if (data.discount > 0) {
    esc.textLine('Discount: -$' + data.discount);
  }
  esc.bold(true).size(1); // double height
  esc.textLine('TOTAL: $' + data.total);
  esc.size(0).bold(false);

  esc.feed();

  // Barcode (order number)
  esc.center();
  esc.barcode(data.orderNo || '000000', 'CODE128', 100, 3);
  esc.feed();

  // Footer
  esc.center();
  esc.textLine('Thank you for your purchase!');
  esc.textLine('Returns accepted within 30 days');
  esc.feed();

  // Paper cut
  esc.cut('partial');

  return esc.build();
}

module.exports = { EscPosBuilder, buildReceipt };
