# VisionFit – Database ERD

```mermaid
erDiagram
    products {
        BIGINT id PK
        VARCHAR product_code UK
        VARCHAR name
        TEXT description
        VARCHAR category
        DECIMAL price
        VARCHAR image_url
        BOOLEAN ar_supported
        VARCHAR ar_type
        BOOLEAN active
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }

    product_variants {
        BIGINT id PK
        BIGINT product_id FK
        VARCHAR sku UK
        VARCHAR color
        VARCHAR size
        INT stock
        DECIMAL price_override
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }

    customers {
        BIGINT id PK
        VARCHAR guest_session_id
        VARCHAR name
        VARCHAR email
        VARCHAR phone
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }

    orders {
        BIGINT id PK
        VARCHAR order_number UK
        BIGINT customer_id FK
        VARCHAR status
        DECIMAL subtotal
        DECIMAL shipping_cost
        DECIMAL grand_total
        VARCHAR payment_method
        VARCHAR payment_status
        TEXT notes
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }

    order_items {
        BIGINT id PK
        BIGINT order_id FK
        BIGINT product_id FK
        BIGINT product_variant_id FK
        VARCHAR product_name_snapshot
        VARCHAR sku_snapshot
        DECIMAL price
        INT quantity
        DECIMAL subtotal
        TIMESTAMP created_at
    }

    order_addresses {
        BIGINT id PK
        BIGINT order_id FK
        VARCHAR recipient_name
        VARCHAR phone
        TEXT address_line
        VARCHAR city
        VARCHAR province
        VARCHAR postal_code
        VARCHAR country
        TIMESTAMP created_at
    }

    payments {
        BIGINT id PK
        BIGINT order_id FK
        VARCHAR payment_method
        VARCHAR payment_status
        VARCHAR transaction_reference
        DECIMAL amount
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }

    order_status_history {
        BIGINT id PK
        BIGINT order_id FK
        VARCHAR status
        VARCHAR note
        TIMESTAMP created_at
    }

    products ||--o{ product_variants : "has variants"
    customers ||--o{ orders : "places"
    orders ||--|{ order_items : "contains"
    orders ||--|| order_addresses : "ships to"
    orders ||--|{ payments : "paid via"
    orders ||--|{ order_status_history : "tracked by"
    products ||--o{ order_items : "referenced in"
    product_variants ||--o{ order_items : "optionally referenced in"
```

## Foreign Key Summary

| FK | From → To | On Delete |
|----|-----------|-----------|
| `fk_variants_product` | `product_variants.product_id` → `products.id` | CASCADE |
| `fk_orders_customer` | `orders.customer_id` → `customers.id` | SET NULL |
| `fk_order_items_order` | `order_items.order_id` → `orders.id` | CASCADE |
| `fk_order_items_product` | `order_items.product_id` → `products.id` | RESTRICT |
| `fk_order_items_variant` | `order_items.product_variant_id` → `product_variants.id` | SET NULL |
| `fk_order_addresses_order` | `order_addresses.order_id` → `orders.id` | CASCADE |
| `fk_payments_order` | `payments.order_id` → `orders.id` | CASCADE |
| `fk_order_status_history_order` | `order_status_history.order_id` → `orders.id` | CASCADE |

