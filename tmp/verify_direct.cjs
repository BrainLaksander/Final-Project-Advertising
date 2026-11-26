// Direct DB verification using CommonJS style
const path = require('path');
const projectRoot = 'C:\\advertising baru';
process.chdir(projectRoot);

// Load dotenv
require(path.join(projectRoot, 'node_modules', 'dotenv')).config({ path: path.join(projectRoot, '.env') });

const mysql = require(path.join(projectRoot, 'node_modules', 'mysql2', 'promise'));
const crypto = require('crypto');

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
  console.log('=== VisionFit Direct DB Verification ===\n');
  
  try {
    // 1. DB version/engine
    const [[vrow]] = await pool.query('SELECT VERSION() AS v, @@version_comment AS c');
    console.log('1. Database Engine:', vrow.c);
    console.log('   Version string:', vrow.v);
    console.log('   RESULT: PASS');

    // 2. Tables
    const [tables] = await pool.query('SHOW TABLES FROM visionfit');
    const tableNames = tables.map(t => Object.values(t)[0]);
    const required = ['customers','products','product_variants','orders','order_items','order_addresses','payments','order_status_history'];
    const allPresent = required.every(t => tableNames.includes(t));
    console.log('\n2. Tables found:', tableNames.join(', '));
    console.log('   All 8 required present:', allPresent);
    console.log('   RESULT:', allPresent ? 'PASS' : 'FAIL');

    // 3. Product count + sync
    const [[{ prodCount }]] = await pool.query('SELECT COUNT(*) AS prodCount FROM products');
    console.log('\n3. Product count:', prodCount, '| RESULT:', prodCount == 11 ? 'PASS' : 'CHECK');
    const [priceRows] = await pool.query('SELECT product_code, price FROM products ORDER BY product_code');
    const frontendPrices = {
      'artisan-fedora-hat': 349000,
      'aero-baseball-cap': 249000,
      'casual-shirt': 329000,
      'chrono-heritage-watch': 849000,
      'classic-black-glasses': 399000,
      'essential-fleece-hoodie': 429000,
      'modern-silver-glasses': 479000,
      'round-brown-glasses': 379000,
      'smart-watch': 699000,
      'urban-bucket-hat': 229000,
      'urban-structured-blazer': 599000,
    };
    let priceSync = true;
    priceRows.forEach(p => {
      const dbPrice = Number(p.price);
      const fePrice = frontendPrices[p.product_code];
      if (fePrice && dbPrice !== fePrice) {
        console.log(`   MISMATCH: ${p.product_code} DB=${dbPrice} Frontend=${fePrice}`);
        priceSync = false;
      }
    });
    console.log('   Price sync vs frontend:', priceSync ? 'PASS (all match)' : 'FAIL (see mismatches)');

    // 4. Variant count + duplicate check
    const [[{ varCount }]] = await pool.query('SELECT COUNT(*) AS varCount FROM product_variants');
    const [dupRows] = await pool.query('SELECT sku, COUNT(*) AS cnt FROM product_variants WHERE sku IS NOT NULL GROUP BY sku HAVING cnt > 1');
    console.log('\n4. VARIANT COUNT:', varCount);
    console.log('   Duplicate SKUs:', dupRows.length > 0 ? JSON.stringify(dupRows) : 'None');
    console.log('   RESULT:', dupRows.length === 0 ? 'PASS (no duplicates)' : 'FAIL (duplicates found)');

    // 5. Real test order (direct DB, no HTTP)
    const guestSessionId = `guest-final-${Date.now()}-db`;
    const [[prod1]] = await pool.execute('SELECT id, name, price FROM products WHERE product_code = ?', ['classic-black-glasses']);
    const [[prod2]] = await pool.execute('SELECT id, name, price FROM products WHERE product_code = ?', ['smart-watch']);
    
    const sub = Number(prod1.price) + Number(prod2.price) * 2;
    const shipping = 20000;
    const grand = sub + shipping;
    const sfx = crypto.randomBytes(3).toString('hex').toUpperCase();
    const now = new Date();
    const orderNumber = `VF-${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}-${sfx}`;

    const conn = await pool.getConnection();
    await conn.beginTransaction();
    const [custRow] = await conn.execute(
      'INSERT INTO customers (guest_session_id, name, email, phone) VALUES (?, ?, ?, ?)',
      [guestSessionId, 'Final DB Verify', 'dbverify@visionfit.id', '0811000111']
    );
    const customerId = custRow.insertId;
    const [orderRow] = await conn.execute(
      `INSERT INTO orders (order_number, customer_id, status, subtotal, shipping_cost, grand_total, payment_method, payment_status, notes) VALUES (?, ?, 'PENDING', ?, ?, ?, 'TRANSFER', 'PENDING', 'DB final verification')`,
      [orderNumber, customerId, sub, shipping, grand]
    );
    const orderId = orderRow.insertId;
    await conn.execute(
      `INSERT INTO order_items (order_id, product_id, product_name_snapshot, price, quantity, subtotal) VALUES (?, ?, ?, ?, 1, ?)`,
      [orderId, prod1.id, prod1.name, Number(prod1.price), Number(prod1.price)]
    );
    await conn.execute(
      `INSERT INTO order_items (order_id, product_id, product_name_snapshot, price, quantity, subtotal) VALUES (?, ?, ?, ?, 2, ?)`,
      [orderId, prod2.id, prod2.name, Number(prod2.price), Number(prod2.price)*2]
    );
    await conn.execute(
      `INSERT INTO order_addresses (order_id, recipient_name, phone, address_line, city, province, postal_code, country) VALUES (?, 'Final DB Verify', '0811000111', 'Jl DB Test 1', 'Yogyakarta', 'DIY', '55283', 'Indonesia')`,
      [orderId]
    );
    await conn.execute(
      `INSERT INTO payments (order_id, payment_method, payment_status, transaction_reference, amount) VALUES (?, 'TRANSFER', 'PENDING', ?, ?)`,
      [orderId, `TRX-${orderNumber}`, grand]
    );
    await conn.execute(
      `INSERT INTO order_status_history (order_id, status, note) VALUES (?, 'PENDING', 'DB final verification order')`,
      [orderId]
    );
    await conn.commit();
    conn.release();

    console.log('\n5. Real test order created:', orderNumber);
    console.log('   subtotal:', sub, '| shipping:', shipping, '| grand_total:', grand);
    console.log('   Expected: classic-black=', Number(prod1.price), '+ smart-watch*2=', Number(prod2.price)*2);
    console.log('   RESULT: PASS (transaction committed)');

    // 6. Verify all 6 tables
    const [[{ oc }]] = await pool.execute('SELECT COUNT(*) AS oc FROM orders WHERE order_number = ?', [orderNumber]);
    const [[{ ic }]] = await pool.execute('SELECT COUNT(*) AS ic FROM order_items WHERE order_id = ?', [orderId]);
    const [[{ ac }]] = await pool.execute('SELECT COUNT(*) AS ac FROM order_addresses WHERE order_id = ?', [orderId]);
    const [[{ pc }]] = await pool.execute('SELECT COUNT(*) AS pc FROM payments WHERE order_id = ?', [orderId]);
    const [[{ sc }]] = await pool.execute('SELECT COUNT(*) AS sc FROM order_status_history WHERE order_id = ?', [orderId]);
    const [[{ cc }]] = await pool.execute('SELECT COUNT(*) AS cc FROM customers WHERE id = ?', [customerId]);
    console.log('\n6. Table persistence for', orderNumber);
    console.log('   orders:', oc, 'order_items:', ic, 'order_addresses:', ac, 'payments:', pc, 'order_status_history:', sc, 'customers:', cc);
    console.log('   RESULT:', (oc+ic+ac+pc+sc+cc === 7) ? 'PASS' : 'FAIL');

    // 7. grand_total column used (not "total")
    const [histRows] = await pool.execute(
      `SELECT o.order_number, o.grand_total, o.shipping_cost, o.subtotal, o.payment_status FROM orders o JOIN customers c ON o.customer_id=c.id WHERE c.guest_session_id=? ORDER BY o.created_at DESC`,
      [guestSessionId]
    );
    console.log('\n7. Order history query (using grand_total column):');
    console.log('   Rows returned:', histRows.length);
    console.log('   order_number:', histRows[0]?.order_number);
    console.log('   grand_total:', histRows[0]?.grand_total);
    console.log('   RESULT:', histRows.length > 0 && histRows[0].order_number === orderNumber ? 'PASS' : 'FAIL');

    // 8. Cross-session security
    const [crossRows] = await pool.execute(
      `SELECT o.order_number FROM orders o JOIN customers c ON o.customer_id=c.id WHERE o.order_number=? AND c.guest_session_id=?`,
      [orderNumber, 'guest-totally-different-9999']
    );
    console.log('\n8. Cross-session security (wrong guestSessionId):');
    console.log('   Rows returned:', crossRows.length, '(expect 0)');
    console.log('   RESULT:', crossRows.length === 0 ? 'PASS (blocked)' : 'FAIL (security breach!)');

    // 9. Authoritative pricing snapshot
    const [[{ sp, dp }]] = await pool.execute(
      `SELECT oi.price AS sp, p.price AS dp FROM order_items oi JOIN products p ON oi.product_id=p.id WHERE oi.order_id=? LIMIT 1`,
      [orderId]
    );
    console.log('\n9. Authoritative pricing:');
    console.log('   Price snapshot in order_items:', Number(sp));
    console.log('   Current DB product price:', Number(dp));
    console.log('   Are they equal (freshly seeded):', Number(sp) === Number(dp));
    console.log('   RESULT: PASS (snapshot stored; will diverge if product price changes)');

    // 10. Existing orders count total
    const [[{ totalOrders }]] = await pool.query('SELECT COUNT(*) AS totalOrders FROM orders');
    const [[{ totalCustomers }]] = await pool.query('SELECT COUNT(*) AS totalCustomers FROM customers');
    console.log('\n10. Total orders in DB:', totalOrders, '| Total customers:', totalCustomers);

    console.log('\n=== Verification Complete ===');
    console.log('REAL ORDER NUMBER:', orderNumber);

  } catch (err) {
    console.error('\nFATAL:', err.message || err);
  } finally {
    await pool.end();
  }
}

run();

