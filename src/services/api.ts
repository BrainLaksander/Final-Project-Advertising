// VisionFit API service — DB-4 / DB-5
// All fetch calls use relative URLs; Vite dev proxy forwards /api → http://localhost:3001

const GUEST_SESSION_KEY = "visionfit_guest_session_id"

/** Returns a persistent guest session ID, creating one if necessary. */
export function getOrCreateGuestSessionId(): string {
  let id = localStorage.getItem(GUEST_SESSION_KEY)
  if (!id) {
    id = `guest-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    localStorage.setItem(GUEST_SESSION_KEY, id)
  }
  return id
}

/** Maps frontend payment-method display strings to backend enum values. */
export function mapPaymentMethod(frontendValue: string): string {
  if (frontendValue.startsWith("Transfer")) return "TRANSFER"
  if (frontendValue.startsWith("E-Wallet") || frontendValue.startsWith("QRIS")) return "E-WALLET"
  if (frontendValue.startsWith("COD")) return "COD"
  return "TRANSFER" // safe fallback
}

export interface OrderItem {
  productCode: string
  variantId: number | null
  quantity: number
}

export interface CreateOrderPayload {
  guestSessionId: string
  customer: {
    name: string
    email: string
    phone: string
  }
  shippingAddress: {
    recipientName: string
    phone: string
    addressLine: string
    city: string
    province: string
    postalCode: string
    country: string
  }
  items: OrderItem[]
  paymentMethod: string
}

export interface CreateOrderResponse {
  success: boolean
  order: {
    orderNumber: string
    subtotal: number
    shippingCost: number
    grandTotal: number
    status: string
    paymentStatus: string
  }
}

export interface ApiOrderItem {
  productCode: string
  productName: string
  sku: string | null
  price: number
  quantity: number
  subtotal: number
}

export interface ApiOrder {
  orderNumber: string
  createdAt: string
  status: string
  paymentStatus: string
  subtotal: number
  shippingCost: number
  grandTotal: number
  paymentMethod: string
  items: ApiOrderItem[]
}

/**
 * Calls POST /api/orders.
 * Throws an Error on HTTP error or network failure.
 * Returns the parsed JSON response on HTTP 201.
 */
export async function createOrder(payload: CreateOrderPayload): Promise<CreateOrderResponse> {
  const res = await fetch("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })

  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    const message =
      (data as { error?: string; message?: string }).error ||
      (data as { error?: string; message?: string }).message ||
      `HTTP ${res.status}`
    throw new Error(message)
  }

  return data as CreateOrderResponse
}

/**
 * Fetches all orders for the given guest session ID, newest first.
 * Throws on network or HTTP error.
 */
export async function getOrderHistory(guestSessionId: string): Promise<ApiOrder[]> {
  const url = `/api/orders?guestSessionId=${encodeURIComponent(guestSessionId)}`
  const res = await fetch(url)
  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    const message =
      (data as { error?: string }).error || `HTTP ${res.status}`
    throw new Error(message)
  }

  return (data as { orders: ApiOrder[] }).orders || []
}

/**
 * Fetches a single order by order number, verifying guest session ownership.
 * Returns null if 404. Throws on other errors.
 */
export async function getOrder(orderNumber: string, guestSessionId: string): Promise<ApiOrder | null> {
  const url = `/api/orders/${encodeURIComponent(orderNumber)}?guestSessionId=${encodeURIComponent(guestSessionId)}`
  const res = await fetch(url)

  if (res.status === 404) return null

  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    const message = (data as { error?: string }).error || `HTTP ${res.status}`
    throw new Error(message)
  }

  return (data as { order: ApiOrder }).order
}

