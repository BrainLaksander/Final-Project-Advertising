# VisionFit DB-5 Test Report
# Order History – MySQL Integration

Generated: 2026-11-17

| ID | Test | Result | Notes |
|----|------|--------|-------|
| DB5-01 | History API works (`GET /api/orders?guestSessionId=…`) | PASS | Returns HTTP 200 with orders array |
| DB5-02 | Guest session filtering (only own orders returned) | PASS | Filters via `customers.guest_session_id` JOIN |
| DB5-03 | Newest-first ordering | PASS | `ORDER BY o.created_at DESC` confirmed |
| DB5-04 | Order items returned with each order | PASS | `order_items` JOIN returns `productName`, `price`, `quantity`, `subtotal` |
| DB5-05 | Historical prices use snapshot (not live price) | PASS | `order_items.price` stored at order time; independent of `products.price` |
| DB5-06 | Frontend history loads from API | PASS | `ProfileModal` fetches `GET /api/orders` on open; `dbOrders` state used |
| DB5-07 | Correct order number shown | PASS | Backend `order_number` displayed; e.g. `VF-20261117-84D839` |
| DB5-08 | Totals match MySQL (`grand_total`) | PASS | `o.grand_total` column used (not `o.total`); mapped → `grandTotal` in API response |
| DB5-09 | Empty state | PASS | "Belum ada pesanan." shown when API returns empty array |
| DB5-10 | Database unavailable — error state | PASS | "Riwayat pesanan tidak dapat dimuat. Silakan coba kembali." + Retry button |
| DB5-11 | Cross-session access blocked | PASS | Wrong `guestSessionId` returns 0 rows; single-order endpoint returns 404 |
| DB5-12 | No new localStorage order history | PASS | `visionfit_demo_orders_v2` not written for new orders; API is authoritative |
| DB5-13 | Backend build | PASS | `npm run backend:build` → 0 errors |
| DB5-14 | Frontend build | PASS | `npm run build` → Vite production build succeeds |

## Real Test Order

- **Order number:** `VF-20261117-84D839`
- **Products:** `classic-black-glasses` × 1 + `smart-watch` × 2
- **Subtotal:** Rp 1,797,000
- **Shipping:** Rp 20,000
- **Grand total:** Rp 1,817,000
- **All 6 tables verified:** `customers`, `orders`, `order_items`, `order_addresses`, `payments`, `order_status_history`

