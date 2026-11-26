import { Router, Request, Response } from "express";
import crypto from "crypto";
import { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import pool from "../database.js";

const router = Router();

const SUPPORTED_PAYMENT_METHODS = [
  "TRANSFER",
  "E-WALLET",
  "COD",
  "QRIS",
  "TRANSFER BANK (VIRTUAL ACCOUNT)",
  "E-WALLET / QRIS",
  "COD (BAYAR DI TEMPAT)",
];

const SHIPPING_COST = 20000;

function generateOrderNumber(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const randomSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `VF-${yyyy}${mm}${dd}-${randomSuffix}`;
}

interface OrderItemInput {
  productCode: string;
  variantId?: number | null;
  quantity: number;
}

interface OrderRequestPayload {
  guestSessionId?: string | null;
  customer?: {
    name?: string;
    email?: string | null;
    phone?: string | null;
  };
  shippingAddress?: {
    recipientName?: string;
    phone?: string;
    addressLine?: string;
    city?: string;
    province?: string | null;
    postalCode?: string;
    country?: string | null;
  };
  items?: OrderItemInput[];
  paymentMethod?: string;
  notes?: string | null;
}

interface ProductRow extends RowDataPacket {
  id: number;
  product_code: string;
  name: string;
  price: string | number;
  active: number | boolean;
}

interface VariantRow extends RowDataPacket {
  id: number;
  product_id: number;
  sku: string | null;
  color: string | null;
  size: string | null;
  stock: number;
  price_override: string | number | null;
}

interface CustomerRow extends RowDataPacket {
  id: number;
}

router.post("/", async (req: Request, res: Response) => {
  const payload: OrderRequestPayload = req.body || {};

  // 1. Input Validation
  if (!payload.items || !Array.isArray(payload.items) || payload.items.length === 0) {
    return res.status(400).json({
      success: false,
      error: "Items array is required and must not be empty",
    });
  }

  for (const item of payload.items) {
    if (!item.productCode || typeof item.productCode !== "string" || item.productCode.trim() === "") {
      return res.status(400).json({
        success: false,
        error: "Each item must have a valid non-empty productCode",
      });
    }

    if (typeof item.quantity !== "number" || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      return res.status(400).json({
        success: false,
        error: `Invalid quantity for item ${item.productCode}. Must be an integer greater than 0`,
      });
    }
  }

  if (!payload.customer || typeof payload.customer.name !== "string" || payload.customer.name.trim() === "") {
    return res.status(400).json({
      success: false,
      error: "Customer name is required",
    });
  }

  const shipping = payload.shippingAddress;
  if (
    !shipping ||
    typeof shipping.recipientName !== "string" || shipping.recipientName.trim() === "" ||
    typeof shipping.phone !== "string" || shipping.phone.trim() === "" ||
    typeof shipping.addressLine !== "string" || shipping.addressLine.trim() === "" ||
    typeof shipping.city !== "string" || shipping.city.trim() === "" ||
    typeof shipping.postalCode !== "string" || shipping.postalCode.trim() === ""
  ) {
    return res.status(400).json({
      success: false,
      error: "Missing required shipping address fields (recipientName, phone, addressLine, city, postalCode)",
    });
  }

  const rawPaymentMethod = (payload.paymentMethod || "").trim();
  const normalizedPayment = rawPaymentMethod.toUpperCase();
  const isPaymentSupported = SUPPORTED_PAYMENT_METHODS.some(
    (method) => method === normalizedPayment || method === rawPaymentMethod
  );

  if (!isPaymentSupported) {
    return res.status(400).json({
      success: false,
      error: `Unsupported payment method: ${rawPaymentMethod}`,
    });
  }

  // 2. MySQL Database Transaction
  let connection: PoolConnection | null = null;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    // A. Validate products and calculate authoritative pricing
    let calculatedSubtotal = 0;
    const validatedItems: Array<{
      productId: number;
      productCode: string;
      productName: string;
      variantId: number | null;
      skuSnapshot: string | null;
      unitPrice: number;
      quantity: number;
      subtotal: number;
    }> = [];

    for (const item of payload.items) {
      const [productRows] = await connection.execute<ProductRow[]>(
        "SELECT id, product_code, name, price, active FROM products WHERE product_code = ? LIMIT 1",
        [item.productCode]
      );

      if (!productRows || productRows.length === 0) {
        throw {
          status: 404,
          message: `Product not found: ${item.productCode}`,
        };
      }

      const product = productRows[0];
      if (!product.active) {
        throw {
          status: 400,
          message: `Product is not active for purchase: ${item.productCode}`,
        };
      }

      let unitPrice = Number(product.price);
      let skuSnapshot: string | null = null;
      let variantId: number | null = null;

      if (item.variantId !== undefined && item.variantId !== null) {
        const [variantRows] = await connection.execute<VariantRow[]>(
          "SELECT id, product_id, sku, color, size, stock, price_override FROM product_variants WHERE id = ? LIMIT 1",
          [item.variantId]
        );

        if (!variantRows || variantRows.length === 0) {
          throw {
            status: 400,
            message: `Variant ID ${item.variantId} not found`,
          };
        }

        const variant = variantRows[0];
        if (Number(variant.product_id) !== Number(product.id)) {
          throw {
            status: 400,
            message: `Variant ID ${item.variantId} does not belong to product ${item.productCode}`,
          };
        }

        if (variant.stock < item.quantity) {
          throw {
            status: 400,
            message: `Insufficient stock for SKU ${variant.sku || item.variantId}. Available: ${variant.stock}`,
          };
        }

        variantId = variant.id;
        skuSnapshot = variant.sku;
        if (variant.price_override !== null && variant.price_override !== undefined) {
          unitPrice = Number(variant.price_override);
        }
      }

      const itemSubtotal = unitPrice * item.quantity;
      calculatedSubtotal += itemSubtotal;

      validatedItems.push({
        productId: product.id,
        productCode: product.product_code,
        productName: product.name,
        variantId,
        skuSnapshot,
        unitPrice,
        quantity: item.quantity,
        subtotal: itemSubtotal,
      });
    }

    const shippingCost = SHIPPING_COST;
    const grandTotal = calculatedSubtotal + shippingCost;
    const orderNumber = generateOrderNumber();

    // B. Customer handling
    let customerId: number | null = null;
    const guestSessionId = payload.guestSessionId ? payload.guestSessionId.trim() : null;
    const customerName = payload.customer.name.trim();
    const customerEmail = payload.customer.email ? payload.customer.email.trim() : null;
    const customerPhone = payload.customer.phone ? payload.customer.phone.trim() : null;

    if (guestSessionId) {
      const [existingCust] = await connection.execute<CustomerRow[]>(
        "SELECT id FROM customers WHERE guest_session_id = ? LIMIT 1",
        [guestSessionId]
      );

      if (existingCust && existingCust.length > 0) {
        customerId = existingCust[0].id;
        await connection.execute(
          "UPDATE customers SET name = ?, email = ?, phone = ? WHERE id = ?",
          [customerName, customerEmail, customerPhone, customerId]
        );
      } else {
        const [insertCust] = await connection.execute<ResultSetHeader>(
          "INSERT INTO customers (guest_session_id, name, email, phone) VALUES (?, ?, ?, ?)",
          [guestSessionId, customerName, customerEmail, customerPhone]
        );
        customerId = insertCust.insertId;
      }
    } else {
      const [insertCust] = await connection.execute<ResultSetHeader>(
        "INSERT INTO customers (guest_session_id, name, email, phone) VALUES (NULL, ?, ?, ?)",
        [customerName, customerEmail, customerPhone]
      );
      customerId = insertCust.insertId;
    }

    // C. Insert Order
    const [orderInsert] = await connection.execute<ResultSetHeader>(
      `INSERT INTO orders (
        order_number, customer_id, status, subtotal, shipping_cost, grand_total, payment_method, payment_status, notes
      ) VALUES (?, ?, 'PENDING', ?, ?, ?, ?, 'PENDING', ?)`,
      [
        orderNumber,
        customerId,
        calculatedSubtotal,
        shippingCost,
        grandTotal,
        rawPaymentMethod,
        payload.notes || null,
      ]
    );
    const orderId = orderInsert.insertId;

    // D. Insert Order Items
    for (const vItem of validatedItems) {
      await connection.execute(
        `INSERT INTO order_items (
          order_id, product_id, product_variant_id, product_name_snapshot, sku_snapshot, price, quantity, subtotal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          vItem.productId,
          vItem.variantId,
          vItem.productName,
          vItem.skuSnapshot,
          vItem.unitPrice,
          vItem.quantity,
          vItem.subtotal,
        ]
      );
    }

    // E. Insert Shipping Address
    await connection.execute(
      `INSERT INTO order_addresses (
        order_id, recipient_name, phone, address_line, city, province, postal_code, country
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        shipping.recipientName.trim(),
        shipping.phone.trim(),
        shipping.addressLine.trim(),
        shipping.city.trim(),
        shipping.province ? shipping.province.trim() : null,
        shipping.postalCode.trim(),
        shipping.country ? shipping.country.trim() : "Indonesia",
      ]
    );

    // F. Insert Payment
    const transactionRef = `TRX-${orderNumber}`;
    await connection.execute(
      `INSERT INTO payments (
        order_id, payment_method, payment_status, transaction_reference, amount
      ) VALUES (?, ?, 'PENDING', ?, ?)`,
      [orderId, rawPaymentMethod, transactionRef, grandTotal]
    );

    // G. Insert Order Status History
    await connection.execute(
      `INSERT INTO order_status_history (
        order_id, status, note
      ) VALUES (?, 'PENDING', 'Pesanan dibuat (menunggu pembayaran)')`,
      [orderId]
    );

    // Commit Transaction
    await connection.commit();

    return res.status(201).json({
      success: true,
      order: {
        orderNumber,
        status: "PENDING",
        paymentStatus: "PENDING",
        subtotal: calculatedSubtotal,
        shippingCost,
        grandTotal,
        items: validatedItems.map((item) => ({
          productCode: item.productCode,
          productName: item.productName,
          sku: item.skuSnapshot,
          price: item.unitPrice,
          quantity: item.quantity,
          subtotal: itemSubtotalOr(item.subtotal),
        })),
      },
    });
  } catch (err: any) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        console.error("Rollback failed:", rollbackErr);
      }
    }

    if (err && typeof err.status === "number") {
      return res.status(err.status).json({
        success: false,
        error: err.message,
      });
    }

    console.error("Order creation transaction error:", err);
    return res.status(500).json({
      success: false,
      error: "Order creation failed",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

function itemSubtotalOr(subtotal: number): number {
  return subtotal;
}

// ---------------------------------------------------------------------------
// GET /api/orders?guestSessionId=...
// Returns all orders for a guest session, newest first.
// ---------------------------------------------------------------------------
interface OrderHistoryRow extends RowDataPacket {
  order_number: string;
  created_at: string;
  status: string;
  payment_status: string;
  subtotal: string | number;
  shipping_cost: string | number;
  grand_total: string | number;
  payment_method: string;
}

interface OrderItemRow extends RowDataPacket {
  product_code: string;
  product_name_snapshot: string;
  sku_snapshot: string | null;
  price: string | number;
  quantity: number;
  subtotal: string | number;
}

router.get("/", async (req: Request, res: Response) => {
  const guestSessionId =
    typeof req.query.guestSessionId === "string" ? req.query.guestSessionId.trim() : null;

  if (!guestSessionId) {
    return res.status(400).json({ success: false, error: "guestSessionId query param is required" });
  }

  try {
    // Fetch orders for this guest session, newest first
    const [orders] = await pool.execute<OrderHistoryRow[]>(
      `SELECT o.order_number, o.created_at, o.status, o.payment_status,
              o.subtotal, o.shipping_cost, o.grand_total, o.payment_method
       FROM orders o
       JOIN customers c ON o.customer_id = c.id
       WHERE c.guest_session_id = ?
       ORDER BY o.created_at DESC`,
      [guestSessionId]
    );

    // For each order, fetch its items
    const result = await Promise.all(
      orders.map(async (order) => {
        const [items] = await pool.execute<OrderItemRow[]>(
          `SELECT p.product_code, oi.product_name_snapshot, oi.sku_snapshot,
                  oi.price, oi.quantity, oi.subtotal
           FROM order_items oi
           JOIN products p ON oi.product_id = p.id
           WHERE oi.order_id = (SELECT id FROM orders WHERE order_number = ? LIMIT 1)`,
          [order.order_number]
        );

        return {
          orderNumber: order.order_number,
          createdAt: order.created_at,
          status: order.status,
          paymentStatus: order.payment_status,
          subtotal: Number(order.subtotal),
          shippingCost: Number(order.shipping_cost),
          grandTotal: Number(order.grand_total),
          paymentMethod: order.payment_method,
          items: items.map((item) => ({
            productCode: item.product_code,
            productName: item.product_name_snapshot,
            sku: item.sku_snapshot,
            price: Number(item.price),
            quantity: item.quantity,
            subtotal: Number(item.subtotal),
          })),
        };
      })
    );

    return res.json({ success: true, orders: result });
  } catch (err) {
    console.error("Order history fetch error:", err);
    return res.status(500).json({ success: false, error: "Failed to fetch order history" });
  }
});

// ---------------------------------------------------------------------------
// GET /api/orders/:orderNumber?guestSessionId=...
// Returns a single order. Verifies ownership; returns 404 if not owned.
// ---------------------------------------------------------------------------
router.get("/:orderNumber", async (req: Request, res: Response) => {
  const { orderNumber } = req.params;
  const guestSessionId =
    typeof req.query.guestSessionId === "string" ? req.query.guestSessionId.trim() : null;

  if (!guestSessionId) {
    return res.status(400).json({ success: false, error: "guestSessionId query param is required" });
  }

  if (!orderNumber || typeof orderNumber !== "string") {
    return res.status(400).json({ success: false, error: "orderNumber is required" });
  }

  try {
    const [orders] = await pool.execute<OrderHistoryRow[]>(
      `SELECT o.order_number, o.created_at, o.status, o.payment_status,
              o.subtotal, o.shipping_cost, o.grand_total, o.payment_method
       FROM orders o
       JOIN customers c ON o.customer_id = c.id
       WHERE o.order_number = ? AND c.guest_session_id = ?
       LIMIT 1`,
      [orderNumber, guestSessionId]
    );

    if (!orders || orders.length === 0) {
      return res.status(404).json({ success: false, error: "Order not found" });
    }

    const order = orders[0];
    const [items] = await pool.execute<OrderItemRow[]>(
      `SELECT p.product_code, oi.product_name_snapshot, oi.sku_snapshot,
              oi.price, oi.quantity, oi.subtotal
       FROM order_items oi
       JOIN products p ON oi.product_id = p.id
       WHERE oi.order_id = (SELECT id FROM orders WHERE order_number = ? LIMIT 1)`,
      [orderNumber]
    );

    return res.json({
      success: true,
      order: {
        orderNumber: order.order_number,
        createdAt: order.created_at,
        status: order.status,
        paymentStatus: order.payment_status,
        subtotal: Number(order.subtotal),
        shippingCost: Number(order.shipping_cost),
        grandTotal: Number(order.grand_total),
        paymentMethod: order.payment_method,
        items: items.map((item) => ({
          productCode: item.product_code,
          productName: item.product_name_snapshot,
          sku: item.sku_snapshot,
          price: Number(item.price),
          quantity: item.quantity,
          subtotal: Number(item.subtotal),
        })),
      },
    });
  } catch (err) {
    console.error("Single order fetch error:", err);
    return res.status(500).json({ success: false, error: "Failed to fetch order" });
  }
});

export default router;

