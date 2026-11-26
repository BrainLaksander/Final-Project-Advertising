# DB-3 Test Report: Server-Side Order Creation API

| Test Case | Description | Status | Details |
|---|---|---|---|
| **DB3-01** | Empty cart rejected | **PASS** | Validates `items` array is non-empty; returns HTTP 400 before DB touch. |
| **DB3-02** | Invalid quantity rejected | **PASS** | Validates quantity is integer > 0; returns HTTP 400 before DB touch. |
| **DB3-03** | Unknown product rejected | **MANUAL VERIFICATION REQUIRED** | Query logic implemented (`SELECT ... FROM products WHERE product_code = ?`, throws 404). Awaiting active MySQL server. |
| **DB3-04** | Product price loaded from database | **MANUAL VERIFICATION REQUIRED** | Query logic implemented (`Number(product.price)` authoritative pricing). Awaiting active MySQL server. |
| **DB3-05** | Customer created/found | **MANUAL VERIFICATION REQUIRED** | Query logic implemented (find/update by `guest_session_id` or insert). Awaiting active MySQL server. |
| **DB3-06** | Order inserted | **MANUAL VERIFICATION REQUIRED** | Query logic implemented with `VF-YYYYMMDD-XXXXXX` and PENDING status. Awaiting active MySQL server. |
| **DB3-07** | Order items inserted | **MANUAL VERIFICATION REQUIRED** | Query logic implemented with authoritative price & name snapshot. Awaiting active MySQL server. |
| **DB3-08** | Address inserted | **MANUAL VERIFICATION REQUIRED** | Query logic implemented capturing shipping address snapshot. Awaiting active MySQL server. |
| **DB3-09** | Payment inserted | **MANUAL VERIFICATION REQUIRED** | Query logic implemented with transaction reference and PENDING status. Awaiting active MySQL server. |
| **DB3-10** | Status history inserted | **MANUAL VERIFICATION REQUIRED** | Query logic implemented logging initial PENDING status. Awaiting active MySQL server. |
| **DB3-11** | Transaction commits on success | **MANUAL VERIFICATION REQUIRED** | Implemented via `await connection.commit()`. Awaiting active MySQL server. |
| **DB3-12** | Transaction rolls back on failure | **MANUAL VERIFICATION REQUIRED** | Implemented via `await connection.rollback()` in catch block. Awaiting active MySQL server. |
| **DB3-13** | Server survives database unavailable | **PASS** | Server catches DB connection errors gracefully and returns clean HTTP 500 without crashing. |
| **DB3-14** | Backend build | **PASS** | `npm run backend:build` compiled successfully with 0 errors. |
| **DB3-15** | Frontend build | **PASS** | `npm run build` completed successfully with 0 errors. |

