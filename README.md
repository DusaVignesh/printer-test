# Receipt Printing Demo

**Path:** `D:\demo\receipt-printing`

A multi-connection receipt printing system supporting ESC/POS, TCP/IP, Serial/COM, Windows drivers, and file output.

## Quick Start

```bash
cd D:\demo\receipt-printing
npm install
node server.js
```

Open **http://localhost:3099** in your browser.

## Connection Types

| Type | Port | Protocol | Physical Printers |
|------|------|----------|-------------------|
| TCP/IP Network | 9100 | ESC/POS raw bytes | Epson TM-T88, Star TSP, Bixolon SRP |
| Serial / COM | COM1-COM99 | ESC/POS over RS-232 | USB receipt printers (virtual COM), legacy serial |
| Windows Driver | — | HTML via IE COM | Any printer with Windows driver |
| File Output | — | ESC/POS binary to disk | Debugging, no printer needed |

## Project Structure

```
receipt-printing/
├── server.js              Express server + REST API
├── lib/
│   ├── escpos.js          ESC/POS command builder (init, cut, barcode, QR, etc.)
│   └── connections.js     TCP, Serial, Windows driver, COM port listing
├── index.html             Main app UI
├── css/style.css          Styles (screen + print media queries)
├── js/app.js              Frontend logic, printer selection, print flow
└── package.json           Dependencies: express, serialport
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/printers` | List Windows printers + COM ports |
| POST | `/api/print` | Print receipt (tcp / serial / windows / file) |
| POST | `/api/test-tcp` | Test TCP printer reachability |
| POST | `/api/test-serial` | Test COM port availability |

## ESC/POS Commands

Generated receipts include: init, center/bold header, column formatting, CODE128 barcode, partial paper cut, cash drawer kick.

## Requirements

- Node.js 16+
- Windows (for Windows Driver and COM port modes)
- TCP/Serial modes work cross-platform
