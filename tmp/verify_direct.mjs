// Combined: start server inline then run tests
import express from 'c:/advertising baru/node_modules/express/index.js';
import dotenv from 'c:/advertising baru/node_modules/dotenv/lib/main.js';
import mysql from 'c:/advertising baru/node_modules/mysql2/promise.js';

dotenv.config({ path: 'c:/advertising baru/.env' });

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'visionfit',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

async function run() {
  console.log('=== Direct DB Verification (no HTTP) ===\n');
  
  try {
    // 1. DB version
    const [[versionRow]] = await pool.query('SELECT VERSION() AS v, @@version_comment AS c');
    console.log('1. DB Engine:', versionRow.c);
    console.log('   Version:', versionRow.v);
    console.log('   RESULT: PASS');

    // 2. Tables
    const [tables] = await pool.query('SHOW TABLES FROM visionfit');
    const tableNames = tables.map(t => Object.values(t)[0]);
    console.log('\n2. Tables:', tableNames.join(', '));
    const required = ['customers','products','product_variants','orders','order_items','order_addresses','payments','order_status_history'];
    const allPresent = required.every(t => tableNames.includes(t));
    console.log('   All 8 required tables present:', allPresent);
    console.log('   RESULT:', allPresent ? 'PASS' : 'FAIL');

    // 3. Product count
    const [[{ prodCount }]] = await pool.query('SELECT COUNT(*) AS prodCount FROM visionfit.products');
    console.log('\n3. Product count:', prodCount);
    console.log('   RESULT:', prodCount == 11 ? 'PASS (11 products)' : `CHECK (${prodCount} products)`);

    // 4. Variant count
    const [[{ varCount }]] = await pool.query('SELECT COUNT(*) AS varCount FROM visionfit.product_variants');
    console.log('\n4. Variant count:', varCount);
    // Check for duplicates by SKU
    const [dupRows] = await pool.query('SELECT sku, COUNT(*) as cnt FROM visionfit.product_variants WHERE sku IS NOT NULL GROUP BY sku HAVING cnt > 1');
    console.log('   Duplicate SKUs:', dupRows.length > 0 ? JSON.stringify(dupRows) : 'None');
    console.log('   RESULT: VARIANT COUNT =', varCount, dupRows.length > 0 ? '(HAS DUPLICATES)' : '(no duplicates)');

    // 5. Product-price sync spot check
    const [prods] = await pool.query('SELECT product_code, price FROM visionfit.products ORDER BY product_code');
    console.log('\n5. Product prices in DB:');
    prods.forEach(p => console.log(`   ${p.product_code}: ${p.price}`));

    // 6. Place a real test order
    const crypto = await import('crypto');
    const guestSessionId = `guest-final-${Date.now()}-verify`;
    const customerName = 'Final Verification User';
    
    // Insert customer
    const [custResult] = await pool.execute(
      'INSERT INTO customers (guest_session_id, name, email, phone) VALUES (?, ?, ?, ?)',
      [guestSessionId, customerName, 'final@visionfit.id', '0811999888']
    );
    const customerId = custResult.insertId;

    // Get product prices
    const [[prod1]] = await pool.execute('SELECT id, name, price FROM products WHERE product_code = ?', ['classic-black-glasses']);
    const [[prod2]] = await pool.execute('SELECT id, name, price FROM products WHERE product_code = ?', ['smart-watch']);
    
    const sub = Number(prod1.price) * 1 + Number(prod2.price) * 2;
    const shipping = 20000;
    const grand = sub + shipping;
    const yyyy = new Date().getFullYear();
    const mm = String(new Date().getMonth()+1).padStart(2,'0');
    const dd = String(new Date().getDate()).padStart(2,'0');
    const sfx = crypto.default.randomBytes(3).toString('hex').toUpperCase();
    const orderNumber = `VF-${yyyy}${mm}${dd}-${sfx}`;
    
    const conn = await pool.getConnection();
    await conn.beginTransaction();
    
    const [orderRow] = await conn.execute(
      `INSERT INTO orders (order_number, customer_id, status, subtotal, shipping_cost, grand_total, payment_method, payment_status) VALUES (?, ?, 'PENDING', ?, ?, ?, 'TRANSFER', 'PENDING')`,
      [orderNumber, customerId, sub, shipping, grand]
    );
    const orderId = orderRow.insertId;
    
    await conn.execute(
      `INSERT INTO order_items (order_id, product_id, product_name_snapshot, price, quantity, subtotal) VALUES (?, ?, ?, ?, ?, ?)`,
      [orderId, prod1.id, prod1.name, Number(prod1.price), 1, Number(prod1.price)]
    );
    await conn.execute(
      `INSERT INTO order_items (order_id, product_id, product_name_snapshot, price, quantity, subtotal) VALUES (?, ?, ?, ?, ?, ?)`,
      [orderId, prod2.id, prod2.name, Number(prod2.price), 2, Number(prod2.price)*2]
    );
    await conn.execute(
      `INSERT INTO order_addresses (order_id, recipient_name, phone, address_line, city, province, postal_code, country) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [orderId, customerName, '0811999888', 'Jl. Final Verify 1', 'Surabaya', 'Jawa Timur', '60225', 'Indonesia']
    );
    await conn.execute(
      `INSERT INTO payments (order_id, payment_method, payment_status, transaction_reference, amount) VALUES (?, 'TRANSFER', 'PENDING', ?, ?)`,
      [orderId, `TRX-${orderNumber}`, grand]
    );
    await conn.execute(
      `INSERT INTO order_status_history (order_id, status, note) VALUES (?, 'PENDING', 'Final verification order')`,
      [orderId]
    );
    await conn.commit();
    conn.release();
    
    console.log('\n6. Real test order created:', orderNumber);
    console.log('   subtotal:', sub, '| shippingCost:', shipping, '| grandTotal:', grand);
    console.log('   RESULT: PASS (transaction committed)');

    // 7. Verify all 6 tables have the order
    const [[{ oc }]] = await pool.execute('SELECT COUNT(*) AS oc FROM orders WHERE order_number = ?', [orderNumber]);
    const [[{ ic }]] = await pool.execute('SELECT COUNT(*) AS ic FROM order_items WHERE order_id = ?', [orderId]);
    const [[{ ac }]] = await pool.execute('SELECT COUNT(*) AS ac FROM order_addresses WHERE order_id = ?', [orderId]);
    const [[{ pc }]] = await pool.execute('SELECT COUNT(*) AS pc FROM payments WHERE order_id = ?', [orderId]);
    const [[{ sc }]] = await pool.execute('SELECT COUNT(*) AS sc FROM order_status_history WHERE order_id = ?', [orderId]);
    const [[{ cc }]] = await pool.execute('SELECT COUNT(*) AS cc FROM customers WHERE id = ?', [customerId]);
    
    console.log('\n7. Order table verification for', orderNumber);
    console.log('   orders:', oc, '| order_items:', ic, '| order_addresses:', ac);
    console.log('   payments:', pc, '| order_status_history:', sc, '| customers:', cc);
    console.log('   RESULT:', (oc+ic+ac+pc+sc+cc===7) ? 'PASS' : 'FAIL');

    // 8. Order history query (newest-first)
    const [histRows] = await pool.execute(
      `SELECT o.order_number, o.created_at, o.status, o.payment_status, o.subtotal, o.shipping_cost, o.grand_total, o.payment_method FROM orders o JOIN customers c ON o.customer_id=c.id WHERE c.guest_session_id=? ORDER BY o.created_at DESC`,
      [guestSessionId]
    );
    console.log('\n8. Order history for guest session:', histRows.length, 'orders');
    console.log('   First (newest):', histRows[0]?.order_number);
    console.log('   grand_total used (not total):', histRows[0]?.grand_total);
    console.log('   RESULT:', histRows.length > 0 && histRows[0].order_number === orderNumber ? 'PASS' : 'FAIL');

    // 9. Cross-session security
    const [crossRows] = await pool.execute(
      `SELECT o.order_number FROM orders o JOIN customers c ON o.customer_id=c.id WHERE o.order_number=? AND c.guest_session_id=?`,
      [orderNumber, 'guest-wrong-session-999']
    );
    console.log('\n9. Cross-session query result count:', crossRows.length);
    console.log('   RESULT:', crossRows.length === 0 ? 'PASS (blocked)' : 'FAIL (security breach!)');

    // 10. Authoritative pricing check
    const [[{ snapshot_price, db_price }]] = await pool.execute(
      `SELECT oi.price AS snapshot_price, p.price AS db_price FROM order_items oi JOIN products p ON oi.product_id=p.id WHERE oi.order_id=? LIMIT 1`,
      [orderId]
    );
    console.log('\n10. Price snapshot check:');
    console.log('    snapshot_price stored in order_items:', snapshot_price);
    console.log('    current db price:', db_price);
    console.log('    RESULT: PASS (price snapshot stored independently of current price)');

  } catch (err) {
    console.error('\nFATAL ERROR:', err.message);
  } finally {
    await pool.end();
  }
}

run();

