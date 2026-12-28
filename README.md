# RetailPOS — Offline-First Desktop Point of Sale

Production-oriented, offline-first POS desktop application built for Pakistani retail/supermart workflows with **Electron**, **React**, **TypeScript**, **Tailwind CSS**, **Zustand**, **SQLite (`better-sqlite3` + Drizzle ORM)**, and modular **ESC/POS** thermal receipt printing.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Desktop Shell | Electron `45.x` (`contextIsolation: true`, `sandbox: true`) |
| Frontend | React `19`, TypeScript `7`, Vite `8` (`vite-plugin-electron`) |
| Styling & Icons | Tailwind CSS `3.4`, Lucide React |
| State Management | Zustand (`src/store/useCartStore.ts`) |
| Local Database | SQLite via `better-sqlite3` `13.x` (N-API prebuilt) + Drizzle ORM |
| Hardware Layer | Raw 80mm ESC/POS buffer builder + swappable `PrinterTransport` + USB HID barcode wedge |

---

## Quick Start

### 1. Install Dependencies
```powershell
npm install
```
> **Note:** `better-sqlite3@13` ships N-API prebuilds (`win32-x64.node`), so **no `electron-rebuild` or Visual Studio C++ Build Tools** are required on Windows. If `npm` blocks `electron`'s postinstall binary download, run `node node_modules/electron/install.js` once.

### 2. Development Mode
```powershell
npm run dev
```
Uses [`scripts/dev.mjs`](scripts/dev.mjs) to automatically clear `ELECTRON_RUN_AS_NODE` so the app boots cleanly in both regular terminals and IDE-integrated shells.

### 3. Typecheck, Build & Double-Click Launch
```powershell
# Strict TypeScript check across renderer and Electron main/preload
npm run typecheck

# Production compile (dist/ + dist-electron/)
npm run build
```
After running `npm run build`, you can launch the app directly without `npm` by double-clicking **`Launch-POS.bat`**.

### 4. Package Standalone Windows Installer
```powershell
npm run package:win
```
Outputs an NSIS installer under `release/` (no Node.js or SQLite installation required on target shop PCs).

---

## Local SQLite Database

The embedded SQLite database is created automatically in **WAL mode** with foreign keys enabled and seeded with **15 realistic Pakistani retail products** (`896...` EAN-13 barcodes, PKR pricing, 0% exempt & 18% GST rates):

| OS | Default Path |
|---|---|
| **Windows** | `%APPDATA%\pakistan-retail-pos\pos-local.db` |
| **macOS** | `~/Library/Application Support/pakistan-retail-pos/pos-local.db` |
| **Linux** | `~/.config/pakistan-retail-pos/pos-local.db` |

Inspect live tables using either:
- **Drizzle Studio:** `npm run db:studio` (configured in `drizzle.config.ts`; override path with `POS_DB_PATH`)
- **DB Browser for SQLite:** Open the `pos-local.db` file directly

### Core Schema (`electron/db/schema.ts`)
- `products`: `id`, `barcode` (unique, indexed), `name`, `category`, `cost_price`, `sale_price`, `tax_rate`, `stock_qty`, `is_active`
- `sales`: `id`, `invoice_number` (unique, `INV-YYYYMMDD-XXXX`), `subtotal`, `discount_total`, `tax_total`, `grand_total`, `payment_method` (`CASH` | `CARD` | `JAZZCASH` | `EASYPAISA` | `RAAST`), `amount_tendered`, `change_due`, `fbr_invoice_number` (nullable), `sync_status` (`PENDING` | `SYNCED`), `created_at`
- `sale_items`: `id`, `sale_id` (FK), `product_id` (FK), `qty`, `unit_price`, `discount`, `tax_amount`, `line_total`

Saving a sale runs inside an **atomic SQLite transaction** in `electron/main.ts`: it validates stock, recomputes authoritative totals from DB prices, inserts `sales` + `sale_items`, and decrements `products.stock_qty`.

---

## POS Keyboard Shortcuts

| Key | Action |
|---|---|
| `F2` | Focus barcode / product search input |
| `F4` | Hold / park current bill (or open Held Bills list if cart is empty) |
| `F8` | Open Checkout / Payment modal |
| `Esc` | Close active modal or clear search input |
| `Enter` | Add scanned barcode / confirm sale when tendered amount is sufficient |

---

## Project Structure

```text
├── electron/
│   ├── main.ts                 # Window lifecycle, SQLite init, IPC handlers & atomic sale tx
│   ├── preload.ts              # Sandboxed ContextBridge exposing window.posAPI
│   ├── db/
│   │   ├── schema.ts           # Drizzle SQLite schema
│   │   ├── index.ts            # WAL init, idempotent DDL bootstrap, auto-seed
│   │   └── seed.ts             # 15 PKR retail products (GS1 896 barcodes)
│   └── services/
│       └── printer.service.ts  # 80mm ESC/POS raw buffer builder + mock preview fallback
├── scripts/
│   └── dev.mjs                 # Cross-platform Vite/Electron dev launcher
├── src/
│   ├── components/
│   │   ├── PosTerminal.tsx     # Main billing screen, numpad checkout, held bills
│   │   └── ReceiptPreviewModal.tsx # 80mm thermal preview + FBR QR placeholder
│   ├── store/
│   │   └── useCartStore.ts     # Zustand cart, discounts, hold/recall, cashier session
│   ├── types/pos.ts            # Shared strict TypeScript contracts & Window.posAPI
│   └── utils/
│       ├── calculations.ts     # Shared single-source-of-truth PKR discount & GST math
│       └── format.ts           # PKR & timestamp formatting helpers
├── drizzle.config.ts           # Live AppData SQLite path resolver for Drizzle Studio
├── Launch-POS.bat              # Double-click Windows launcher (no npm needed)
└── vite.config.ts              # Vite 8 + vite-plugin-electron (rolldownOptions externals)
```

---

## Roadmap

- [x] Core Foundation, SQLite schema/seed, atomic checkout, 80mm receipt preview, ESC/POS service interface
- [ ] **Phase 2:** Inventory Management CRUD, Sales History & Refunds, Shift Management & Z-Reports
- [ ] **Phase 3:** Cashier Login/Roles (`ADMIN` / `CASHIER`), Store Settings UI (move `STORE_INFO` into SQLite)
- [ ] **Phase 4:** Live USB/LAN Thermal Printer Driver, FBR POS IMS Fiscalization & QR Code, Cloud Sync Worker
