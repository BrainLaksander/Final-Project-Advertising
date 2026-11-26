# VisionFit – Database Architecture

## Stack

```
React 19 + TypeScript + Vite 8 (frontend)
        ↓  Vite dev proxy  (/api → localhost:3001)
Express 5  (Node.js backend – server/src/)
        ↓  mysql2/promise connection pool
MariaDB 10.4.32  (localhost:3306, database: visionfit)
```

> **Actual database engine:** MariaDB 10.4.32 (`mariadb.org binary distribution`).  
> The application connects via `mysql2/promise`, which is fully compatible with MariaDB.  
> Do **not** label it as MySQL 8; it is MariaDB.

---

## Environment

| File | Purpose |
|------|---------|
| `.env` | Real credentials — git-ignored (`*.env*`) |
| `.env.example` | Placeholder template committed to repo |

Required environment variables: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `SERVER_PORT`.

No credentials exist in source files.

---

## Tables

### 1. `products`
Stores commercial and AR metadata for each product.  
- `product_code` – unique string identifier matching frontend `Product.id`  
- `price` – authoritative price used by the order API  
- `ar_supported`, `ar_type` – Virtual Try-On metadata  
- **11 products** seeded to match `src/data/products.ts`

### 2. `product_variants`
Variants (colour, size, SKU, stock, optional price override) per product.  
- `price_override` – if set, overrides the parent product price for order calculations  
- **31 variants** (no duplicates; 3 per kacamata × 3, 4 per topi × 3, 4 per baju × 3, etc.)

### 3. `customers`
Guest and identified buyer contact info, no password/credentials.  
- `guest_session_id` – UUID-style string stored in browser `localStorage` as `visionfit_guest_session_id`  
- One customer row is upserted per guest session on each order

### 4. `orders`
Core order record.  
- `order_number` – `VF-YYYYMMDD-XXXXXX` format, generated server-side  
- `subtotal`, `shipping_cost`, `grand_total` – authoritative monetary values (the column is `grand_total`, not `total`)  
- `status` defaults to `PENDING`; `payment_status` defaults to `PENDING`

### 5. `order_items`
Line items for each order with **price snapshots**.  
- `price` and `subtotal` are stored at the time of purchase  
- Historical values are immune to future product price changes  
- `product_name_snapshot` preserves the name at purchase time

### 6. `order_addresses`
Destination address captured at checkout.  
- One row per order  
- Includes `recipient_name`, `phone`, `address_line`, `city`, `province`, `postal_code`, `country`

### 7. `payments`
Payment transaction record (simulated/gateway-ready).  
- `payment_method` mirrors the order method (`TRANSFER`, `E-WALLET`, `COD`)  
- `transaction_reference` = `TRX-<orderNumber>`  
- `amount` = `grand_total`

### 8. `order_status_history`
Audit log of status transitions.  
- One initial row (`PENDING`) inserted with every new order  
- Future status updates append rows here

---

## Guest Session

- Generated in browser: `guest-<timestamp>-<random>` stored in `localStorage` under `visionfit_guest_session_id`  
- Sent as `guestSessionId` in every `POST /api/orders` request  
- Backend upserts the `customers` row on first use  
- All order-history queries filter by `customers.guest_session_id` — a guest cannot see another guest's orders

---

## Server-Side Authoritative Pricing

The frontend **never** sends prices. The `POST /api/orders` handler:

1. Looks up `products.price` for every `productCode`
2. Applies `product_variants.price_override` if a `variantId` is supplied
3. Calculates `subtotal`, adds fixed `shipping_cost = 20 000`, produces `grand_total`
4. Stores price snapshots in `order_items`

Client-submitted prices are ignored.

---

## Transactions

Every order creation uses a single dedicated connection:

```
connection = await pool.getConnection()
await connection.beginTransaction()
  → INSERT customers (upsert)
  → INSERT orders
  → INSERT order_items (per line item)
  → INSERT order_addresses
  → INSERT payments
  → INSERT order_status_history
await connection.commit()
```

On any error: `await connection.rollback()`. No partial records are left behind.

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | DB connectivity probe (`SELECT 1`) |
| `POST` | `/api/orders` | Create order (full transaction) |
| `GET` | `/api/orders?guestSessionId=…` | Order history for a guest (newest first) |
| `GET` | `/api/orders/:orderNumber?guestSessionId=…` | Single order detail; 404 if not owned |

All SQL uses parameterised queries; no string concatenation of user input.

---

## Order History (Frontend)

`ProfileModal` (type `"orders"`) fetches from `GET /api/orders` on open.  
- Loading state: "Memuat riwayat pesanan…"  
- Empty state: "Belum ada pesanan."  
- Error state: "Riwayat pesanan tidak dapat dimuat. Silakan coba kembali." + Retry button  
- Uses backend `grandTotal`, `subtotal`, `shippingCost`, `createdAt`, `status`, `paymentStatus`, and item price snapshots

---

## localStorage Role

| Key | Purpose | Writeable by DB code? |
|-----|---------|----------------------|
| `visionfit_cart_v2` | Shopping cart | Yes (cart operations) |
| `visionfit_guest_session_id` | Guest session | Yes (once, on first use) |
| `visionfit_demo_orders_v2` | Legacy demo orders | **No** — read-only legacy; new orders go to MySQL only |

Legacy `visionfit_demo_orders_v2` data is preserved but **not** displayed in the live Order History screen. The database is authoritative for all new orders.

