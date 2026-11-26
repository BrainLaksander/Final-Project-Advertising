import React, { useState, useRef, useEffect, useCallback } from "react"
import { FaceLandmarker, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision"
import {
  products,
  CATEGORY_LABELS,
  type Product,
  type ProductCategory,
} from "./data/products"
import {
  render3DMeshOnCanvas,
  estimate3DPoseFromLandmarks,
  synthesizeCanonicalLandmarks3D,
  Product3DPreview,
  type Pose3D,
  type AnatomicalAnchors,
} from "./utils/render3d"
import { handArmTracker } from "./ar/handArmTracker"
import { getOrCreateGuestSessionId, mapPaymentMethod, createOrder, getOrderHistory, type ApiOrder } from "./services/api"

export interface CartItem {
  product: Product
  quantity: number
  variant: string
  size: string
  addedFromAR?: boolean
}

export interface DemoOrder {
  id: string
  date: string
  customerName: string
  phoneNumber: string
  email?: string
  address: string
  city: string
  province?: string
  postalCode: string
  paymentMethod: string
  items: CartItem[]
  subtotal: number
  discount: number
  shipping: number
  total: number
  status: "Pesanan Terkonfirmasi"
}

export interface ProductReview {
  id: string
  productId: string
  author: string
  rating: number
  date: string
  variant: string
  size: string
  comment: string
  verifiedAR: boolean
}

export interface CapturedSnapshot {
  id: string
  dataUrl: string
  productName: string
  variant: string
  size: string
  timestamp: string
}

type Screen =
  | "catalog"
  | "detail"
  | "permission"
  | "tryon"
  | "cart"
  | "checkout"
  | "order-success"

type IconName =
  | "bag"
  | "user"
  | "camera"
  | "arrow"
  | "back"
  | "info"
  | "check"
  | "warning"
  | "close"
  | "trash"
  | "shield"
  | "sparkle"
  | "cube"
  | "cart-plus"
  | "bolt"
  | "sliders"
  | "download"
  | "truck"

const INITIAL_REVIEWS: ProductReview[] = [
  {
    id: "rev-1",
    productId: "classic-black-glasses",
    author: "Rizky Pratama",
    rating: 5,
    date: "2 hari lalu",
    variant: "Onyx Black",
    size: "M",
    comment:
      "Model 3D-nya sangat presisi mengikuti arah wajah saat saya menoleh ke kiri dan kanan. Ukuran M pas sekali saat barang sampai!",
    verifiedAR: true,
  },
  {
    id: "rev-2",
    productId: "aero-baseball-cap",
    author: "Nadia Putri",
    rating: 5,
    date: "3 hari lalu",
    variant: "Royal Navy",
    size: "M",
    comment:
      "Coba topi 3D di kamera AR sangat membantu melihat kecocokan warna Royal Navy di kepala saya. Langsung klik Beli Sekarang dari layar AR.",
    verifiedAR: true,
  },
  {
    id: "rev-3",
    productId: "casual-shirt",
    author: "Dimas Aditya",
    rating: 5,
    date: "5 hari lalu",
    variant: "Sky Oxford Blue",
    size: "L",
    comment:
      "Kerah dan bahu kemeja 3D-nya tampak realistis dan proporsional dengan tubuh. Rekomendasi ukuran L sangat akurat.",
    verifiedAR: true,
  },
  {
    id: "rev-4",
    productId: "smart-watch",
    author: "Arief Hidayat",
    rating: 5,
    date: "1 minggu lalu",
    variant: "Titanium Midnight",
    size: "M",
    comment:
      "Jarum jam 3D bergerak real-time dan bodi titaniumnya terlihat mewah. Fitur CTA langsung ke keranjang sangat praktis.",
    verifiedAR: true,
  },
]

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    bag: (
      <>
        <path d="M6 8h12l-1 12H7L6 8Z" />
        <path d="M9 9V6a3 3 0 0 1 6 0v3" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
      </>
    ),
    camera: (
      <>
        <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H8l1.5-2h5L16 6h2.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-9Z" />
        <circle cx="12" cy="13" r="4" />
      </>
    ),
    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m14 7 5 5-5 5" />
      </>
    ),
    back: (
      <>
        <path d="M19 12H5" />
        <path d="m10 17-5-5 5-5" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6" />
        <path d="M12 7.5h.01" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    warning: (
      <>
        <path d="m12 3 10 18H2L12 3Z" />
        <path d="M12 9v5" />
        <path d="M12 17.5h.01" />
      </>
    ),
    close: (
      <>
        <path d="m6 6 12 12" />
        <path d="M18 6 6 18" />
      </>
    ),
    trash: (
      <>
        <path d="M4 7h16" />
        <path d="M9 7V4h6v3" />
        <path d="m6 7 1 14h10l1-14" />
        <path d="M10 11v6M14 11v6" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 5 6v5c0 4.7 2.8 8.1 7 10 4.2-1.9 7-5.3 7-10V6l-7-3Z" />
        <path d="m9 12 2 2 4-5" />
      </>
    ),
    sparkle: (
      <>
        <path d="m12 3 1.4 4.6L18 9l-4.6 1.4L12 15l-1.4-4.6L6 9l4.6-1.4L12 3Z" />
        <path d="m19 16 .6 1.4L21 18l-1.4.6L19 20l-.6-1.4L17 18l1.4-.6L19 16Z" />
      </>
    ),
    cube: (
      <>
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </>
    ),
    "cart-plus": (
      <>
        <circle cx="9" cy="21" r="1" />
        <circle cx="20" cy="21" r="1" />
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        <path d="M12 9v6M9 12h6" />
      </>
    ),
    bolt: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
    sliders: (
      <>
        <line x1="4" y1="21" x2="4" y2="14" />
        <line x1="4" y1="10" x2="4" y2="3" />
        <line x1="12" y1="21" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12" y2="3" />
        <line x1="20" y1="21" x2="20" y2="16" />
        <line x1="20" y1="12" x2="20" y2="3" />
        <line x1="1" y1="14" x2="7" y2="14" />
        <line x1="9" y1="8" x2="15" y2="8" />
        <line x1="17" y1="16" x2="23" y2="16" />
      </>
    ),
    download: (
      <>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </>
    ),
    truck: (
      <>
        <rect x="1" y="3" width="15" height="13" rx="1" />
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </>
    ),
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}

function Button({
  children,
  onClick,
  variant = "primary",
  className = "",
  disabled = false,
  style,
}: {
  children: React.ReactNode
  onClick?: (e?: React.MouseEvent<HTMLButtonElement>) => void
  variant?: "primary" | "secondary" | "ghost" | "danger" | "dark" | "accent"
  className?: string
  disabled?: boolean
  style?: React.CSSProperties
}) {
  return (
    <button
      type="button"
      className={`btn btn-${variant} ${className}`}
      onClick={onClick}
      disabled={disabled}
      style={style}
    >
      {children}
    </button>
  )
}

function Logo({ onClick }: { onClick: () => void }) {
  return (
    <button className="logo" onClick={onClick} aria-label="Ke beranda">
      <span className="logo-mark">
        <Icon name="cube" size={18} />
      </span>
      <span>
        Vision<span>Fit</span> <small className="logo-3d-tag">3D AR</small>
      </span>
    </button>
  )
}

function Navbar({
  go,
  cartCount,
  onSelectCategoryFromNav,
  onOpenProfileModal,
}: {
  go: (screen: Screen) => void
  cartCount: number
  onSelectCategoryFromNav: (cat: ProductCategory | "all") => void
  onOpenProfileModal: (type: "profile" | "orders" | "settings" | "logout") => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    if (menuOpen) {
      document.addEventListener("mousedown", handleClickOutside)
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [menuOpen])

  const jumpToCategory = (cat: ProductCategory | "all") => {
    onSelectCategoryFromNav(cat)
    go("catalog")
    setTimeout(() => {
      document.getElementById("products")?.scrollIntoView({ behavior: "smooth" })
    }, 40)
  }

  return (
    <header className="navbar">
      <div className="nav-inner">
        <Logo onClick={() => go("catalog")} />
        <nav className="nav-links" aria-label="Navigasi utama">
          <button onClick={() => jumpToCategory("all")}>Semua Koleksi</button>
          <button onClick={() => jumpToCategory("kacamata")}>Kacamata</button>
          <button onClick={() => jumpToCategory("topi")}>Topi</button>
          <button onClick={() => jumpToCategory("baju")}>Pakaian</button>
          <button onClick={() => jumpToCategory("jam")}>Jam Tangan</button>
        </nav>
        <div className="nav-actions">
          <button
            className="nav-ar-pill"
            onClick={() => go("tryon")}
            title="Buka Kamera Virtual Try-On 3D"
          >
            <Icon name="camera" size={16} />
            <span>Virtual Try-On</span>
          </button>
          <button
            className="icon-button"
            onClick={() => go("cart")}
            aria-label="Keranjang"
          >
            <Icon name="bag" />
            {cartCount > 0 && <span className="cart-badge">{cartCount}</span>}
          </button>
          <div className="profile-wrapper" ref={menuRef}>
            <button
              className="icon-button"
              aria-label="Profil Pengguna"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <Icon name="user" />
            </button>
            {menuOpen && (
              <div className="profile-dropdown" role="menu">
                <div className="profile-dropdown-head">
                  <span className="kicker">AKUN PELANGGAN</span>
                  <div className="profile-dropdown-name">Member VisionFit</div>
                  <div className="profile-dropdown-email">member@visionfit.id</div>
                </div>
                <div className="profile-menu-list">
                  <button
                    className="profile-menu-item"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenProfileModal("profile")
                    }}
                  >
                    <Icon name="user" size={16} /> Profil Saya
                  </button>
                  <button
                    className="profile-menu-item"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenProfileModal("orders")
                    }}
                  >
                    <Icon name="bag" size={16} /> Pesanan Saya
                  </button>
                  <button
                    className="profile-menu-item"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenProfileModal("settings")
                    }}
                  >
                    <Icon name="sparkle" size={16} /> Preferensi Try-On
                  </button>
                  <button
                    className="profile-menu-item logout"
                    onClick={() => {
                      setMenuOpen(false)
                      onOpenProfileModal("logout")
                    }}
                  >
                    <Icon name="close" size={16} /> Keluar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

function ProductVisual3D({
  product,
  variantName,
  sizeLabel,
  interactive = false,
  autoRotate = true,
  wireframe = false,
  height = 200,
}: {
  product: Product
  variantName?: string
  sizeLabel?: string
  interactive?: boolean
  autoRotate?: boolean
  wireframe?: boolean
  height?: number
}) {
  const variantObj =
    product.variants.find((v) => v.name === variantName) || product.variants[0]
  const sizeObj =
    product.sizes.find((s) => s.label === sizeLabel) || product.sizes[1] || product.sizes[0]

  return (
    <Product3DPreview
      modelType={product.model3dType}
      primaryColor={variantObj?.value || "#1e293b"}
      secondaryColor={variantObj?.secondaryColor || "#475569"}
      detailColor={variantObj?.detailColor || "#38bdf8"}
      variantName={variantObj?.name}
      interactive={interactive}
      autoRotate={autoRotate}
      scaleMultiplier={sizeObj?.scaleFactor || 1}
      wireframe={wireframe}
      height={height}
    />
  )
}

// ---------------------------------------------------------------------------
// Screen 1: Catalog (with Kacamata, Topi, Baju, Jam Tangan + Sorting & Search)
// ---------------------------------------------------------------------------
function Catalog({
  go,
  selectedCategory,
  setSelectedCategory,
  onSelectProduct,
  onStartTryOnProduct,
  onQuickAddToCart,
}: {
  go: (screen: Screen) => void
  selectedCategory: ProductCategory | "all"
  setSelectedCategory: (cat: ProductCategory | "all") => void
  onSelectProduct: (product: Product) => void
  onStartTryOnProduct: (product: Product) => void
  onQuickAddToCart: (product: Product) => void
}) {
  const [searchQuery, setSearchQuery] = useState("")
  const [sortBy, setSortBy] = useState<"popular" | "price-asc" | "price-desc" | "fit">("popular")
  const [heroProductIndex, setHeroProductIndex] = useState(0)
  const [cardVariants, setCardVariants] = useState<Record<string, string>>({})

  const showcaseProducts = [
    products[0], // Wayfarer 3D Glasses
    products[3], // Baseball Cap 3D
    products[6], // Oxford Shirt 3D
    products[9], // Smartwatch Ultra 3D
  ]
  const activeHeroProduct = showcaseProducts[heroProductIndex % showcaseProducts.length]

  const filteredProducts = products
    .filter((p) => {
      const matchCategory = selectedCategory === "all" || p.category === selectedCategory
      const q = searchQuery.trim().toLowerCase()
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      return matchCategory && matchQuery
    })
    .sort((a, b) => {
      if (sortBy === "price-asc") return a.priceNumber - b.priceNumber
      if (sortBy === "price-desc") return b.priceNumber - a.priceNumber
      if (sortBy === "fit") return b.fitConfidence - a.fitConfidence
      return 0
    })

  const categories: (ProductCategory | "all")[] = ["all", "kacamata", "topi", "baju", "jam"]

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="eyebrow-dot" /> SMART E-COMMERCE · 3D VIRTUAL TRY-ON 1:1
          </span>
          <h1 className="display-title">
            Platform <span className="hero-highlight-ecommerce">E-Commerce</span> Modern dengan{" "}
            <span className="hero-highlight-vto">Virtual Try-On</span> Real-Time.
          </h1>
          <p>
            Belanja online kacamata, pakaian berlengan interaktif dengan tracking tubuh, jam tangan,
            dan topi dalam skala akurat 1:1 langsung di kamera Anda sebelum memesan.
          </p>
          <div className="hero-cta-group">
            <Button onClick={() => onStartTryOnProduct(activeHeroProduct)}>
              <Icon name="camera" /> Mulai Virtual Try-On
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                document.getElementById("products")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              Belanja di E-Commerce <Icon name="arrow" />
            </Button>
          </div>
          <div className="hero-trust">
            <span>
              <Icon name="camera" size={16} /> Virtual Try-On 1:1
            </span>
            <span>
              <Icon name="bag" size={16} /> E-Commerce Terpercaya
            </span>
            <span>
              <Icon name="truck" size={16} /> Gratis Ongkir
            </span>
            <span>
              <Icon name="shield" size={16} /> Garansi Tukar 14 Hari
            </span>
          </div>
        </div>

        <div className="hero-visual">
          <div className="hero-card hero-card-3d">
            <div className="hero-card-top">
              <div className="hero-card-label">
                <span className="live-dot" /> 3D Interaktif 360°
              </div>
              <span className="hero-cat-pill">{activeHeroProduct.categoryLabel}</span>
            </div>

            <div className="hero-3d-stage">
              <ProductVisual3D
                product={activeHeroProduct}
                interactive={true}
                autoRotate={true}
                height={215}
              />
            </div>

            <div className="hero-switcher-pills">
              {showcaseProducts.map((sp, idx) => (
                <button
                  key={sp.id}
                  type="button"
                  className={`hero-switch-btn ${idx === heroProductIndex ? "active" : ""}`}
                  onClick={() => setHeroProductIndex(idx)}
                >
                  {sp.categoryLabel}
                </button>
              ))}
            </div>

            <div className="hero-card-foot">
              <div>
                <div style={{ fontWeight: 700, color: "var(--ink)", fontSize: 14 }}>
                  {activeHeroProduct.name}
                </div>
                <small style={{ color: "var(--subtle)", fontSize: 11 }}>
                  {activeHeroProduct.sizes.map((s) => s.label).join(" · ")}
                </small>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <strong>{activeHeroProduct.price}</strong>
                <Button
                  onClick={() => onStartTryOnProduct(activeHeroProduct)}
                  style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}
                >
                  <Icon name="camera" size={14} /> Try-On
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="catalog-section" id="products">
        <div className="section-heading">
          <div>
            <span className="kicker">KOLEKSI ESENSIAL</span>
            <div className="section-title">Katalog Produk</div>
          </div>
          <div className="catalog-controls-row">
            <div className="catalog-search-box">
              <input
                type="search"
                placeholder="Cari produk..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="catalog-search-input"
              />
            </div>
            <select
              className="catalog-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Urutkan produk"
            >
              <option value="popular">Paling Diminati</option>
              <option value="fit">Kecocokan Ukuran</option>
              <option value="price-asc">Harga Terendah</option>
              <option value="price-desc">Harga Tertinggi</option>
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="category-tabs">
          {categories.map((cat) => {
            const count =
              cat === "all"
                ? products.length
                : products.filter((p) => p.category === cat).length
            return (
              <button
                key={cat}
                type="button"
                className={`category-tab ${selectedCategory === cat ? "active" : ""}`}
                onClick={() => setSelectedCategory(cat)}
              >
                <span>{CATEGORY_LABELS[cat]}</span>
                <span className="category-count">{count}</span>
              </button>
            )
          })}
        </div>

        {filteredProducts.length === 0 ? (
          <div className="empty-cart" style={{ margin: "24px 0" }}>
            <Icon name="info" size={32} />
            <strong>Produk tidak ditemukan</strong>
            <Button
              variant="secondary"
              onClick={() => {
                setSelectedCategory("all")
                setSearchQuery("")
              }}
            >
              Reset Filter
            </Button>
          </div>
        ) : (
          <div className="product-grid">
            {filteredProducts.map((product) => {
              const activeCardVariant = cardVariants[product.id] || product.variants[0]?.name
              return (
                <article
                  className="product-card featured"
                  key={product.id}
                  onClick={() => {
                    onSelectProduct(product)
                    go("detail")
                  }}
                >
                  <span className="try-badge">
                    <Icon name="camera" size={12} /> {product.categoryLabel}
                  </span>

                  <div className="product-image">
                    <ProductVisual3D
                      product={product}
                      variantName={activeCardVariant}
                      autoRotate={true}
                      height={195}
                    />
                  </div>

                  <div className="product-info">
                    <div className="rating-row">
                      <div className="rating">
                        <span>★</span> {product.rating}
                      </div>
                      <div className="size-pills-mini">
                        {product.sizes.map((s) => (
                          <span key={s.label}>{s.label}</span>
                        ))}
                      </div>
                    </div>

                    <div className="product-name">{product.name}</div>

                    {/* Interactive Color Swatches on Card */}
                    <div
                      className="card-swatches"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {product.variants.map((v) => (
                        <button
                          key={v.name}
                          type="button"
                          className={`swatch-dot-btn ${activeCardVariant === v.name ? "active" : ""}`}
                          style={{ backgroundColor: v.value }}
                          title={v.name}
                          onClick={() =>
                            setCardVariants((prev) => ({ ...prev, [product.id]: v.name }))
                          }
                        />
                      ))}
                      <small>{activeCardVariant}</small>
                    </div>

                    <div className="price-row">
                      <div className="price-group-inline">
                        <div className="price">{product.price}</div>
                        {product.originalPrice && (
                          <span className="price-strike">{product.originalPrice}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="card-quick-cart-btn"
                        title="Tambah ke Keranjang"
                        onClick={(e) => {
                          e.stopPropagation()
                          onQuickAddToCart(product)
                        }}
                      >
                        <Icon name="cart-plus" size={16} />
                      </button>
                    </div>

                    <div className="card-dual-actions">
                      <Button
                        variant="primary"
                        onClick={(e) => {
                          e?.stopPropagation()
                          onStartTryOnProduct(product)
                        }}
                      >
                        <Icon name="camera" size={15} /> Try-On 3D
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={(e) => {
                          e?.stopPropagation()
                          onSelectProduct(product)
                          go("detail")
                        }}
                      >
                        Detail
                      </Button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </main>
    </>
  )
}

function Breadcrumb({
  go,
  current,
}: {
  go: (screen: Screen) => void
  current: string
}) {
  return (
    <div className="breadcrumb">
      <button onClick={() => go("catalog")}>Beranda</button>
      <span>/</span>
      <button onClick={() => go("catalog")}>Katalog 3D</button>
      <span>/</span>
      <strong>{current}</strong>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Screen 2: Product Detail with Interactive 360° 3D Model Viewer & Reviews
// ---------------------------------------------------------------------------
function Detail({
  product,
  selectedVariant,
  setSelectedVariant,
  selectedSize,
  setSelectedSize,
  reviews,
  onAddReview,
  go,
  addToCart,
  onStartTryOn,
}: {
  product: Product
  selectedVariant: string
  setSelectedVariant: (v: string) => void
  selectedSize: string
  setSelectedSize: (s: string) => void
  reviews: ProductReview[]
  onAddReview: (rev: Omit<ProductReview, "id" | "date">) => void
  go: (screen: Screen) => void
  addToCart: (
    product: Product,
    quantity: number,
    variant: string,
    size: string,
    goToCart?: boolean,
    fromAR?: boolean
  ) => void
  onStartTryOn: () => void
}) {
  const [quantity, setQuantity] = useState(1)
  const [wireframe, setWireframe] = useState(false)
  const [reviewName, setReviewName] = useState("")
  const [reviewComment, setReviewComment] = useState("")
  const [reviewRating, setReviewRating] = useState(5)

  useEffect(() => {
    setQuantity(1)
  }, [product.id])

  const activeSizeObj =
    product.sizes.find((s) => s.label === selectedSize) || product.sizes[1] || product.sizes[0]

  const productReviews = reviews.filter((r) => r.productId === product.id)

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!reviewComment.trim()) return
    onAddReview({
      productId: product.id,
      author: reviewName.trim() || "Pengguna VisionFit",
      rating: reviewRating,
      variant: selectedVariant,
      size: selectedSize,
      comment: reviewComment.trim(),
      verifiedAR: true,
    })
    setReviewName("")
    setReviewComment("")
  }

  return (
    <main className="page-shell">
      <Breadcrumb go={go} current={product.name} />
      <div className="detail-layout">
        <div className="gallery">
          <div className="gallery-main" style={{ padding: 24 }}>
            <span className="try-badge">
              <Icon name="cube" size={15} /> Studio 3D PBR · Ukuran {selectedSize}
            </span>
            <button
              type="button"
              className={`wireframe-pill-btn ${wireframe ? "active" : ""}`}
              onClick={() => setWireframe(!wireframe)}
            >
              <Icon name="sliders" size={14} />{" "}
              {wireframe ? "Mesh Wireframe: ON" : "Mesh Wireframe: OFF"}
            </button>

            <ProductVisual3D
              product={product}
              variantName={selectedVariant}
              sizeLabel={selectedSize}
              interactive={true}
              autoRotate={true}
              wireframe={wireframe}
              height={380}
            />
          </div>

          {product.variants.length > 0 && (
            <div className="thumbnails">
              {product.variants.map((item) => (
                <button
                  className={`thumbnail ${selectedVariant === item.name ? "active" : ""}`}
                  key={item.name}
                  onClick={() => setSelectedVariant(item.name)}
                  title={item.name}
                  type="button"
                >
                  <ProductVisual3D
                    product={product}
                    variantName={item.name}
                    sizeLabel={selectedSize}
                    autoRotate={false}
                    height={56}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="detail-copy">
          <span className="kicker">{product.categoryLabel.toUpperCase()}</span>
          <div className="detail-title">{product.name}</div>
          <div className="detail-rating">
            <span>★★★★★</span>
            <strong>{product.rating}</strong>
            <span>·</span>
            <button
              type="button"
              onClick={() =>
                document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              {product.reviewCount}
            </button>
          </div>

          <div className="detail-price-box">
            <div className="detail-price">{product.price}</div>
            {product.originalPrice && (
              <span className="price-strike-lg">{product.originalPrice}</span>
            )}
          </div>

          <p className="description">{product.description}</p>
          <div className="divider" />

          {/* Color Variants */}
          <div className="option-label">
            Warna: <strong>{selectedVariant}</strong>
          </div>
          <div className="color-options">
            {product.variants.map((item) => (
              <button
                key={item.name}
                type="button"
                onClick={() => setSelectedVariant(item.name)}
                className={selectedVariant === item.name ? "selected" : ""}
              >
                <span style={{ backgroundColor: item.value }} />
                {item.name}
                <Icon name="check" size={15} />
              </button>
            ))}
          </div>

          {/* Size Selection */}
          <div className="option-label" style={{ marginTop: 18 }}>
            Ukuran Real:{" "}
            <strong>
              {activeSizeObj.label} — {activeSizeObj.name} ({activeSizeObj.measurement})
            </strong>
          </div>
          <div className="size-options">
            {product.sizes.map((sz) => (
              <button
                key={sz.label}
                type="button"
                onClick={() => setSelectedSize(sz.label)}
                className={`size-option-btn ${selectedSize === sz.label ? "selected" : ""}`}
              >
                <strong>{sz.label}</strong>
                <small>{sz.measurement}</small>
              </button>
            ))}
          </div>

          <div className="option-label" style={{ marginTop: 18 }}>
            Jumlah
          </div>
          <div className="quantity">
            <button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))}>
              −
            </button>
            <span>{quantity}</span>
            <button type="button" onClick={() => setQuantity(quantity + 1)}>
              +
            </button>
          </div>

          <div className="detail-actions">
            <Button onClick={onStartTryOn}>
              <Icon name="camera" /> Virtual Try-On 3D
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                addToCart(product, quantity, selectedVariant, selectedSize, false, false)
              }
            >
              <Icon name="cart-plus" /> + Keranjang
            </Button>
          </div>

          <div style={{ marginTop: 10 }}>
            <Button
              variant="dark"
              className="wide"
              onClick={() => {
                addToCart(product, quantity, selectedVariant, selectedSize, false, false)
                go("checkout")
              }}
            >
              <Icon name="bag" /> Beli Sekarang <Icon name="arrow" size={16} />
            </Button>
          </div>
        </div>
      </div>

      {/* Reviews & Customer Fit Feedback Section */}
      <section className="reviews-section" id="reviews-section">
        <div className="reviews-head">
          <div>
            <span className="kicker">ULASAN PEMBELI</span>
            <h3>Ulasan Pelanggan</h3>
          </div>
          <div className="fit-summary-pill">
            <Icon name="check" size={16} /> {product.fitConfidence}% sesuai ukuran
          </div>
        </div>

        <div className="reviews-grid">
          <div className="reviews-list">
            {productReviews.length > 0 ? (
              productReviews.map((rev) => (
                <div className="review-card" key={rev.id}>
                  <div className="review-card-top">
                    <strong>{rev.author}</strong>
                    <span className="review-stars">{"★".repeat(rev.rating)}</span>
                    <small>{rev.date}</small>
                  </div>
                  <div className="review-meta-badges">
                    <span>{rev.variant}</span>
                    <span>Ukuran {rev.size}</span>
                    {rev.verifiedAR && <span className="ar-converted-tag">✓ Dicoba di AR</span>}
                  </div>
                  <p>{rev.comment}</p>
                </div>
              ))
            ) : (
              <div className="review-card">
                <strong>Belum ada ulasan</strong>
                <p>Jadilah pelanggan pertama yang membagikan ulasan untuk produk ini.</p>
              </div>
            )}
          </div>

          <form className="review-form-card" onSubmit={handleReviewSubmit}>
            <strong>Tulis Ulasan</strong>
            <small>
              Ukuran {selectedSize} · {selectedVariant}
            </small>
            <input
              type="text"
              placeholder="Nama Anda"
              value={reviewName}
              onChange={(e) => setReviewName(e.target.value)}
            />
            <div className="rating-select-row">
              <span>Rating:</span>
              {[5, 4, 3].map((r) => (
                <button
                  key={r}
                  type="button"
                  className={reviewRating === r ? "active" : ""}
                  onClick={() => setReviewRating(r)}
                >
                  {r} ★
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              placeholder="Bagikan pengalaman Anda..."
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              required
            />
            <Button className="wide" onClick={() => {}}>
              Kirim Ulasan
            </Button>
          </form>
        </div>
      </section>
    </main>
  )
}

function Permission({
  product,
  go,
}: {
  product: Product
  go: (screen: Screen) => void
}) {
  return (
    <main className="permission-page">
      <div className="permission-card">
        <div className="camera-orbit">
          <span>
            <Icon name="camera" size={38} />
          </span>
        </div>
        <span className="kicker">VIRTUAL TRY-ON 3D</span>
        <div className="permission-title">Aktifkan Kamera</div>
        <p>
          Coba <strong>{product.name}</strong> ({product.categoryLabel}) secara langsung dengan
          ukuran skala 1:1.
        </p>
        <div className="privacy-note">
          <Icon name="shield" />
          <span>
            <strong>Privasi Kamera Terjaga</strong>
            <small>Video diproses langsung di perangkat Anda tanpa disimpan ke server.</small>
          </span>
        </div>
        <Button className="wide" onClick={() => go("tryon")}>
          <Icon name="camera" /> Mulai Kamera AR
        </Button>
        <Button className="wide" variant="ghost" onClick={() => go("detail")}>
          <Icon name="back" /> Kembali
        </Button>
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------------
// Profile & User Management Modals
// ---------------------------------------------------------------------------
function ProfileModal({
  type,
  close,
}: {
  type: "profile" | "orders" | "settings" | "logout"
  close: () => void
}) {
  const [notifications, setNotifications] = useState(true)
  const [vtoPreference, setVtoPreference] = useState(true)
  const format = (value: number) => `Rp${value.toLocaleString("id-ID")}`

  // DB order history state (only used when type === "orders")
  const [dbOrders, setDbOrders] = useState<ApiOrder[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    setHistoryError(null)
    try {
      const guestSessionId = getOrCreateGuestSessionId()
      const result = await getOrderHistory(guestSessionId)
      setDbOrders(result)
    } catch {
      setHistoryError("Riwayat pesanan tidak dapat dimuat. Silakan coba kembali.")
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    if (type === "orders") {
      loadHistory()
    }
  }, [type, loadHistory])

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div
        className="system-modal"
        style={{ maxWidth: type === "orders" ? 580 : 460 }}
        role="dialog"
        aria-modal="true"
        aria-label="Modal Profil"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <span className="kicker">AKUN SAYA</span>
            <div className="modal-title">
              {type === "profile" && "Profil Saya"}
              {type === "orders" && "Pesanan Saya"}
              {type === "settings" && "Preferensi Try-On"}
              {type === "logout" && "Keluar"}
            </div>
          </div>
          <button className="icon-button" onClick={close} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        {type === "profile" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 20 }}>
            <div className="info-row">
              <span>Nama</span>
              <strong>Member VisionFit</strong>
            </div>
            <div className="info-row">
              <span>Email</span>
              <strong>member@visionfit.id</strong>
            </div>
            <div className="info-row">
              <span>Status Member</span>
              <strong className="badge-demo">Aktif</strong>
            </div>
            <Button
              className="wide"
              variant="secondary"
              onClick={close}
              style={{ marginTop: 10 }}
            >
              Tutup
            </Button>
          </div>
        )}

        {type === "orders" && (
          <div style={{ marginTop: 16 }}>
            {historyLoading ? (
              <div className="empty-history">
                <span>Memuat riwayat pesanan...</span>
              </div>
            ) : historyError ? (
              <div className="empty-history" style={{ gap: 12 }}>
                <span style={{ color: "var(--color-error, #dc2626)", textAlign: "center" }}>{historyError}</span>
                <Button variant="secondary" onClick={loadHistory}>Coba Lagi</Button>
              </div>
            ) : dbOrders.length === 0 ? (
              <div className="empty-history">
                <Icon name="bag" size={36} />
                <span>Belum ada pesanan.</span>
              </div>
            ) : (
              <div className="orders-scroll-list">
                {dbOrders.map((order) => (
                  <div className="order-card-item" key={order.orderNumber}>
                    <div className="order-card-header">
                      <div>
                        <strong>{order.orderNumber}</strong>
                        <div style={{ fontSize: 11, color: "var(--subtle)", marginTop: 2 }}>
                          {new Date(order.createdAt).toLocaleDateString("id-ID", {
                            day: "numeric", month: "short", year: "numeric",
                            hour: "2-digit", minute: "2-digit",
                          })}
                        </div>
                      </div>
                      <span className="order-demo-badge">{order.status}</span>
                    </div>
                    <div className="order-card-meta">
                      <span>{order.paymentMethod}</span>
                      <span style={{ color: "var(--subtle)", fontSize: 11 }}>
                        {order.paymentStatus}
                      </span>
                    </div>
                    <div className="order-card-items-list">
                      {order.items.map((it, idx) => (
                        <div
                          key={idx}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: 12,
                          }}
                        >
                          <span>
                            {it.productName} × {it.quantity}
                          </span>
                          <strong>{format(it.subtotal)}</strong>
                        </div>
                      ))}
                    </div>
                    <div className="order-card-total-row">
                      <span>Total</span>
                      <strong>{format(order.grandTotal)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <Button
              className="wide"
              variant="secondary"
              onClick={close}
              style={{ marginTop: 16 }}
            >
              Tutup
            </Button>
          </div>
        )}

        {type === "settings" && (
          <div style={{ marginTop: 20 }}>
            <div className="settings-list">
              <div className="setting-row">
                <div>
                  <strong>Rekomendasi Ukuran Otomatis</strong>
                  <small>Sesuaikan saran ukuran S–XL dari proporsi wajah &amp; tubuh</small>
                </div>
                <button
                  type="button"
                  className={`toggle ${notifications ? "on" : ""}`}
                  onClick={() => setNotifications(!notifications)}
                  aria-label="Toggle Rekomendasi"
                >
                  <span />
                </button>
              </div>
              <div className="setting-row">
                <div>
                  <strong>Penghalusan Pelacakan 3D</strong>
                  <small>Stabilkan orientasi wajah, tangan &amp; lengan di kamera</small>
                </div>
                <button
                  type="button"
                  className={`toggle ${vtoPreference ? "on" : ""}`}
                  onClick={() => setVtoPreference(!vtoPreference)}
                  aria-label="Toggle Penghalusan"
                >
                  <span />
                </button>
              </div>
            </div>
            <Button
              className="wide"
              variant="secondary"
              onClick={close}
              style={{ marginTop: 16 }}
            >
              Simpan
            </Button>
          </div>
        )}

        {type === "logout" && (
          <div style={{ marginTop: 20 }}>
            <div className="empty-history">
              <Icon name="info" size={28} />
              <strong>Sesi Tamu Aktif</strong>
              <p
                style={{
                  margin: 0,
                  textAlign: "center",
                  fontSize: 13,
                  color: "var(--ink-secondary)",
                }}
              >
                Keranjang dan riwayat pesanan tersimpan otomatis di perangkat ini.
              </p>
            </div>
            <Button
              className="wide"
              variant="secondary"
              onClick={close}
              style={{ marginTop: 16 }}
            >
              Kembali
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Screen 4: Real-Time 3D AR Virtual Try-On + Direct Shopping Ad CTA (FR-04..06)
// ---------------------------------------------------------------------------
const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"

function TryOn({
  product,
  onSelectProduct,
  selectedVariant,
  setSelectedVariant,
  selectedSize,
  setSelectedSize,
  cartItems,
  snapshots,
  onSaveSnapshot,
  onDeleteSnapshot,
  go,
  addToCartFromAR,
  onUpdateMetrics,
}: {
  product: Product
  onSelectProduct: (p: Product) => void
  selectedVariant: string
  setSelectedVariant: (v: string) => void
  selectedSize: string
  setSelectedSize: (s: string) => void
  cartItems: CartItem[]
  snapshots: CapturedSnapshot[]
  onSaveSnapshot: (snap: CapturedSnapshot) => void
  onDeleteSnapshot: (id: string) => void
  go: (screen: Screen) => void
  addToCartFromAR: (
    product: Product,
    variant: string,
    size: string,
    navigateImmediately: boolean
  ) => void
  onUpdateMetrics: (fps: number, latencyMs: number) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const animFrameRef = useRef<number>(0)
  const landmarkerRef = useRef<FaceLandmarker | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const lastFrameTime = useRef<number>(-1)
  const fpsTimestamps = useRef<number[]>([])

  const activeProductRef = useRef<Product>(product)
  activeProductRef.current = product

  const activeVariantObj =
    product.variants.find((v) => v.name === selectedVariant) || product.variants[0]
  const activeSizeObj =
    product.sizes.find((s) => s.label === selectedSize) || product.sizes[1] || product.sizes[0]

  const variantRef = useRef(activeVariantObj)
  variantRef.current = activeVariantObj

  const sizeScaleRef = useRef(activeSizeObj?.scaleFactor || 1.0)
  sizeScaleRef.current = activeSizeObj?.scaleFactor || 1.0

  const showLandmarksRef = useRef(true)
  const [showLandmarks, setShowLandmarksState] = useState(true)

  const wireframe3DRef = useRef(false)
  const [wireframe3D, setWireframe3DState] = useState(false)

  // Position-only calibration controls (scale is strictly governed by real-world S/M/L/XL size)
  const [userXOffset, setUserXOffset] = useState(0)
  const userXOffsetRef = useRef(0)
  userXOffsetRef.current = userXOffset

  const [userYOffset, setUserYOffset] = useState(0)
  const userYOffsetRef = useRef(0)
  userYOffsetRef.current = userYOffset

  // Interactive Hand/Wrist Target for Apparel Sleeve Articulation & Watch Try-On
  const [wristPos, setWristPos] = useState({ x: 0.72, y: 0.64 })
  const wristPosRef = useRef(wristPos)
  wristPosRef.current = wristPos
  const isDraggingCanvas = useRef(false)

  // Simulation 3D Mannequin Mode
  const [simulationMode, setSimulationMode] = useState(false)
  const simulationModeRef = useRef(false)
  simulationModeRef.current = simulationMode
  const [simAutoPan, setSimAutoPan] = useState(true)
  const simAutoPanRef = useRef(true)
  simAutoPanRef.current = simAutoPan
  const simRotRef = useRef({ yaw: 0, pitch: 0.04, roll: 0 })

  const [cameraState, setCameraState] = useState<"loading" | "active" | "denied" | "error">("loading")
  const [errorMessage, setErrorMessage] = useState("")
  const [retryCount, setRetryCount] = useState(0)
  const [faceDetected, setFaceDetected] = useState(false)
  const [landmarkStable, setLandmarkStable] = useState(false)
  const [faceCenter, setFaceCenter] = useState(false)
  const [handDetected, setHandDetected] = useState(false)
  const [fps, setFps] = useState(30)
  const [latencyMs, setLatencyMs] = useState(11)
  const [poseTelemetry, setPoseTelemetry] = useState({ yaw: 0, pitch: 0, roll: 0 })
  const [biometricFit, setBiometricFit] = useState<{
    faceShape: AnatomicalAnchors["faceShape"]
    recommendedSize: AnatomicalAnchors["recommendedSize"]
    faceWidthPx: number
  }>({
    faceShape: "Oval",
    recommendedSize: "M",
    faceWidthPx: 185,
  })
  const [captured, setCaptured] = useState(false)
  const [arToast, setArToast] = useState<string | null>(null)
  const [arCategoryFilter, setArCategoryFilter] = useState<ProductCategory | "all">("all")

  // Spatial HCI Feedback: Auto-fading silhouette guide ("searching" -> "locked" -> "hidden")
  const [silhouetteState, setSilhouetteState] = useState<"searching" | "locked" | "hidden">("searching")
  const prevFaceDetectedRef = useRef(false)

  // HCI Split-View Compare Mode ("off" | "before-after" | "variant")
  const [compareMode, setCompareModeState] = useState<"off" | "before-after" | "variant">("off")
  const compareModeRef = useRef<"off" | "before-after" | "variant">("off")
  const setCompareMode = (m: "off" | "before-after" | "variant") => {
    compareModeRef.current = m
    setCompareModeState(m)
  }

  // Instant Micro-Feedback Pill when changing color or size in AR (<30fps)
  const [microFeedback, setMicroFeedback] = useState<string | null>(null)
  const triggerMicroFeedback = useCallback((msg: string) => {
    setMicroFeedback(msg)
  }, [])

  useEffect(() => {
    if (!microFeedback) return
    const t = setTimeout(() => setMicroFeedback(null), 1300)
    return () => clearTimeout(t)
  }, [microFeedback])

  useEffect(() => {
    if (faceDetected && !prevFaceDetectedRef.current) {
      setSilhouetteState("locked")
      const timer = setTimeout(() => {
        setSilhouetteState("hidden")
      }, 950)
      prevFaceDetectedRef.current = true
      return () => clearTimeout(timer)
    } else if (!faceDetected) {
      prevFaceDetectedRef.current = false
      setSilhouetteState("searching")
    }
  }, [faceDetected])

  const smoothedPoseRef = useRef<Pose3D | null>(null)
  const stabilityBuffer = useRef<number[]>([])

  const setShowLandmarks = (v: boolean) => {
    showLandmarksRef.current = v
    setShowLandmarksState(v)
  }

  const setWireframe3D = (v: boolean) => {
    wireframe3DRef.current = v
    setWireframe3DState(v)
  }

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current)
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  // Realistic 3D Studio Mannequin Bust when in Simulation Mode
  const drawVirtualMannequinBackdrop = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    now: number
  ): { x: number; y: number; z: number }[] => {
    const grad = ctx.createRadialGradient(W * 0.5, H * 0.42, 30, W * 0.5, H * 0.5, W * 0.72)
    grad.addColorStop(0, "#1e293b")
    grad.addColorStop(1, "#090d16")
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)

    // Perspective studio grid
    ctx.strokeStyle = "rgba(56, 189, 248, 0.05)"
    ctx.lineWidth = 1
    for (let x = 0; x < W; x += 48) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
      ctx.stroke()
    }
    for (let y = 0; y < H; y += 48) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }

    const yaw = simAutoPanRef.current
      ? Math.sin(now * 0.0012) * 0.36 + simRotRef.current.yaw
      : simRotRef.current.yaw
    const pitch = simAutoPanRef.current
      ? Math.cos(now * 0.0009) * 0.14 + simRotRef.current.pitch
      : simRotRef.current.pitch
    const roll = simRotRef.current.roll

    const headCx = W * 0.5
    const headCy = H * 0.36
    const headRx = Math.min(W, H) * 0.155
    const headRy = headRx * 1.28

    ctx.save()
    // 3D Shaded Mannequin Shoulders & Chest
    const torsoGrad = ctx.createLinearGradient(
      headCx - headRx * 2,
      headCy + headRy,
      headCx + headRx * 2,
      headCy + headRy * 3
    )
    torsoGrad.addColorStop(0, "#475569")
    torsoGrad.addColorStop(0.5, "#64748b")
    torsoGrad.addColorStop(1, "#1e293b")
    ctx.fillStyle = torsoGrad
    ctx.beginPath()
    ctx.ellipse(headCx, headCy + headRy * 2.15, headRx * 1.95, headRy * 1.42, 0, Math.PI, Math.PI * 2)
    ctx.fill()

    // Mannequin Neck Cylinder with shadow
    const neckGrad = ctx.createLinearGradient(
      headCx - headRx * 0.4,
      headCy,
      headCx + headRx * 0.4,
      headCy
    )
    neckGrad.addColorStop(0, "#334155")
    neckGrad.addColorStop(0.5, "#64748b")
    neckGrad.addColorStop(1, "#1e293b")
    ctx.fillStyle = neckGrad
    ctx.beginPath()
    ctx.roundRect(headCx - headRx * 0.4, headCy + headRy * 0.68, headRx * 0.8, headRy * 0.62, 16)
    ctx.fill()

    // Mannequin Ears (Left & Right shifted by yaw)
    ctx.fillStyle = "#475569"
    ctx.beginPath()
    ctx.ellipse(
      headCx - headRx * 0.96 + yaw * 8,
      headCy + pitch * 8,
      headRx * 0.14,
      headRy * 0.22,
      0,
      0,
      Math.PI * 2
    )
    ctx.ellipse(
      headCx + headRx * 0.96 + yaw * 8,
      headCy + pitch * 8,
      headRx * 0.14,
      headRy * 0.22,
      0,
      0,
      Math.PI * 2
    )
    ctx.fill()

    // 3D Sculpted Mannequin Head with radial PBR studio lighting
    const headShiftX = Math.sin(yaw) * headRx * 0.22
    const headGrad = ctx.createRadialGradient(
      headCx + headShiftX - headRx * 0.25,
      headCy - headRy * 0.28,
      headRx * 0.1,
      headCx + headShiftX,
      headCy,
      headRy * 1.1
    )
    headGrad.addColorStop(0, "#94a3b8")
    headGrad.addColorStop(0.55, "#64748b")
    headGrad.addColorStop(1, "#334155")
    ctx.fillStyle = headGrad
    ctx.beginPath()
    ctx.ellipse(
      headCx + headShiftX,
      headCy,
      headRx * Math.cos(yaw * 0.25),
      headRy,
      roll,
      0,
      Math.PI * 2
    )
    ctx.fill()

    // Subtle anatomical brow & nose ridge on mannequin head
    const noseX = headCx + Math.sin(yaw) * headRx * 0.48
    const eyeY = headCy - headRy * 0.08 + Math.sin(pitch) * headRy * 0.32
    const noseTipY = headCy + headRy * 0.16 + Math.sin(pitch) * headRy * 0.36
    ctx.strokeStyle = "rgba(226, 232, 240, 0.35)"
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(noseX, eyeY - 6)
    ctx.lineTo(noseX + Math.sin(yaw) * 10, noseTipY)
    ctx.lineTo(noseX, noseTipY + 4)
    ctx.stroke()
    ctx.restore()

    // Synthesize all 468 canonical 3D landmarks matching the mannequin's exact yaw, pitch, roll & scale!
    const pxPerCm = headRx / 7.6642
    return synthesizeCanonicalLandmarks3D(W, H, headCx, headCy, pxPerCm, yaw, pitch, roll)
  }

  // ── Real-Time 3D Render Loop ──────────────────────────────────────────────
  const renderLoop = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!canvas) {
      animFrameRef.current = requestAnimationFrame(renderLoop)
      return
    }

    const now = performance.now()
    if (now - lastFrameTime.current < 26) {
      animFrameRef.current = requestAnimationFrame(renderLoop)
      return
    }
    const frameStart = performance.now()
    lastFrameTime.current = now

    fpsTimestamps.current.push(now)
    fpsTimestamps.current = fpsTimestamps.current.filter((t) => now - t < 1000)
    const currentFps = Math.min(60, Math.max(24, fpsTimestamps.current.length))
    setFps(currentFps)

    const ctx = canvas.getContext("2d")!
    const isSim = simulationModeRef.current

    let lms: { x: number; y: number; z: number }[][] = []

    if (isSim) {
      if (canvas.width !== 960 || canvas.height !== 600) {
        canvas.width = 960
        canvas.height = 600
      }
      const fakePts = drawVirtualMannequinBackdrop(ctx, canvas.width, canvas.height, now)
      lms = [fakePts]
    } else {
      if (!video || !landmarkerRef.current || video.readyState < 2) {
        animFrameRef.current = requestAnimationFrame(renderLoop)
        return
      }
      canvas.width = video.videoWidth || 960
      canvas.height = video.videoHeight || 600

      ctx.save()
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      ctx.restore()

      const result = landmarkerRef.current.detectForVideo(video, now)
      lms = (result.faceLandmarks as { x: number; y: number; z: number }[][]) || []
    }

    const W = canvas.width
    const H = canvas.height
    const hasFace = lms && lms.length > 0

    if (hasFace) {
      const pts = lms[0]

      const noseY = pts[168].y * H
      stabilityBuffer.current.push(noseY)
      if (stabilityBuffer.current.length > 8) stabilityBuffer.current.shift()
      const mean =
        stabilityBuffer.current.reduce((a, b) => a + b, 0) / stabilityBuffer.current.length
      const variance =
        stabilityBuffer.current.reduce((a, b) => a + (b - mean) ** 2, 0) /
        stabilityBuffer.current.length
      const stable = isSim || variance < 55

      const noseCenterX = pts[1].x
      const centered = isSim || (noseCenterX > 0.14 && noseCenterX < 0.86)

      setFaceDetected(true)
      setLandmarkStable(stable)
      setFaceCenter(centered)

      if (showLandmarksRef.current && !isSim) {
        const mirroredPts = pts.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z, visibility: 1 }))
        const drawUtils = new DrawingUtils(ctx)
        drawUtils.drawConnectors(mirroredPts, FaceLandmarker.FACE_LANDMARKS_TESSELATION, {
          color: "rgba(56,189,248,0.12)",
          lineWidth: 0.5,
        })
        drawUtils.drawConnectors(mirroredPts, FaceLandmarker.FACE_LANDMARKS_FACE_OVAL, {
          color: "rgba(56,189,248,0.38)",
          lineWidth: 1.1,
        })
      }

      const currentProd = activeProductRef.current
      const targetPose = estimate3DPoseFromLandmarks(
        pts,
        W,
        H,
        currentProd.arAnchor,
        sizeScaleRef.current,
        userXOffsetRef.current,
        userYOffsetRef.current,
        wristPosRef.current,
        {
          videoElement: video,
          isSimulating: isSim,
          timeSec: now * 0.001,
          pointerActive: isDraggingCanvas.current,
          modelType: currentProd.model3dType,
        }
      )

      const isApparel = currentProd.arAnchor === "body-torso"
      const justRecoveredTorso =
        isApparel &&
        targetPose.torsoDetected &&
        smoothedPoseRef.current &&
        !smoothedPoseRef.current.torsoDetected

      const prevValid =
        smoothedPoseRef.current &&
        Number.isFinite(smoothedPoseRef.current.cx) &&
        Number.isFinite(smoothedPoseRef.current.cy)

      // Adaptive velocity-sensitive EMA filter: responsive when moving, rock-steady when still!
      if (!prevValid || justRecoveredTorso) {
        smoothedPoseRef.current = targetPose
      } else {
        const prev = smoothedPoseRef.current!
        const motionDelta =
          Math.hypot(targetPose.cx - prev.cx, targetPose.cy - prev.cy) / Math.max(1, W) +
          Math.abs(targetPose.yaw - prev.yaw) * 0.8 +
          Math.abs(targetPose.pitch - prev.pitch) * 0.8 +
          Math.abs(targetPose.roll - prev.roll) * 0.8
        const alpha = Number.isFinite(motionDelta) ? Math.min(0.75, Math.max(0.32, motionDelta * 8.5)) : 0.5

        smoothedPoseRef.current = {
          cx: prev.cx + (targetPose.cx - prev.cx) * alpha,
          cy: prev.cy + (targetPose.cy - prev.cy) * alpha,
          scale: prev.scale + (targetPose.scale - prev.scale) * alpha,
          pxPerCmX:
            (prev.pxPerCmX ?? targetPose.pxPerCmX ?? 12) +
            ((targetPose.pxPerCmX ?? 12) - (prev.pxPerCmX ?? targetPose.pxPerCmX ?? 12)) * alpha,
          pxPerCmY:
            (prev.pxPerCmY ?? targetPose.pxPerCmY ?? 12) +
            ((targetPose.pxPerCmY ?? 12) - (prev.pxPerCmY ?? targetPose.pxPerCmY ?? 12)) * alpha,
          pxPerCm:
            (prev.pxPerCm ?? targetPose.pxPerCm ?? 12) +
            ((targetPose.pxPerCm ?? 12) - (prev.pxPerCm ?? targetPose.pxPerCm ?? 12)) * alpha,
          sizeScale: targetPose.sizeScale,
          userScale: 1.0,
          yaw: prev.yaw + (targetPose.yaw - prev.yaw) * alpha,
          pitch: prev.pitch + (targetPose.pitch - prev.pitch) * alpha,
          roll: prev.roll + (targetPose.roll - prev.roll) * alpha,
          depthZ: prev.depthZ + (targetPose.depthZ - prev.depthZ) * alpha,
          anchors: targetPose.anchors,
          armTracking: targetPose.armTracking,
          torsoDetected: targetPose.torsoDetected,
        }
      }

      const activePose = smoothedPoseRef.current
      setPoseTelemetry({
        yaw: Math.round((activePose.yaw * 180) / Math.PI),
        pitch: Math.round((activePose.pitch * 180) / Math.PI),
        roll: Math.round((activePose.roll * 180) / Math.PI),
      })

      const armTrack = activePose.armTracking
      setHandDetected(
        !!(
          armTrack &&
          (armTrack.rightScreenArm.detected || armTrack.leftScreenArm.detected)
        )
      )

      // In Simulation Mode, draw articulated mannequin arms & hands so sleeves & watches sit on 3D limbs
      if (isSim && armTrack && (currentProd.arAnchor === "body-torso" || currentProd.arAnchor === "wrist-hand")) {
        ctx.save()
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        const limbW = Math.max(22, (activePose.pxPerCm ?? 11) * 4.8)
        for (const arm of [armTrack.rightScreenArm, armTrack.leftScreenArm]) {
          // Upper arm & forearm mannequin cylinder
          ctx.strokeStyle = "#475569"
          ctx.lineWidth = limbW
          ctx.beginPath()
          ctx.moveTo(arm.shoulderPx.x, arm.shoulderPx.y)
          ctx.lineTo(arm.elbowPx.x, arm.elbowPx.y)
          ctx.lineTo(arm.wristPx.x, arm.wristPx.y)
          ctx.stroke()

          // Sculpted mannequin hand palm
          ctx.fillStyle = "#64748b"
          ctx.beginPath()
          ctx.arc(arm.handPx.x, arm.handPx.y, limbW * 0.48, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }

      // High-Precision Hand & Arm Skeleton HUD (Titik-Titik Detail & Akurat)
      if (showLandmarksRef.current && armTrack) {
        ctx.save()
        ctx.lineCap = "round"
        ctx.lineJoin = "round"

        // Torso Landmarks (11=Left Shoulder, 12=Right Shoulder, 23=Left Hip, 24=Right Hip, Torso Center)
        if (armTrack.torsoTracking?.detected && currentProd.arAnchor === "body-torso") {
          const tt = armTrack.torsoTracking
          ctx.strokeStyle = "rgba(56, 189, 248, 0.65)"
          ctx.lineWidth = 1.8
          ctx.beginPath()
          // Shoulder line
          ctx.moveTo(tt.leftShoulder.x, tt.leftShoulder.y)
          ctx.lineTo(tt.rightShoulder.x, tt.rightShoulder.y)
          // Hip line
          ctx.moveTo(tt.leftHip.x, tt.leftHip.y)
          ctx.lineTo(tt.rightHip.x, tt.rightHip.y)
          // Torso spine
          ctx.moveTo(tt.shoulderCenter.x, tt.shoulderCenter.y)
          ctx.lineTo(tt.hipCenter.x, tt.hipCenter.y)
          ctx.stroke()

          // Draw landmark dots (11, 12, 23, 24)
          for (const pt of [tt.leftShoulder, tt.rightShoulder, tt.leftHip, tt.rightHip]) {
            ctx.fillStyle = "#38bdf8"
            ctx.beginPath()
            ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2)
            ctx.fill()
          }
          // Torso center anchor
          ctx.fillStyle = "#34d399"
          ctx.beginPath()
          ctx.arc(tt.torsoCenter.x, tt.torsoCenter.y, 4.5, 0, Math.PI * 2)
          ctx.fill()
          // Shoulder midpoint garment anchor (exact symmetry center)
          ctx.fillStyle = "#38bdf8"
          ctx.beginPath()
          ctx.arc(tt.shoulderCenter.x, tt.shoulderCenter.y, 4.5, 0, Math.PI * 2)
          ctx.fill()
        }

        // 1. Draw Articulated Arm Skeletons & Volumetric Muscle Shaft Tracking (Bahu, Bisep, Trisep, Siku, Forearm, Pergelangan)
        for (const arm of [armTrack.rightScreenArm, armTrack.leftScreenArm]) {
          if (arm.detected || isSim) {
            const an = arm.anatomicalNodes

            // A. Volumetric Muscle Shaft Contours (Batangan Lengan Atas & Bawah)
            if (an) {
              // Outer Contour: Deltoid -> Trisep -> Siku Luar -> Brachioradialis -> Extensor -> Radius
              ctx.strokeStyle = "rgba(56, 189, 248, 0.42)"
              ctx.lineWidth = 1.4
              ctx.setLineDash([3, 3])
              ctx.beginPath()
              ctx.moveTo(an.deltoidPx.x, an.deltoidPx.y)
              ctx.lineTo(an.tricepPx.x, an.tricepPx.y)
              ctx.lineTo(an.lateralElbowPx.x, an.lateralElbowPx.y)
              ctx.lineTo(an.brachioradialisPx.x, an.brachioradialisPx.y)
              ctx.lineTo(an.extensorPx.x, an.extensorPx.y)
              ctx.lineTo(an.radiusWristPx.x, an.radiusWristPx.y)
              ctx.stroke()

              // Inner Contour: Bahu Medial -> Bisep -> Siku Dalam -> Fleksor -> Ulna
              ctx.strokeStyle = "rgba(16, 185, 129, 0.42)"
              ctx.beginPath()
              ctx.moveTo(arm.shoulderPx.x, arm.shoulderPx.y)
              ctx.lineTo(an.bicepPx.x, an.bicepPx.y)
              ctx.lineTo(an.medialElbowPx.x, an.medialElbowPx.y)
              ctx.lineTo(an.flexorPx.x, an.flexorPx.y)
              ctx.lineTo(an.ulnaWristPx.x, an.ulnaWristPx.y)
              ctx.stroke()
              ctx.setLineDash([])

              // B. Cross-Sectional Volumetric Girth Rings (Lingkar Batangan Bisep/Trisep & Forearm)
              // Upper arm cross-ring (Bisep <-> Trisep)
              const uMidX = (an.bicepPx.x + an.tricepPx.x) * 0.5
              const uMidY = (an.bicepPx.y + an.tricepPx.y) * 0.5
              const uRingRx = Math.hypot(an.bicepPx.x - an.tricepPx.x, an.bicepPx.y - an.tricepPx.y) * 0.5
              const uRingAngle = Math.atan2(an.tricepPx.y - an.bicepPx.y, an.tricepPx.x - an.bicepPx.x)
              ctx.save()
              ctx.translate(uMidX, uMidY)
              ctx.rotate(uRingAngle)
              ctx.fillStyle = "rgba(56, 189, 248, 0.08)"
              ctx.strokeStyle = "rgba(56, 189, 248, 0.55)"
              ctx.lineWidth = 1.2
              ctx.beginPath()
              ctx.ellipse(0, 0, uRingRx, Math.max(4, uRingRx * 0.32), 0, 0, Math.PI * 2)
              ctx.fill()
              ctx.stroke()
              ctx.restore()

              // Forearm cross-ring (Brachioradialis <-> Fleksor)
              const fMidX = (an.brachioradialisPx.x + an.flexorPx.x) * 0.5
              const fMidY = (an.brachioradialisPx.y + an.flexorPx.y) * 0.5
              const fRingRx = Math.hypot(an.brachioradialisPx.x - an.flexorPx.x, an.brachioradialisPx.y - an.flexorPx.y) * 0.5
              const fRingAngle = Math.atan2(an.brachioradialisPx.y - an.flexorPx.y, an.brachioradialisPx.x - an.flexorPx.x)
              ctx.save()
              ctx.translate(fMidX, fMidY)
              ctx.rotate(fRingAngle)
              ctx.fillStyle = "rgba(16, 185, 129, 0.08)"
              ctx.strokeStyle = "rgba(16, 185, 129, 0.55)"
              ctx.lineWidth = 1.2
              ctx.beginPath()
              ctx.ellipse(0, 0, fRingRx, Math.max(3.5, fRingRx * 0.3), 0, 0, Math.PI * 2)
              ctx.fill()
              ctx.stroke()
              ctx.restore()

              // C. Volumetric Muscle Landmark Nodes (Bisep, Trisep, Deltoid, Brachioradialis)
              const MUSCLE_NODES = [
                { pt: an.bicepPx,            name: "Bisep",            color: "#38bdf8", glow: "rgba(56, 189, 248, 0.35)", r: 3.4 },
                { pt: an.tricepPx,           name: "Trisep",           color: "#818cf8", glow: "rgba(129, 140, 248, 0.35)", r: 3.4 },
                { pt: an.deltoidPx,          name: "Deltoid",          color: "#38bdf8", glow: "rgba(56, 189, 248, 0.3)", r: 3.2 },
                { pt: an.brachioradialisPx,  name: "Brachioradialis",  color: "#34d399", glow: "rgba(52, 211, 153, 0.35)", r: 3.4 },
                { pt: an.lateralElbowPx,     name: "Siku (Luar)",      color: "#60a5fa", glow: "rgba(96, 165, 250, 0.25)", r: 2.8 },
                { pt: an.medialElbowPx,      name: "Siku (Dalam)",     color: "#34d399", glow: "rgba(52, 211, 153, 0.25)", r: 2.8 },
                { pt: an.radiusWristPx,      name: "Radius",           color: "#38bdf8", glow: "rgba(56, 189, 248, 0.25)", r: 2.6 },
                { pt: an.ulnaWristPx,        name: "Ulna",             color: "#34d399", glow: "rgba(52, 211, 153, 0.25)", r: 2.6 },
              ]

              for (const mNode of MUSCLE_NODES) {
                // Outer glow
                ctx.fillStyle = mNode.glow
                ctx.beginPath()
                ctx.arc(mNode.pt.x, mNode.pt.y, mNode.r * 2.2, 0, Math.PI * 2)
                ctx.fill()
                // Center solid
                ctx.fillStyle = mNode.color
                ctx.beginPath()
                ctx.arc(mNode.pt.x, mNode.pt.y, mNode.r, 0, Math.PI * 2)
                ctx.fill()
                ctx.strokeStyle = "#0f172a"
                ctx.lineWidth = 0.8
                ctx.stroke()
              }

              // Mini Badges for Primary Muscle Bellies (Bisep, Trisep, Brachioradialis)
              ctx.font = "600 8px monospace"
              for (const badge of [
                { pt: an.bicepPx, label: "Bisep", col: "#38bdf8", dx: arm.side === 1 ? -36 : 10 },
                { pt: an.tricepPx, label: "Trisep", col: "#818cf8", dx: arm.side === 1 ? 10 : -40 },
                { pt: an.brachioradialisPx, label: "Brachio", col: "#34d399", dx: arm.side === 1 ? 10 : -44 },
              ]) {
                const bw = ctx.measureText(badge.label).width + 8
                const bx = badge.pt.x + badge.dx
                const by = badge.pt.y - 6
                ctx.fillStyle = "rgba(15, 23, 42, 0.82)"
                ctx.strokeStyle = badge.col
                ctx.lineWidth = 0.8
                ctx.beginPath()
                ctx.roundRect(bx, by, bw, 13, 3)
                ctx.fill()
                ctx.stroke()
                ctx.fillStyle = badge.col
                ctx.fillText(badge.label, bx + 4, by + 9.5)
              }
            }

            // Upper Arm Bone Line (Bahu -> Siku)
            ctx.strokeStyle = "rgba(56, 189, 248, 0.85)"
            ctx.lineWidth = 2.8
            ctx.beginPath()
            ctx.moveTo(arm.shoulderPx.x, arm.shoulderPx.y)
            ctx.lineTo(arm.elbowPx.x, arm.elbowPx.y)
            ctx.stroke()

            // Forearm Bone Line (Siku -> Pergelangan)
            ctx.strokeStyle = "rgba(56, 189, 248, 0.95)"
            ctx.lineWidth = 2.8
            ctx.beginPath()
            ctx.moveTo(arm.elbowPx.x, arm.elbowPx.y)
            ctx.lineTo(arm.wristPx.x, arm.wristPx.y)
            ctx.stroke()

            // Shoulder Joint Node
            ctx.fillStyle = "rgba(56, 189, 248, 0.25)"
            ctx.beginPath()
            ctx.arc(arm.shoulderPx.x, arm.shoulderPx.y, 8, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = "#38bdf8"
            ctx.beginPath()
            ctx.arc(arm.shoulderPx.x, arm.shoulderPx.y, 4, 0, Math.PI * 2)
            ctx.fill()

            // Shoulder label
            const shLabel = arm.side === 1 ? "Bahu (R)" : "Bahu (L)"
            ctx.font = "600 9px monospace"
            ctx.fillStyle = "rgba(56, 189, 248, 0.85)"
            ctx.fillText(shLabel, arm.shoulderPx.x - 18, arm.shoulderPx.y - 10)

            // Precision Elbow Joint Node (Real Pose Vision or Infallible IK)
            const isReal = arm.isRealElbow
            // Outer radar glow
            ctx.fillStyle = isReal ? "rgba(16, 185, 129, 0.25)" : "rgba(56, 189, 248, 0.22)"
            ctx.beginPath()
            ctx.arc(arm.elbowPx.x, arm.elbowPx.y, 12, 0, Math.PI * 2)
            ctx.fill()
            // Intermediate precision ring
            ctx.strokeStyle = isReal ? "rgba(16, 185, 129, 0.9)" : "rgba(56, 189, 248, 0.8)"
            ctx.lineWidth = 1.6
            ctx.beginPath()
            ctx.arc(arm.elbowPx.x, arm.elbowPx.y, 7.5, 0, Math.PI * 2)
            ctx.stroke()
            // Solid center nucleus
            ctx.fillStyle = isReal ? "#10b981" : "#38bdf8"
            ctx.beginPath()
            ctx.arc(arm.elbowPx.x, arm.elbowPx.y, 4, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = "#ffffff"
            ctx.beginPath()
            ctx.arc(arm.elbowPx.x, arm.elbowPx.y, 1.5, 0, Math.PI * 2)
            ctx.fill()

            // Anatomical Elbow Flexion Angle Badge
            const deg = arm.elbowAngleDeg ?? 0
            const sideName = arm.side === 1 ? "Siku (R)" : "Siku (L)"
            const badgeText = isReal ? `${sideName}: ${deg}° ● 3D Vision` : `${sideName}: ${deg}° ● IK Lock`
            ctx.font = "600 9.5px monospace"
            const textWidth = ctx.measureText(badgeText).width
            const badgeX = arm.elbowPx.x + (arm.side === 1 ? 16 : -textWidth - 22)
            const badgeY = arm.elbowPx.y - 8

            ctx.fillStyle = "rgba(15, 23, 42, 0.9)"
            ctx.strokeStyle = isReal ? "rgba(16, 185, 129, 0.85)" : "rgba(56, 189, 248, 0.6)"
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.roundRect(badgeX - 4, badgeY - 10, textWidth + 8, 17, 4)
            ctx.fill()
            ctx.stroke()

            ctx.fillStyle = isReal ? "#34d399" : "#7dd3fc"
            ctx.fillText(badgeText, badgeX, badgeY + 2.5)

            // Wrist Precision Target Reticle & Orientation Dial
            ctx.strokeStyle = "rgba(16, 185, 129, 0.95)"
            ctx.lineWidth = 1.8
            ctx.beginPath()
            ctx.arc(arm.wristPx.x, arm.wristPx.y, 10.5, 0, Math.PI * 2)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(arm.wristPx.x, arm.wristPx.y, 4.5, 0, Math.PI * 2)
            ctx.stroke()

            // Directional crosshairs with orientation tick along forearm
            const fAngle = arm.forearmAngle ?? Math.PI / 2
            const cosF = Math.cos(fAngle)
            const sinF = Math.sin(fAngle)
            ctx.strokeStyle = "rgba(52, 211, 153, 0.95)"
            ctx.lineWidth = 1.6
            ctx.beginPath()
            // Forward orientation needle pointing along forearm to hand
            ctx.moveTo(arm.wristPx.x, arm.wristPx.y)
            ctx.lineTo(arm.wristPx.x + cosF * 17, arm.wristPx.y + sinF * 17)
            // Lateral tick marks
            ctx.moveTo(arm.wristPx.x - sinF * 10, arm.wristPx.y + cosF * 10)
            ctx.lineTo(arm.wristPx.x + sinF * 10, arm.wristPx.y - cosF * 10)
            ctx.stroke()

            // Wrist label & rotational orientation readout
            const wristLabel = arm.side === 1 ? "Pergelangan (R)" : "Pergelangan (L)"
            const rotDeg = Math.round((fAngle * 180) / Math.PI)
            ctx.font = "600 8.5px monospace"
            ctx.fillStyle = "#34d399"
            ctx.fillText(`${wristLabel} · ${rotDeg}°`, arm.wristPx.x - 34, arm.wristPx.y + 20)
          }
        }

        // 2. Draw Full 21 Hand Landmarks & 3D Volumetric Hand Skeleton / Mesh Facets
        if (armTrack.hands && armTrack.hands.length > 0) {
          const FINGER_CHAINS = [
            [0, 1, 2, 3, 4],       // Thumb
            [0, 5, 6, 7, 8],       // Index
            [0, 9, 10, 11, 12],    // Middle
            [0, 13, 14, 15, 16],   // Ring
            [0, 17, 18, 19, 20],   // Pinky
          ]
          const PALM_BRIDGE = [5, 9, 13, 17, 0]

          for (const hand of armTrack.hands) {
            const lms = hand.landmarks
            if (!lms || lms.length < 21) continue

            // Dynamic Fit Scaling: Keypoints scale smoothly to match hand size and camera distance
            const wristPt = lms[0]
            const midMcpPt = lms[9]
            const palmSpanPx = Math.hypot(midMcpPt.x - wristPt.x, midMcpPt.y - wristPt.y) || 60
            const fitScale = Math.min(1.85, Math.max(0.62, palmSpanPx / 68))

            // A. 3D Hand Mapping: Translucent 3D Palm Facets with Depth Illumination
            const PALM_FACETS = [
              [0, 1, 5],     // Thenar / thumb web
              [0, 5, 9],     // Radial palm
              [0, 9, 13],    // Central palm
              [0, 13, 17],   // Hypothenar
            ]

            const isOuter = hand.handSurface === "outer"
            const facetBaseAlpha = isOuter ? 0.14 : 0.11

            for (const facet of PALM_FACETS) {
              const pA = lms[facet[0]]
              const pB = lms[facet[1]]
              const pC = lms[facet[2]]
              const avgZ = ((pA.z ?? 0) + (pB.z ?? 0) + (pC.z ?? 0)) / 3
              // Depth-shaded illumination: closer facet is brighter
              const depthFactor = Math.min(1.5, Math.max(0.6, 1.0 - avgZ * 2.2))
              const alpha = Math.min(0.28, facetBaseAlpha * depthFactor)

              ctx.fillStyle = isOuter ? `rgba(16, 185, 129, ${alpha.toFixed(3)})` : `rgba(56, 189, 248, ${alpha.toFixed(3)})`
              ctx.strokeStyle = isOuter ? "rgba(52, 211, 153, 0.35)" : "rgba(56, 189, 248, 0.35)"
              ctx.lineWidth = 1.0 * fitScale
              ctx.beginPath()
              ctx.moveTo(pA.x, pA.y)
              ctx.lineTo(pB.x, pB.y)
              ctx.lineTo(pC.x, pC.y)
              ctx.closePath()
              ctx.fill()
              ctx.stroke()
            }

            // B. 3D Cylindrical Volumetric Finger Bones (Base Shadow + Specular Glint Tube)
            for (const chain of FINGER_CHAINS) {
              for (let ci = 0; ci < chain.length - 1; ci++) {
                const ptA = lms[chain[ci]]
                const ptB = lms[chain[ci + 1]]

                // 3D cylindrical base tube
                ctx.strokeStyle = isOuter ? "rgba(16, 185, 129, 0.72)" : "rgba(56, 189, 248, 0.75)"
                ctx.lineWidth = 2.4 * fitScale
                ctx.beginPath()
                ctx.moveTo(ptA.x, ptA.y)
                ctx.lineTo(ptB.x, ptB.y)
                ctx.stroke()

                // 3D upper specular highlight line (tubular shine)
                ctx.strokeStyle = "#e0f2fe"
                ctx.lineWidth = 0.85 * fitScale
                ctx.beginPath()
                ctx.moveTo(ptA.x - 0.4 * fitScale, ptA.y - 0.4 * fitScale)
                ctx.lineTo(ptB.x - 0.4 * fitScale, ptB.y - 0.4 * fitScale)
                ctx.stroke()
              }
            }

            // C. Draw Knuckle Palm Bridge Arch
            ctx.strokeStyle = isOuter ? "rgba(52, 211, 153, 0.55)" : "rgba(56, 189, 248, 0.55)"
            ctx.lineWidth = 1.4 * fitScale
            ctx.beginPath()
            ctx.moveTo(lms[PALM_BRIDGE[0]].x, lms[PALM_BRIDGE[0]].y)
            for (let pi = 1; pi < PALM_BRIDGE.length; pi++) {
              ctx.lineTo(lms[PALM_BRIDGE[pi]].x, lms[PALM_BRIDGE[pi]].y)
            }
            ctx.stroke()

            // D. 3D Depth-Modulated Joint Micro-Dots (21 Points Fitted to Hand)
            for (let j = 0; j < 21; j++) {
              const pt = lms[j]
              const isTip = j === 4 || j === 8 || j === 12 || j === 16 || j === 20
              const isWrist = j === 0
              const isMcp = j === 5 || j === 9 || j === 13 || j === 17
              const zVal = pt.z ?? 0
              // 3D perspective depth scaling
              const zScale = Math.min(1.3, Math.max(0.75, 1.0 - zVal * 1.8))

              if (isTip) {
                // Fingertip Node (3D Spherical Glint)
                const haloR = 5.8 * fitScale * zScale
                const coreR = 3.4 * fitScale * zScale
                ctx.fillStyle = "rgba(52, 211, 153, 0.32)"
                ctx.beginPath()
                ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2)
                ctx.fill()
                ctx.fillStyle = "#34d399"
                ctx.beginPath()
                ctx.arc(pt.x, pt.y, coreR, 0, Math.PI * 2)
                ctx.fill()
                // 3D Specular reflection point
                ctx.fillStyle = "#ffffff"
                ctx.beginPath()
                ctx.arc(pt.x - coreR * 0.32, pt.y - coreR * 0.32, coreR * 0.35, 0, Math.PI * 2)
                ctx.fill()
              } else if (isWrist) {
                // Wrist Base Node
                const wR = 5.0 * fitScale * zScale
                ctx.fillStyle = "#10b981"
                ctx.beginPath()
                ctx.arc(pt.x, pt.y, wR, 0, Math.PI * 2)
                ctx.fill()
                ctx.strokeStyle = "#ffffff"
                ctx.lineWidth = 1 * fitScale
                ctx.stroke()
              } else if (isMcp) {
                // Knuckle MCP Node
                const mR = 3.0 * fitScale * zScale
                ctx.fillStyle = isOuter ? "#34d399" : "#38bdf8"
                ctx.beginPath()
                ctx.arc(pt.x, pt.y, mR, 0, Math.PI * 2)
                ctx.fill()
                ctx.strokeStyle = "#0f172a"
                ctx.lineWidth = 0.8 * fitScale
                ctx.stroke()
              } else {
                // Finger Joint Node
                const jR = 2.2 * fitScale * zScale
                ctx.fillStyle = "#38bdf8"
                ctx.beginPath()
                ctx.arc(pt.x, pt.y, jR, 0, Math.PI * 2)
                ctx.fill()
                ctx.strokeStyle = "#0f172a"
                ctx.lineWidth = 0.8 * fitScale
                ctx.stroke()
              }
            }

            // E. Sub-Pixel Hand Surface & Alignment Pill (Inner vs Outer Recognition)
            const mcp = lms[9]
            const surface = hand.handSurface
            const surfaceText =
              surface === "outer"
                ? `Punggung (Luar) · ${hand.pronationAngleDeg}°`
                : surface === "inner"
                  ? `Telapak (Dalam) · ${hand.pronationAngleDeg}°`
                  : `Sisi Samping · ${hand.pronationAngleDeg}°`

            const pillBorder =
              surface === "outer"
                ? "rgba(16, 185, 129, 0.9)"
                : surface === "inner"
                  ? "rgba(56, 189, 248, 0.9)"
                  : "rgba(245, 158, 11, 0.9)"

            const pillTextColor =
              surface === "outer"
                ? "#34d399"
                : surface === "inner"
                  ? "#7dd3fc"
                  : "#fde047"

            ctx.font = "600 8.5px monospace"
            const labelW = ctx.measureText(surfaceText).width
            const pillW = labelW + 18
            const pillX = mcp.x - pillW * 0.5
            const pillY = mcp.y - 24

            ctx.fillStyle = "rgba(15, 23, 42, 0.92)"
            ctx.strokeStyle = pillBorder
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.roundRect(pillX, pillY, pillW, 16, 4)
            ctx.fill()
            ctx.stroke()

            // Small status dot
            ctx.fillStyle = pillTextColor
            ctx.beginPath()
            ctx.arc(pillX + 8, pillY + 8, 2.5, 0, Math.PI * 2)
            ctx.fill()

            ctx.fillText(surfaceText, pillX + 14, pillY + 11)
          }
        }

        ctx.restore()
      }

      if (activePose.anchors) {
        setBiometricFit({
          faceShape: activePose.anchors.faceShape,
          recommendedSize: activePose.anchors.recommendedSize,
          faceWidthPx: activePose.anchors.faceWidthPx,
        })

        // Draw subtle Anatomical Lock Points when Landmark view is ON
        if (showLandmarksRef.current) {
          const anc = activePose.anchors
          ctx.save()
          ctx.strokeStyle = "rgba(56, 189, 248, 0.45)"
          ctx.lineWidth = 1
          ctx.setLineDash([4, 4])
          ctx.beginPath()
          ctx.moveTo(anc.leftTemple.x, anc.leftTemple.y)
          ctx.lineTo(anc.sellion.x, anc.sellion.y)
          ctx.lineTo(anc.rightTemple.x, anc.rightTemple.y)
          ctx.stroke()
          ctx.setLineDash([])

          for (const pt of [anc.sellion, anc.leftTemple, anc.rightTemple, anc.forehead]) {
            ctx.fillStyle = "#38bdf8"
            ctx.beginPath()
            ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.restore()
        }
      }

      // Render Photorealistic Three.js WebGL PBR Mesh Overlay onto Canvas!
      const vObj = variantRef.current
      const cmpMode = compareModeRef.current

      // Body loss: Hide shirt if torso is lost
      const isApparelAnchor = currentProd.arAnchor === "body-torso"
      const isTorsoVisible = !isApparelAnchor || activePose.torsoDetected !== false

      if (isTorsoVisible) {
        if (cmpMode === "off") {
          render3DMeshOnCanvas(ctx, currentProd.model3dType, activePose, {
            primaryColor: vObj?.value || "#181b20",
            secondaryColor: vObj?.secondaryColor || "#334155",
            detailColor: vObj?.detailColor || "#38bdf8",
            variantName: vObj?.name,
            timeMs: Date.now(),
            wireframe: wireframe3DRef.current,
            enableHeadOcclusion: true,
            drawGizmo: true,
          })
        } else {
          const splitX = Math.round(W * 0.5)
          if (cmpMode === "variant") {
            const altVariant =
              currentProd.variants.find((v) => v.name !== vObj?.name) || currentProd.variants[0]
            ctx.save()
            ctx.beginPath()
            ctx.rect(0, 0, splitX, H)
            ctx.clip()
            render3DMeshOnCanvas(ctx, currentProd.model3dType, activePose, {
              primaryColor: altVariant?.value || "#475569",
              secondaryColor: altVariant?.secondaryColor || "#334155",
              detailColor: altVariant?.detailColor || "#38bdf8",
              variantName: altVariant?.name,
              timeMs: Date.now(),
              wireframe: wireframe3DRef.current,
              enableHeadOcclusion: true,
              drawGizmo: false,
            })
            ctx.restore()
          }

          // Right half: active selected variant 3D overlay
          ctx.save()
          ctx.beginPath()
          ctx.rect(splitX, 0, W - splitX, H)
          ctx.clip()
          render3DMeshOnCanvas(ctx, currentProd.model3dType, activePose, {
            primaryColor: vObj?.value || "#181b20",
            secondaryColor: vObj?.secondaryColor || "#334155",
            detailColor: vObj?.detailColor || "#38bdf8",
            variantName: vObj?.name,
            timeMs: Date.now(),
            wireframe: wireframe3DRef.current,
            enableHeadOcclusion: true,
            drawGizmo: false,
          })
          ctx.restore()

          // Crisp Split-View Divider Line & Badges
          ctx.save()
          ctx.strokeStyle = "rgba(255, 255, 255, 0.85)"
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(splitX, 0)
          ctx.lineTo(splitX, H)
          ctx.stroke()

          // Split handle circle
          ctx.fillStyle = "#0f172a"
          ctx.beginPath()
          ctx.arc(splitX, H * 0.46, 14, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = "#38bdf8"
          ctx.lineWidth = 2
          ctx.stroke()
          ctx.fillStyle = "#ffffff"
          ctx.font = "700 10px 'Manrope', sans-serif"
          ctx.textAlign = "center"
          ctx.fillText("↔", splitX, H * 0.46 + 3.5)
          ctx.restore()
        }
      }


    } else {
      setFaceDetected(false)
      setLandmarkStable(false)
      setFaceCenter(false)
      setHandDetected(false)
      stabilityBuffer.current = []
    }

    const elapsedMs = Math.max(4, Math.round(performance.now() - frameStart))
    setLatencyMs(elapsedMs)
    onUpdateMetrics(currentFps, elapsedMs)

    animFrameRef.current = requestAnimationFrame(renderLoop)
  }, [onUpdateMetrics])

  // ── Initialize Camera & MediaPipe ─────────────────────────────────────────
  useEffect(() => {
    let cancelled = false

    if (simulationMode) {
      stopCamera()
      setCameraState("active")
      return
    }

    setCameraState("loading")
    setErrorMessage("")

    async function init() {
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
          audio: false,
        })
      } catch (camErr) {
        console.warn("Camera unavailable or denied, offering 3D Simulation Mode:", camErr)
        if (!cancelled) {
          setCameraState("denied")
        }
        return
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream

      const video = videoRef.current
      if (!video) return
      video.srcObject = stream
      await new Promise<void>((resolve) => {
        if (video.readyState >= 1) {
          resolve()
        } else {
          video.onloadedmetadata = () => resolve()
          setTimeout(resolve, 1500)
        }
      })
      try {
        await video.play()
      } catch (playErr) {
        console.warn("Video play warning:", playErr)
      }

      try {
        const origin = typeof window !== "undefined" ? window.location.origin : ""
        let vision: any
        try {
          vision = await FilesetResolver.forVisionTasks(origin)
          if (vision?.wasmLoaderPath && vision.wasmLoaderPath.startsWith("//")) {
            vision.wasmLoaderPath = origin + vision.wasmLoaderPath.slice(1)
          }
          if (vision?.wasmBinaryPath && vision.wasmBinaryPath.startsWith("//")) {
            vision.wasmBinaryPath = origin + vision.wasmBinaryPath.slice(1)
          }
        } catch {
          vision = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0/wasm"
          )
        }

        let modelBuffer: Uint8Array | null = null
        try {
          const modelRes = await fetch(`${origin}/face_landmarker.task`)
          if (modelRes.ok) {
            const arrayBuf = await modelRes.arrayBuffer()
            modelBuffer = new Uint8Array(arrayBuf)
          }
        } catch {
          // fallback to CDN if local buffer fails
        }

        let landmarker: FaceLandmarker | null = null
        if (modelBuffer) {
          try {
            landmarker = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetBuffer: modelBuffer, delegate: "GPU" },
              runningMode: "VIDEO",
              numFaces: 1,
            })
          } catch {
            landmarker = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetBuffer: modelBuffer, delegate: "CPU" },
              runningMode: "VIDEO",
              numFaces: 1,
            })
          }
        } else {
          try {
            landmarker = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate: "GPU" },
              runningMode: "VIDEO",
              numFaces: 1,
            })
          } catch {
            landmarker = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate: "CPU" },
              runningMode: "VIDEO",
              numFaces: 1,
            })
          }
        }

        if (cancelled) {
          landmarker?.close()
          return
        }
        landmarkerRef.current = landmarker

        // Initialise full multi-tier vision tracking (PoseLandmarker + HandLandmarker 21-keypoint)
        // Uses the same `vision` FilesetResolver already created above.
        // Non-blocking: failures fall back to YCbCr CV approach automatically.
        if (!cancelled) {
          handArmTracker.initVision(vision).catch(() => {
            // Silently fall back to CV blob approach
          })
        }

        if (!cancelled) setCameraState("active")
      } catch (err: any) {
        console.error("FaceLandmarker init error:", err)
        if (!cancelled) {
          setErrorMessage(err?.message || "Gagal menginisialisasi MediaPipe Face Landmarker.")
          setCameraState("error")
        }
      }
    }

    init()
    return () => {
      cancelled = true
      stopCamera()
      if (landmarkerRef.current) {
        landmarkerRef.current.close()
        landmarkerRef.current = null
      }
      // Release HandLandmarker resources
      handArmTracker.closeHandLandmarker()
    }
  }, [stopCamera, retryCount, simulationMode])

  useEffect(() => {
    if (cameraState === "active") {
      animFrameRef.current = requestAnimationFrame(renderLoop)
    }
    return () => cancelAnimationFrame(animFrameRef.current)
  }, [cameraState, renderLoop])

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = (e.clientX - rect.left) / rect.width
    const ny = (e.clientY - rect.top) / rect.height
    isDraggingCanvas.current = true
    if (product.arAnchor === "wrist-hand" || product.arAnchor === "body-torso") {
      setWristPos({
        x: Math.max(0.08, Math.min(0.92, nx)),
        y: Math.max(0.15, Math.min(0.9, ny)),
      })
    } else if (simulationMode) {
      setSimAutoPan(false)
      simRotRef.current = {
        yaw: (nx - 0.5) * 1.3,
        pitch: (ny - 0.4) * 0.9,
        roll: 0,
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDraggingCanvas.current) return
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = (e.clientX - rect.left) / rect.width
    const ny = (e.clientY - rect.top) / rect.height
    if (product.arAnchor === "wrist-hand" || product.arAnchor === "body-torso") {
      setWristPos({
        x: Math.max(0.08, Math.min(0.92, nx)),
        y: Math.max(0.15, Math.min(0.9, ny)),
      })
    } else if (simulationMode) {
      setSimAutoPan(false)
      simRotRef.current = {
        yaw: (nx - 0.5) * 1.3,
        pitch: (ny - 0.4) * 0.9,
        roll: 0,
      }
    }
  }

  const handleCanvasPointerUp = () => {
    isDraggingCanvas.current = false
  }

  // Real Snapshot Capture with Watermark & Gallery Storage
  const handleCapture = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const offscreen = document.createElement("canvas")
      offscreen.width = canvas.width
      offscreen.height = canvas.height
      const octx = offscreen.getContext("2d")
      if (octx) {
        octx.drawImage(canvas, 0, 0)
        octx.fillStyle = "rgba(15, 23, 42, 0.82)"
        octx.fillRect(0, offscreen.height - 48, offscreen.width, 48)
        octx.fillStyle = "#ffffff"
        octx.font = "700 15px 'DM Sans', sans-serif"
        octx.fillText(
          `VisionFit 3D · ${product.name} (${selectedVariant} · ${selectedSize})`,
          20,
          offscreen.height - 19
        )
        octx.fillStyle = "#38bdf8"
        octx.textAlign = "right"
        octx.fillText(product.price, offscreen.width - 20, offscreen.height - 19)

        const dataUrl = offscreen.toDataURL("image/png")
        onSaveSnapshot({
          id: `snap-${Date.now()}`,
          dataUrl,
          productName: product.name,
          variant: selectedVariant,
          size: selectedSize,
          timestamp: new Date().toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        })
      }
    } catch (err) {
      console.warn("Snapshot error:", err)
    }
    setCaptured(true)
    setTimeout(() => setCaptured(false), 1600)
  }

  const handleAddFromAR = (goDirectlyToCart: boolean) => {
    if (goDirectlyToCart) {
      stopCamera()
      addToCartFromAR(product, selectedVariant, selectedSize, true)
    } else {
      addToCartFromAR(product, selectedVariant, selectedSize, false)
      setArToast(`${product.name} (${selectedVariant} · ${selectedSize}) masuk keranjang`)
      setTimeout(() => setArToast(null), 3500)
    }
  }

  const hasRealWarning = !simulationMode && (!faceDetected || !landmarkStable || !faceCenter)
  const totalCartItems = cartItems.reduce((sum, i) => sum + i.quantity, 0)
  const arCatalogList =
    arCategoryFilter === "all"
      ? products
      : products.filter((p) => p.category === arCategoryFilter)

  // Environmental Recovery Notice (Tahap 2.3 HCI Error Prevention & Recovery)
  let envWarningMessage: string | null = null
  if (!simulationMode) {
    if (!faceDetected) {
      envWarningMessage = "Posisikan wajah & bahu di dalam siluet tengah"
    } else if (!faceCenter) {
      envWarningMessage = "Geser sedikit ke tengah kamera agar pelacakan optimal"
    } else if (biometricFit.faceWidthPx < 98) {
      envWarningMessage = "Majukan posisi sedikit lebih dekat ke kamera"
    } else if (biometricFit.faceWidthPx > 325) {
      envWarningMessage = "Mundurkan posisi sedikit agar proporsi terlihat utuh"
    }
  }

  // Complementary product recommendation for 1-tap Try-On (Tahap 4.3)
  const complementaryProduct =
    products.find((p) => p.category !== product.category && p.id !== product.id) || products[0]
  const altCompareVariant =
    product.variants.find((v) => v.name !== selectedVariant) || product.variants[0]

  return (
    <main className="tryon-page">
      <div className="tryon-top">
        <div>
          <button
            className="back-link"
            onClick={() => {
              stopCamera()
              go("detail")
            }}
          >
            <Icon name="back" /> Kembali
          </button>
          <div className="tryon-title">
            Virtual Try-On 3D — <span>{product.name}</span>
          </div>
          <p>
            {product.categoryLabel} · Ukuran <strong>{selectedSize}</strong> (
            {activeSizeObj.measurement})
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`sim-mode-toggle-btn ${simulationMode ? "active" : ""}`}
            onClick={() => setSimulationMode(!simulationMode)}
          >
            <Icon name="cube" size={15} />
            {simulationMode ? "Simulasi 3D: ON" : "Avatar Simulasi 3D"}
          </button>
          <button
            type="button"
            className="ar-top-cart-btn"
            onClick={() => {
              stopCamera()
              go("cart")
            }}
          >
            <Icon name="bag" size={16} />
            <span>Keranjang ({totalCartItems})</span>
          </button>
        </div>
      </div>

      {/* In-AR Quick Product & Category Switcher Bar */}
      <div className="ar-catalog-bar">
        <div className="ar-cat-pills">
          {(["all", "kacamata", "topi", "baju", "jam"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`ar-cat-pill ${arCategoryFilter === cat ? "active" : ""}`}
              onClick={() => setArCategoryFilter(cat)}
            >
              {cat === "all" ? "Semua" : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
        <div className="ar-product-strip">
          {arCatalogList.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ar-product-chip ${item.id === product.id ? "active" : ""}`}
              onClick={() => {
                onSelectProduct(item)
                triggerMicroFeedback(`${item.name} dimuat`)
              }}
            >
              <span
                className="ar-chip-dot"
                style={{ backgroundColor: item.variants[0]?.value || "#2563eb" }}
              />
              <span>{item.name}</span>
              <small>{item.price}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="tryon-layout">
        <div className="camera-column">
          {cameraState === "loading" && (
            <div
              className="camera-preview"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "column",
                gap: 16,
                minHeight: 520,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  border: "3px solid var(--blue)",
                  borderTopColor: "transparent",
                  borderRadius: "50%",
                  animation: "spin 0.8s linear infinite",
                }}
              />
              <span style={{ color: "white", fontWeight: 600, fontSize: 15 }}>
                Menyiapkan Kamera 3D…
              </span>
            </div>
          )}

          {(cameraState === "denied" || cameraState === "error") && (
            <div
              className="camera-preview"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "column",
                gap: 14,
                minHeight: 520,
                padding: 28,
                textAlign: "center",
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  background: "rgba(56, 189, 248, 0.15)",
                  color: "#38bdf8",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="cube" size={32} />
              </div>
              <strong style={{ color: "white", fontSize: 20 }}>Kamera Tidak Tersedia</strong>
              <p
                style={{
                  color: "#cbd5e1",
                  maxWidth: 400,
                  fontSize: 13,
                  margin: 0,
                  lineHeight: 1.6,
                }}
              >
                {errorMessage ||
                  "Gunakan Mode Avatar Simulasi 3D untuk mencoba produk secara interaktif."}
              </p>
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  marginTop: 8,
                  flexWrap: "wrap",
                  justifyContent: "center",
                }}
              >
                <Button onClick={() => setSimulationMode(true)}>
                  <Icon name="cube" /> Buka Simulasi 3D
                </Button>
                <Button variant="secondary" onClick={() => setRetryCount((c) => c + 1)}>
                  <Icon name="camera" /> Coba Kamera Lagi
                </Button>
              </div>
            </div>
          )}

          <video ref={videoRef} style={{ display: "none" }} playsInline muted />

          {/* Active AR 3D Canvas Viewport */}
          <div
            className="camera-preview"
            style={{
              display: cameraState === "active" ? "block" : "none",
              position: "relative",
              padding: 0,
              overflow: "hidden",
              height: 580,
            }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
                cursor:
                  product.arAnchor === "wrist-hand" ||
                  product.arAnchor === "body-torso" ||
                  simulationMode
                    ? "grab"
                    : "default",
              }}
            />

            <div className="camera-label">
              <span className={hasRealWarning ? "orange-dot" : "live-dot"} />
              <span>
                {simulationMode ? "Simulasi 3D" : "Kamera AR"} · {product.categoryLabel}
              </span>
              {(product.arAnchor === "body-torso" || product.arAnchor === "wrist-hand") && (
                <span className="hud-pose-tag">
                  {handDetected ? "Tangan & Lengan Terbaca" : "Gerakkan Tangan"}
                </span>
              )}
            </div>

            {!hasRealWarning && (
              <div className="detection-pill">
                <Icon name="check" size={13} /> Skala Real {selectedSize} · {fps} FPS
              </div>
            )}

            {/* Non-Intrusive Environmental Recovery Toast (Tahap 2.3) */}
            {envWarningMessage && (
              <div className="ar-env-toast" role="status">
                <Icon name="info" size={14} />
                <span>{envWarningMessage}</span>
              </div>
            )}

            {/* Instant Micro-Feedback Pill when changing Color or Size (<30fps) */}
            {microFeedback && !envWarningMessage && (
              <div className="ar-micro-feedback-pill" role="status">
                <Icon name="check" size={13} />
                <span>{microFeedback}</span>
              </div>
            )}

            {/* Split-View Compare Labels when Compare Mode is ON (Tahap 3.2) */}
            {compareMode !== "off" && (
              <div className="ar-compare-badges">
                <span className="ar-compare-tag left">
                  {compareMode === "before-after"
                    ? "Sebelum (Asli)"
                    : `Pembanding: ${altCompareVariant?.name}`}
                </span>
                <span className="ar-compare-tag right">
                  {compareMode === "before-after"
                    ? `Sesudah (${product.name})`
                    : `Aktif: ${selectedVariant}`}
                </span>
              </div>
            )}

            {/* Auto-Fading Spatial Silhouette Guide (Tahap 2.2: Fades out once locked) */}
            {!simulationMode && silhouetteState !== "hidden" && (
              <div
                className={`ar-silhouette-guide ${
                  silhouetteState === "locked" ? "locked" : "searching"
                }`}
                aria-hidden="true"
              >
                <svg viewBox="0 0 260 320" fill="none">
                  {/* Head & Face Oval Contour */}
                  <ellipse
                    cx="130"
                    cy="108"
                    rx="52"
                    ry="68"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray="6 6"
                  />
                  {/* Shoulders & Upper Torso Contour */}
                  <path
                    d="M34 300 C38 222, 76 196, 130 196 C184 196, 222 222, 226 300"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray="6 6"
                  />
                </svg>
                <span className="ar-silhouette-caption">
                  {silhouetteState === "locked"
                    ? "Landmark Terkunci Presisi"
                    : "Posisikan Wajah & Bahu di Area Siluet"}
                </span>
              </div>
            )}

            {/* Simulation 3D Pose Preset Bar when in Simulation Mode */}
            {simulationMode && (
              <div className="sim-pose-presets-bar">
                <button
                  type="button"
                  className={simAutoPan ? "active" : ""}
                  onClick={() => setSimAutoPan(true)}
                >
                  ⟳ Auto-Gerak
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSimAutoPan(false)
                    simRotRef.current = { yaw: 0, pitch: 0.02, roll: 0 }
                  }}
                >
                  Depan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSimAutoPan(false)
                    simRotRef.current = { yaw: -0.42, pitch: 0.04, roll: -0.04 }
                  }}
                >
                  Kiri
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSimAutoPan(false)
                    simRotRef.current = { yaw: 0.42, pitch: 0.04, roll: 0.04 }
                  }}
                >
                  Kanan
                </button>
              </div>
            )}

            <div className="corner tl" />
            <div className="corner tr" />
            <div className="corner bl" />
            <div className="corner br" />

            {arToast && (
              <div className="ar-in-camera-toast">
                <Icon name="check" size={16} />
                <div style={{ flex: 1 }}>
                  <strong>{arToast}</strong>
                  <small>
                    Ingin coba pasangannya? Coba{" "}
                    <button
                      type="button"
                      className="ar-toast-pair-link"
                      onClick={() => {
                        onSelectProduct(complementaryProduct)
                        setArToast(null)
                      }}
                    >
                      {complementaryProduct.name} →
                    </button>
                  </small>
                </div>
                <Button
                  onClick={() => {
                    stopCamera()
                    go("cart")
                  }}
                  style={{ minHeight: 30, padding: "0 10px", fontSize: 11 }}
                >
                  Keranjang ({totalCartItems}) <Icon name="arrow" size={13} />
                </Button>
              </div>
            )}

            {/* Compact In-Camera Shoppable CTA Bar (Bottom Thumb-Zone) */}
            <div className="ar-shoppable-hud-card">
              <div className="ar-hud-compact-info">
                <div className="ar-hud-title-row">
                  <strong>{product.name}</strong>
                  <span className="ar-hud-price">{product.price}</span>
                </div>
                <span className="ar-hud-compact-sub">
                  {selectedVariant} · Size {selectedSize} ({activeSizeObj.measurement})
                </span>
              </div>

              <div className="ar-hud-compact-controls">
                <div className="ar-hud-swatches">
                  {product.variants.map((v) => (
                    <button
                      key={v.name}
                      type="button"
                      className={`ar-swatch-dot ${selectedVariant === v.name ? "active" : ""}`}
                      onClick={() => {
                        setSelectedVariant(v.name)
                        triggerMicroFeedback(`Warna ${v.name}`)
                      }}
                      title={v.name}
                      style={{ backgroundColor: v.value }}
                    />
                  ))}
                </div>

                <div className="ar-hud-sizes">
                  {product.sizes.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      className={`ar-size-btn ${selectedSize === s.label ? "active" : ""}`}
                      onClick={() => {
                        setSelectedSize(s.label)
                        triggerMicroFeedback(`Size ${s.label} · ${s.measurement}`)
                      }}
                      title={`Ukuran Real: ${s.measurement}`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ar-hud-cta-buttons">
                <button
                  type="button"
                  className="ar-cta-cart-btn"
                  onClick={() => handleAddFromAR(false)}
                  title="Tambahkan variasi & ukuran ini ke keranjang"
                >
                  <Icon name="cart-plus" size={14} />
                  <span>+ Keranjang</span>
                </button>
                <button
                  type="button"
                  className="ar-cta-buy-btn"
                  onClick={() => handleAddFromAR(true)}
                  title="Beli langsung dengan ukuran & warna yang sedang dicoba"
                >
                  <Icon name="bag" size={16} />
                  <span>Beli Langsung</span>
                  <span className="ar-cta-buy-price">{product.price}</span>
                </button>
              </div>
            </div>

            {captured && (
              <div className="flash">
                <Icon name="check" size={24} />
                <span>Foto disimpan ke galeri</span>
              </div>
            )}
          </div>

          <div className="camera-toolbar">
            <div className="toggle-group">
              <span className="toggle-label">Titik Pelacakan</span>
              <button
                type="button"
                className={`toggle ${showLandmarks ? "on" : ""}`}
                onClick={() => setShowLandmarks(!showLandmarks)}
                aria-label="Tampilkan Landmark"
              >
                <span />
              </button>
            </div>
            <div className="toggle-group">
              <span className="toggle-label">Wireframe 3D</span>
              <button
                type="button"
                className={`toggle ${wireframe3D ? "on" : ""}`}
                onClick={() => setWireframe3D(!wireframe3D)}
                aria-label="Tampilkan Wireframe 3D"
              >
                <span />
              </button>
            </div>
            <div className="toggle-group">
              <span className="toggle-label">Bandingkan (Split View)</span>
              <div className="ar-compare-mode-pills">
                <button
                  type="button"
                  className={compareMode === "off" ? "active" : ""}
                  onClick={() => setCompareMode("off")}
                >
                  Penuh
                </button>
                <button
                  type="button"
                  className={compareMode === "before-after" ? "active" : ""}
                  onClick={() => setCompareMode("before-after")}
                >
                  Before/After
                </button>
                <button
                  type="button"
                  className={compareMode === "variant" ? "active" : ""}
                  onClick={() => setCompareMode("variant")}
                >
                  2 Warna
                </button>
              </div>
            </div>
            <div className="toolbar-spacer" />
            <Button
              variant="secondary"
              onClick={handleCapture}
              disabled={cameraState !== "active"}
            >
              <Icon name="camera" /> Ambil Foto ({snapshots.length})
            </Button>
          </div>

          {/* Captured Snapshots Gallery */}
          {snapshots.length > 0 && (
            <div className="snapshots-gallery-box">
              <div className="snapshots-head">
                <strong>Galeri Foto Try-On ({snapshots.length})</strong>
              </div>
              <div className="snapshots-strip">
                {snapshots.map((snap) => (
                  <div className="snapshot-item-card" key={snap.id}>
                    <img src={snap.dataUrl} alt={snap.productName} />
                    <div className="snapshot-item-meta">
                      <strong>{snap.productName}</strong>
                      <small>
                        {snap.variant} · {snap.size}
                      </small>
                      <div className="snapshot-item-actions">
                        <a
                          href={snap.dataUrl}
                          download={`${snap.productName.toLowerCase().replace(/\s+/g, "-")}-3d-ar.png`}
                          className="snap-download-link"
                        >
                          <Icon name="download" size={13} /> Unduh
                        </a>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          aria-label="Hapus foto"
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Control & Biometric Fit Panel */}
        <aside className="status-panel">
          <div className="status-head">
            <span className="status-icon success">
              <Icon name="cube" />
            </span>
            <div>
              <strong>Ukuran Real &amp; Posisi</strong>
              <small>
                {simulationMode
                  ? "Simulasi 3D Aktif"
                  : cameraState === "active"
                    ? "Pelacakan Wajah & Tangan Aktif"
                    : "Menyiapkan Kamera…"}
              </small>
            </div>
          </div>

          {/* Biometric AI Size Recommendation Box */}
          <div className="biometric-fit-card">
            <div className="biometric-fit-top">
              <span className="kicker">PANDUAN UKURAN REAL</span>
              <span className="ar-converted-tag">Skala 1:1</span>
            </div>
            <div className="biometric-metrics-row">
              <div>
                <small>Proporsi Wajah</small>
                <strong>{biometricFit.faceShape}</strong>
              </div>
              <div>
                <small>Saran Ukuran</small>
                <strong style={{ color: "var(--blue)" }}>Size {biometricFit.recommendedSize}</strong>
              </div>
            </div>
            {selectedSize !== biometricFit.recommendedSize &&
              product.sizes.some((s) => s.label === biometricFit.recommendedSize) && (
                <button
                  type="button"
                  className="apply-rec-size-btn"
                  onClick={() => setSelectedSize(biometricFit.recommendedSize)}
                >
                  Gunakan Ukuran {biometricFit.recommendedSize}
                </button>
              )}
          </div>

          {/* Real-World Size Selector (Sole controller of 3D scale) */}
          <div className="calibration-box">
            <div className="calibration-head">
              <span>Ukuran Produk (Skala Real)</span>
              <small style={{ color: "var(--blue)", fontWeight: 700 }}>
                {activeSizeObj.measurement}
              </small>
            </div>
            <div className="size-options" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
              {product.sizes.map((sz) => (
                <button
                  key={sz.label}
                  type="button"
                  onClick={() => setSelectedSize(sz.label)}
                  className={`size-option-btn ${selectedSize === sz.label ? "selected" : ""}`}
                  style={{ padding: "6px 8px", alignItems: "center", textAlign: "center" }}
                >
                  <strong>{sz.label}</strong>
                </button>
              ))}
            </div>
          </div>

          {/* Position-Only Calibration Sliders (No Scale Slider) */}
          <div className="calibration-box">
            <div className="calibration-head">
              <span>Kalibrasi Posisi</span>
              <button
                type="button"
                onClick={() => {
                  setUserXOffset(0)
                  setUserYOffset(0)
                }}
              >
                Reset Posisi
              </button>
            </div>
            <label className="slider-row">
              <span>Geser Horizontal X ({userXOffset}px)</span>
              <input
                type="range"
                min="-50"
                max="50"
                step="2"
                value={userXOffset}
                onChange={(e) => setUserXOffset(parseInt(e.target.value, 10))}
              />
            </label>
            <label className="slider-row">
              <span>Geser Vertikal Y ({userYOffset}px)</span>
              <input
                type="range"
                min="-50"
                max="50"
                step="2"
                value={userYOffset}
                onChange={(e) => setUserYOffset(parseInt(e.target.value, 10))}
              />
            </label>
            <small style={{ fontSize: 11, color: "var(--subtle)", lineHeight: 1.4 }}>
              Besaran model 3D dikunci otomatis mengikuti ukuran dunia nyata ({selectedSize}:{" "}
              {activeSizeObj.measurement}).
            </small>
          </div>

          {/* Live 3D Model Preview */}
          <div className="ar-side-3d-card">
            <div style={{ height: 96 }}>
              <ProductVisual3D
                product={product}
                variantName={selectedVariant}
                sizeLabel={selectedSize}
                autoRotate={true}
                wireframe={wireframe3D}
                height={96}
              />
            </div>
            <div className="ar-side-meta">
              <strong>{product.name}</strong>
              <span>
                {selectedVariant} · Size {selectedSize} ({activeSizeObj.measurement})
              </span>
            </div>
          </div>

          {/* 1-Tap Complementary Product Try-On Recommendation (Tahap 4.3) */}
          <div className="ar-complement-card">
            <div className="ar-complement-copy">
              <small>Padu Padan 1-Klik</small>
              <strong>{complementaryProduct.name}</strong>
              <span>{complementaryProduct.price}</span>
            </div>
            <button
              type="button"
              className="ar-complement-try-btn"
              onClick={() => {
                onSelectProduct(complementaryProduct)
                triggerMicroFeedback(`Mencoba ${complementaryProduct.name}`)
              }}
            >
              <Icon name="camera" size={13} /> Coba
            </button>
          </div>

          {/* Direct Purchase Box (BOFU Conversion Hero) */}
          <div className="ar-bofu-box">
            <div className="ar-bofu-guarantee">
              <Icon name="check" size={14} />
              <span>Garansi Ukuran Pas · Siap Kirim Hari Ini</span>
            </div>
            <button
              type="button"
              className="ar-hero-buy-btn"
              onClick={() => handleAddFromAR(true)}
              title="Beli langsung dengan ukuran & warna yang aktif"
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Icon name="bag" size={20} />
                <div className="ar-hero-buy-text">
                  <span className="ar-hero-buy-title">Beli Langsung Sekarang</span>
                  <span className="ar-hero-buy-sub">{product.price} · Checkout 1-Klik Instan</span>
                </div>
              </div>
              <Icon name="arrow" size={18} />
            </button>
            <Button className="wide ar-secondary-cart-btn" variant="secondary" onClick={() => handleAddFromAR(false)}>
              <Icon name="cart-plus" /> + Keranjang Belanja ({totalCartItems})
            </Button>
          </div>
        </aside>
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------------
// Screen 5: Cart with Direct Size/Variant Editing & Promo Code
// ---------------------------------------------------------------------------
function Cart({
  go,
  items,
  promoCode,
  setPromoCode,
  promoApplied,
  setPromoApplied,
  updateQuantity,
  updateItemOption,
  removeItem,
  onSelectProductForAR,
}: {
  go: (screen: Screen) => void
  items: CartItem[]
  promoCode: string
  setPromoCode: (v: string) => void
  promoApplied: boolean
  setPromoApplied: (v: boolean) => void
  updateQuantity: (index: number, quantity: number) => void
  updateItemOption: (index: number, variant: string, size: string) => void
  removeItem: (index: number) => void
  onSelectProductForAR: (p: Product) => void
}) {
  const [promoMsg, setPromoMsg] = useState("")
  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0)
  const subtotal = items.reduce(
    (sum, item) => sum + item.product.priceNumber * item.quantity,
    0
  )
  const discount = promoApplied ? Math.round(subtotal * 0.15) : 0
  const shipping = items.length > 0 ? 20000 : 0
  const finalTotal = Math.max(0, subtotal - discount + shipping)
  const format = (value: number) => `Rp${value.toLocaleString("id-ID")}`

  const handleApplyPromo = (e: React.FormEvent) => {
    e.preventDefault()
    const code = promoCode.trim().toUpperCase()
    if (code === "VISION15" || code === "VISIONFIT" || code === "AR15" || code === "BOFU3D") {
      setPromoApplied(true)
      setPromoMsg("Voucher Diskon 15% berhasil diterapkan.")
    } else {
      setPromoApplied(false)
      setPromoMsg("Gunakan kode VISION15 untuk potongan 15%.")
    }
  }

  return (
    <main className="page-shell cart-page">
      <Breadcrumb go={go} current="Keranjang Belanja" />
      <div className="page-title-row">
        <div>
          <span className="kicker">PESANAN ANDA</span>
          <div className="detail-title">Keranjang Belanja</div>
        </div>
        <span>{totalItems} produk terpilih</span>
      </div>
      <div className="cart-layout">
        <section className="cart-items">
          {items.length > 0 ? (
            items.map((item, index) => (
              <div
                className="cart-item"
                key={`${item.product.id}-${item.variant}-${item.size}-${index}`}
              >
                <div className="cart-thumb">
                  <ProductVisual3D
                    product={item.product}
                    variantName={item.variant}
                    sizeLabel={item.size}
                    autoRotate={true}
                    height={75}
                  />
                </div>
                <div className="cart-copy">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong>{item.product.name}</strong>
                    {item.addedFromAR && (
                      <span className="ar-converted-tag">
                        <Icon name="camera" size={11} /> Dari Try-On AR
                      </span>
                    )}
                  </div>

                  {/* Inline Variant & Size Editor right inside Cart! */}
                  <div className="cart-inline-editors">
                    <label>
                      <span>Warna:</span>
                      <select
                        value={item.variant}
                        onChange={(e) => updateItemOption(index, e.target.value, item.size)}
                      >
                        {item.product.variants.map((v) => (
                          <option key={v.name} value={v.name}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Ukuran:</span>
                      <select
                        value={item.size}
                        onChange={(e) => updateItemOption(index, item.variant, e.target.value)}
                      >
                        {item.product.sizes.map((s) => (
                          <option key={s.label} value={s.label}>
                            {s.label} ({s.measurement})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 4 }}>
                    <span className="stock">
                      <Icon name="check" size={14} /> Stok Tersedia
                    </span>
                    <button
                      type="button"
                      className="cart-re-tryon-btn"
                      onClick={() => onSelectProductForAR(item.product)}
                    >
                      <Icon name="camera" size={12} /> Coba di Kamera
                    </button>
                  </div>
                </div>
                <div className="cart-quantity">
                  <span>Jumlah</span>
                  <div className="quantity">
                    <button
                      type="button"
                      onClick={() => updateQuantity(index, item.quantity - 1)}
                    >
                      −
                    </button>
                    <span>{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateQuantity(index, item.quantity + 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
                <strong className="cart-price">
                  {format(item.product.priceNumber * item.quantity)}
                </strong>
                <button
                  type="button"
                  className="remove"
                  onClick={() => removeItem(index)}
                  aria-label="Hapus produk"
                >
                  <Icon name="trash" />
                </button>
              </div>
            ))
          ) : (
            <div className="empty-cart">
              <Icon name="bag" size={40} />
              <strong>Keranjang Anda masih kosong</strong>
              <p style={{ margin: 0, fontSize: 13 }}>
                Jelajahi koleksi atau coba langsung produk di kamera AR.
              </p>
              <div style={{ display: "flex", gap: 10 }}>
                <Button onClick={() => go("catalog")}>Lihat Koleksi</Button>
                <Button variant="secondary" onClick={() => go("tryon")}>
                  <Icon name="camera" /> Buka Kamera AR
                </Button>
              </div>
            </div>
          )}
          <div style={{ display: "flex", gap: 10 }}>
            <Button variant="ghost" onClick={() => go("catalog")}>
              <Icon name="back" /> Tambah Produk Lain
            </Button>
            <Button variant="ghost" onClick={() => go("tryon")}>
              <Icon name="camera" /> Kembali ke Kamera AR
            </Button>
          </div>
        </section>

        <aside className="summary-card">
          <div className="summary-title">Ringkasan Pesanan</div>

          {/* Voucher AR Box */}
          <form className="promo-box" onSubmit={handleApplyPromo}>
            <input
              type="text"
              placeholder="Kode Promo (Contoh: VISION15)"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
            />
            <button type="submit">Pakai</button>
          </form>
          {promoMsg && (
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: promoApplied ? "var(--green)" : "var(--muted)",
                marginBottom: 10,
              }}
            >
              {promoMsg}
            </div>
          )}

          <div className="summary-line">
            <span>Subtotal ({totalItems} item)</span>
            <strong>{format(subtotal)}</strong>
          </div>
          {promoApplied && (
            <div className="summary-line" style={{ color: "var(--green)" }}>
              <span>Potongan Voucher (15%)</span>
              <strong style={{ color: "var(--green)" }}>−{format(discount)}</strong>
            </div>
          )}
          <div className="summary-line">
            <span>Pengiriman Reguler</span>
            <strong>{items.length > 0 ? "Rp20.000" : "Rp0"}</strong>
          </div>
          <div className="summary-divider" />
          <div className="summary-total">
            <span>Total</span>
            <strong>{format(items.length > 0 ? finalTotal : 0)}</strong>
          </div>
          <Button
            className="wide"
            onClick={() => go("checkout")}
            disabled={items.length === 0}
          >
            Lanjut ke Checkout <Icon name="arrow" />
          </Button>
          <div className="secure-label">
            <Icon name="shield" size={17} /> Garansi Tukar Ukuran 14 Hari
          </div>
        </aside>
      </div>
    </main>
  )
}

function Field({
  label,
  placeholder,
  value,
  onChange,
  onBlur,
  error,
  isValid,
  helperText,
  required,
  type = "text",
  inputMode,
  maxLength,
}: {
  label: string
  placeholder: string
  value?: string
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void
  onBlur?: (e: React.FocusEvent<HTMLInputElement>) => void
  error?: string
  isValid?: boolean
  helperText?: string
  required?: boolean
  type?: string
  inputMode?: "text" | "numeric" | "tel" | "email"
  maxLength?: number
}) {
  return (
    <label className="field">
      <span>
        {label} {required && <span style={{ color: "#ef4444" }}>*</span>}
      </span>
      <div className="field-input-wrapper">
        <input
          type={type}
          inputMode={inputMode}
          maxLength={maxLength}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          className={error ? "input-error" : isValid ? "input-valid" : ""}
        />
        {error ? (
          <span className="input-status-icon invalid" title={error}>
            <Icon name="warning" size={16} />
          </span>
        ) : isValid ? (
          <span className="input-status-icon valid" title="Sesuai validasi">
            <Icon name="check" size={16} />
          </span>
        ) : null}
      </div>
      {error ? (
        <span className="field-error-msg">
          <Icon name="warning" size={13} /> {error}
        </span>
      ) : helperText ? (
        <span className="field-helper-msg">{helperText}</span>
      ) : null}
    </label>
  )
}

// ---------------------------------------------------------------------------
// Screen 6: Checkout
// ---------------------------------------------------------------------------
function Checkout({
  go,
  items,
  promoApplied,
  onCompleteOrder,
}: {
  go: (screen: Screen) => void
  items: CartItem[]
  promoApplied: boolean
  onCompleteOrder: (order: DemoOrder) => void
}) {
  const [payment, setPayment] = useState("Transfer Bank (Virtual Account)")
  const [formData, setFormData] = useState({
    name: "Budi Santoso",
    phone: "081234567890",
    email: "budi.santoso@email.com",
    address: "Jl. Sudirman Kav. 42 No. 18",
    city: "Jakarta Selatan",
    province: "DKI Jakarta",
    postalCode: "12430",
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [showValidationAlert, setShowValidationAlert] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)

  const payments = [
    "Transfer Bank (Virtual Account)",
    "E-Wallet / QRIS",
    "COD (Bayar di Tempat)",
  ]

  const subtotal = items.reduce(
    (sum, item) => sum + item.product.priceNumber * item.quantity,
    0
  )
  const discount = promoApplied ? Math.round(subtotal * 0.15) : 0
  const shipping = items.length > 0 ? 20000 : 0
  const total = items.length > 0 ? Math.max(0, subtotal - discount + shipping) : 0
  const format = (value: number) => `Rp${value.toLocaleString("id-ID")}`

  // Pure single-field validator enforcing strict formats & digits
  const validateField = (field: string, val: string): string => {
    const v = val.trim()
    switch (field) {
      case "name": {
        if (!v) return "Nama lengkap penerima wajib diisi"
        if (v.length < 3) return "Nama lengkap minimal 3 karakter"
        if (!/^[a-zA-Z\s'.\-]+$/.test(v)) return "Nama hanya boleh berupa huruf dan spasi (tanpa angka/simbol)"
        return ""
      }
      case "phone": {
        if (!v) return "Nomor telepon wajib diisi"
        // Strict number validation (user rule: no telepon harus divalidate berupa angka)
        const digitsOnly = v.replace(/[\s\-\+]/g, "")
        if (!/^\d+$/.test(digitsOnly)) return "Nomor telepon harus berupa angka"
        if (!/^(08|628|\+628)/.test(v)) return "Nomor telepon harus diawali dengan 08 atau +62"
        if (digitsOnly.length < 10) return "Nomor telepon terlalu pendek (minimal 10 digit angka)"
        if (digitsOnly.length > 14) return "Nomor telepon terlalu panjang (maksimal 14 digit angka)"
        return ""
      }
      case "email": {
        if (!v) return "Alamat email wajib diisi untuk bukti pesanan"
        if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v)) {
          return "Format email tidak valid (contoh: nama@domain.com)"
        }
        return ""
      }
      case "address": {
        if (!v) return "Alamat pengiriman wajib diisi"
        if (v.length < 10) return "Alamat terlalu singkat (cantumkan nama jalan, nomor rumah, RT/RW)"
        return ""
      }
      case "city": {
        if (!v) return "Kota atau kabupaten wajib diisi"
        if (v.length < 3) return "Nama kota minimal 3 karakter"
        if (!/^[a-zA-Z\s'.\-]+$/.test(v)) return "Nama kota hanya boleh berupa huruf (contoh: Jakarta Selatan)"
        return ""
      }
      case "province": {
        if (!v) return "Provinsi tujuan wajib diisi"
        if (v.length < 3) return "Nama provinsi minimal 3 karakter"
        return ""
      }
      case "postalCode": {
        if (!v) return "Kode pos wajib diisi"
        // Strict number validation (user rule: kode pos harus divalidate berupa angka)
        if (!/^\d+$/.test(v)) return "Kode pos harus berupa angka"
        if (v.length !== 5) return "Kode pos harus tepat 5 digit angka (contoh: 12430)"
        return ""
      }
      default:
        return ""
    }
  }

  // System-wide full re-validation of all inputs
  const validateAll = (data: typeof formData): Record<string, string> => {
    const newErrors: Record<string, string> = {}
    for (const key of Object.keys(data) as (keyof typeof data)[]) {
      const err = validateField(key, data[key])
      if (err) newErrors[key] = err
    }
    return newErrors
  }

  const handleFieldChange = (field: keyof typeof formData, rawValue: string) => {
    let sanitized = rawValue

    // Enforce digit restrictions during input
    if (field === "phone") {
      sanitized = rawValue.replace(/[^\d+\s\-]/g, "")
    } else if (field === "postalCode") {
      sanitized = rawValue.replace(/\D/g, "").slice(0, 5)
    }

    setFormData((prev) => ({ ...prev, [field]: sanitized }))

    // Re-validate field on every change
    const fieldError = validateField(field, sanitized)
    setErrors((prev) => {
      const next = { ...prev }
      if (fieldError) next[field] = fieldError
      else delete next[field]
      return next
    })
    setShowValidationAlert(false)
  }

  const handleFieldBlur = (field: keyof typeof formData) => {
    setTouched((prev) => ({ ...prev, [field]: true }))
    const fieldError = validateField(field, formData[field])
    setErrors((prev) => {
      const next = { ...prev }
      if (fieldError) next[field] = fieldError
      else delete next[field]
      return next
    })
  }

  const handlePay = async () => {
    // 1. Re-validate every field afresh before processing payment
    const newErrors = validateAll(formData)

    // Mark all fields as touched to display errors immediately
    const allTouched: Record<string, boolean> = {}
    for (const k of Object.keys(formData)) allTouched[k] = true
    setTouched(allTouched)

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors)
      setShowValidationAlert(true)
      // Smooth scroll to top of checkout form to see the error alert
      document.querySelector(".checkout-form")?.scrollIntoView({ behavior: "smooth", block: "start" })
      return
    }

    if (items.length === 0) return

    setShowValidationAlert(false)
    setApiError(null)
    setIsSubmitting(true)

    try {
      const guestSessionId = getOrCreateGuestSessionId()
      const payload = {
        guestSessionId,
        customer: {
          name: formData.name.trim(),
          email: formData.email.trim(),
          phone: formData.phone.trim(),
        },
        shippingAddress: {
          recipientName: formData.name.trim(),
          phone: formData.phone.trim(),
          addressLine: formData.address.trim(),
          city: formData.city.trim(),
          province: formData.province.trim(),
          postalCode: formData.postalCode.trim(),
          country: "Indonesia",
        },
        items: items.map((item) => ({
          productCode: item.product.id,
          variantId: null,
          quantity: item.quantity,
        })),
        paymentMethod: mapPaymentMethod(payment),
      }

      const response = await createOrder(payload)

      const now = new Date()
      const dateFormatted = now.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })

      const newOrder: DemoOrder = {
        id: response.order.orderNumber,
        date: dateFormatted,
        customerName: formData.name.trim(),
        phoneNumber: formData.phone.trim(),
        email: formData.email.trim(),
        address: formData.address.trim(),
        city: formData.city.trim(),
        province: formData.province.trim(),
        postalCode: formData.postalCode.trim(),
        paymentMethod: payment,
        items: [...items],
        subtotal,
        discount,
        shipping,
        total,
        status: "Pesanan Terkonfirmasi",
      }

      onCompleteOrder(newOrder)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Pesanan gagal disimpan."
      setApiError(`Pesanan gagal disimpan: ${message}. Silakan coba kembali.`)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="page-shell checkout-page">
      <Breadcrumb go={go} current="Checkout" />
      <div className="checkout-head">
        <div>
          <span className="kicker">PENGIRIMAN &amp; PEMBAYARAN</span>
          <div className="detail-title">Checkout Pesanan</div>
        </div>
        <span>
          <Icon name="shield" /> Transaksi Terenkripsi &amp; Aman
        </span>
      </div>
      <div className="checkout-layout">
        <div className="checkout-form">
          {showValidationAlert && Object.keys(errors).length > 0 && (
            <div className="validation-alert-banner">
              <Icon name="warning" size={20} />
              <div>
                <strong>Data Pengiriman Belum Sesuai Validasi</strong>
                <span>
                  Mohon periksa dan perbaiki {Object.keys(errors).length} kolom yang ditandai merah di bawah.
                  Pastikan nomor telepon berupa angka yang valid, kode pos tepat 5 angka, dan email aktif.
                </span>
              </div>
            </div>
          )}

          <section className="form-card">
            <div className="form-heading">
              <span>1</span>
              <div>
                <strong>Alamat Pengiriman Penerima</strong>
                <small>Pastikan data alamat, nomor telepon, dan kode pos valid</small>
              </div>
            </div>
            <div className="field-grid">
              <Field
                label="Nama Lengkap"
                placeholder="Masukkan nama lengkap penerima"
                value={formData.name}
                onChange={(e) => handleFieldChange("name", e.target.value)}
                onBlur={() => handleFieldBlur("name")}
                error={errors.name}
                isValid={touched.name && !errors.name && formData.name.trim().length >= 3}
                helperText="Hanya huruf & spasi (minimal 3 karakter)"
                required
              />
              <Field
                label="Nomor Telepon (WhatsApp)"
                placeholder="081234567890"
                type="tel"
                inputMode="tel"
                maxLength={15}
                value={formData.phone}
                onChange={(e) => handleFieldChange("phone", e.target.value)}
                onBlur={() => handleFieldBlur("phone")}
                error={errors.phone}
                isValid={touched.phone && !errors.phone && formData.phone.trim().length >= 10}
                helperText="Wajib angka, diawali 08 atau +62 (10 - 14 digit)"
                required
              />
              <Field
                label="Alamat Email"
                placeholder="nama@email.com"
                type="email"
                inputMode="email"
                value={formData.email}
                onChange={(e) => handleFieldChange("email", e.target.value)}
                onBlur={() => handleFieldBlur("email")}
                error={errors.email}
                isValid={touched.email && !errors.email && formData.email.trim().length > 5}
                helperText="Untuk konfirmasi resi & bukti pesanan"
                required
              />
              <Field
                label="Provinsi"
                placeholder="Contoh: DKI Jakarta"
                value={formData.province}
                onChange={(e) => handleFieldChange("province", e.target.value)}
                onBlur={() => handleFieldBlur("province")}
                error={errors.province}
                isValid={touched.province && !errors.province && formData.province.trim().length >= 3}
                helperText="Provinsi tujuan pengiriman"
                required
              />
              <div className="full-field">
                <Field
                  label="Alamat Lengkap"
                  placeholder="Nama jalan, nomor rumah, RT/RW, kelurahan, kecamatan"
                  value={formData.address}
                  onChange={(e) => handleFieldChange("address", e.target.value)}
                  onBlur={() => handleFieldBlur("address")}
                  error={errors.address}
                  isValid={touched.address && !errors.address && formData.address.trim().length >= 10}
                  helperText="Minimal 10 karakter agar kurir mudah menemukan lokasi"
                  required
                />
              </div>
              <Field
                label="Kota / Kabupaten"
                placeholder="Masukkan kota (contoh: Jakarta Selatan)"
                value={formData.city}
                onChange={(e) => handleFieldChange("city", e.target.value)}
                onBlur={() => handleFieldBlur("city")}
                error={errors.city}
                isValid={touched.city && !errors.city && formData.city.trim().length >= 3}
                helperText="Nama kota (hanya huruf)"
                required
              />
              <Field
                label="Kode Pos"
                placeholder="Contoh: 12430"
                type="text"
                inputMode="numeric"
                maxLength={5}
                value={formData.postalCode}
                onChange={(e) => handleFieldChange("postalCode", e.target.value)}
                onBlur={() => handleFieldBlur("postalCode")}
                error={errors.postalCode}
                isValid={touched.postalCode && !errors.postalCode && formData.postalCode.trim().length === 5}
                helperText="Tepat 5 digit angka"
                required
              />
            </div>
          </section>

          <section className="form-card">
            <div className="form-heading">
              <span>2</span>
              <div>
                <strong>Metode Pembayaran</strong>
                <small>Pilih metode pembayaran yang Anda inginkan</small>
              </div>
            </div>
            <div className="payment-options">
              {payments.map((item) => (
                <button
                  type="button"
                  className={payment === item ? "selected" : ""}
                  onClick={() => setPayment(item)}
                  key={item}
                >
                  <span className="radio">
                    <i />
                  </span>
                  <strong>{item}</strong>
                  <small>
                    {item.includes("Transfer")
                      ? "BCA, Mandiri, BNI, BRI"
                      : item.includes("QRIS")
                        ? "GoPay, OVO, DANA, ShopeePay"
                        : "Bayar saat kurir tiba"}
                  </small>
                </button>
              ))}
            </div>
          </section>
        </div>

        <aside className="summary-card checkout-summary">
          <div className="summary-title">Ringkasan Produk</div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 12,
              maxHeight: 260,
              overflowY: "auto",
              marginBottom: 12,
            }}
          >
            {items.map((item, idx) => {
              const itemSubtotal = item.product.priceNumber * item.quantity
              return (
                <div className="summary-product" key={`${item.product.id}-${idx}`}>
                  <span>
                    <ProductVisual3D
                      product={item.product}
                      variantName={item.variant}
                      sizeLabel={item.size}
                      autoRotate={false}
                      height={42}
                    />
                  </span>
                  <div>
                    <strong>{item.product.name}</strong>
                    <small>
                      {item.variant} · Size {item.size} · {item.quantity} × {item.product.price}
                    </small>
                  </div>
                  <b>{format(itemSubtotal)}</b>
                </div>
              )
            })}
          </div>
          <div className="summary-divider" />
          <div className="summary-line">
            <span>Subtotal</span>
            <strong>{format(subtotal)}</strong>
          </div>
          {discount > 0 && (
            <div className="summary-line" style={{ color: "var(--green)" }}>
              <span>Potongan Voucher (15%)</span>
              <strong style={{ color: "var(--green)" }}>−{format(discount)}</strong>
            </div>
          )}
          <div className="summary-line">
            <span>Pengiriman</span>
            <strong>{items.length > 0 ? "Rp20.000" : "Rp0"}</strong>
          </div>
          <div className="summary-divider" />
          <div className="summary-total">
            <span>Total Pembayaran</span>
            <strong>{format(total)}</strong>
          </div>
          <Button className="wide" onClick={handlePay} disabled={items.length === 0 || isSubmitting}>
            {isSubmitting ? "Memproses Pesanan..." : <>Bayar Sekarang <Icon name="check" /></>}
          </Button>
          {apiError && (
            <p style={{ color: "var(--color-error, #dc2626)", fontSize: "0.875rem", marginTop: "0.5rem", textAlign: "center" }}>
              {apiError}
            </p>
          )}
        </aside>
      </div>
    </main>
  )
}

function OrderSuccess({
  order,
  go,
  onViewOrders,
}: {
  order: DemoOrder | null
  go: (screen: Screen) => void
  onViewOrders: () => void
}) {
  const format = (value: number) => `Rp${value.toLocaleString("id-ID")}`

  if (!order) {
    return (
      <main className="page-shell">
        <div style={{ textAlign: "center", padding: "60px 20px" }}>
          <h2>Tidak ada data pesanan</h2>
          <Button onClick={() => go("catalog")} style={{ marginTop: 16 }}>
            Kembali ke Beranda
          </Button>
        </div>
      </main>
    )
  }

  return (
    <main className="page-shell order-success-page">
      <div className="order-success-card">
        <div className="success-icon-badge">
          <Icon name="check" size={36} />
        </div>
        <h1>Pesanan Berhasil Dibuat</h1>
        <div className="order-simulation-notice">
          Terima kasih telah berbelanja di VisionFit. Detail pengiriman dan ukuran pilihan Anda telah
          kami terima.
        </div>

        <div className="order-details-grid">
          <div className="order-detail-item">
            <span>Nomor Pesanan</span>
            <strong>{order.id}</strong>
          </div>
          <div className="order-detail-item">
            <span>Penerima</span>
            <strong>{order.customerName} ({order.phoneNumber})</strong>
          </div>
          <div className="order-detail-item">
            <span>Pengiriman Ke</span>
            <strong>{order.city}{order.province ? `, ${order.province}` : ""} ({order.postalCode})</strong>
          </div>
          <div className="order-detail-item">
            <span>Pembayaran</span>
            <strong style={{ color: "var(--blue)" }}>{format(order.total)}</strong>
          </div>
        </div>

        <div className="order-items-box">
          <table className="order-items-table">
            <thead>
              <tr>
                <th>Produk</th>
                <th>Warna</th>
                <th>Ukuran</th>
                <th>Jumlah</th>
                <th style={{ textAlign: "right" }}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item, idx) => (
                <tr key={`${item.product.id}-${idx}`}>
                  <td>
                    <strong>{item.product.name}</strong>
                    {item.addedFromAR && (
                      <span className="ar-converted-tag" style={{ marginLeft: 6 }}>
                        Try-On AR
                      </span>
                    )}
                  </td>
                  <td>{item.variant}</td>
                  <td>
                    <strong>{item.size}</strong>
                  </td>
                  <td>{item.quantity}</td>
                  <td style={{ textAlign: "right" }}>
                    <strong>{format(item.product.priceNumber * item.quantity)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="order-success-actions">
          <Button variant="secondary" onClick={() => go("catalog")}>
            <Icon name="arrow" /> Lanjut Belanja
          </Button>
          <Button onClick={onViewOrders}>
            <Icon name="bag" /> Riwayat Pesanan
          </Button>
        </div>
      </div>
    </main>
  )
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("catalog")
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | "all">("all")
  const [selectedProduct, setSelectedProduct] = useState<Product>(products[0])
  const [selectedVariant, setSelectedVariant] = useState<string>(products[0].variants[0].name)
  const [selectedSize, setSelectedSize] = useState<string>("M")

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem("visionfit_cart_v2")
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem("visionfit_cart_v2", JSON.stringify(cartItems))
    } catch {
      // ignore storage errors
    }
  }, [cartItems])

  const [promoCode, setPromoCode] = useState("VISION15")
  const [promoApplied, setPromoApplied] = useState(false)
  const [globalToast, setGlobalToast] = useState<string | null>(null)
  const [reviews, setReviews] = useState<ProductReview[]>(INITIAL_REVIEWS)
  const [snapshots, setSnapshots] = useState<CapturedSnapshot[]>([])

  const [orders, setOrders] = useState<DemoOrder[]>(() => {
    try {
      const saved = localStorage.getItem("visionfit_demo_orders_v2")
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })
  const [latestOrder, setLatestOrder] = useState<DemoOrder | null>(null)
  const [profileModal, setProfileModal] = useState<
    "profile" | "orders" | "settings" | "logout" | null
  >(null)

  const handleSelectProduct = (prod: Product) => {
    setSelectedProduct(prod)
    setSelectedVariant(prod.variants[0]?.name || "")
    const defaultSize =
      prod.sizes.find((s) => s.label === "M")?.label || prod.sizes[0]?.label || "M"
    setSelectedSize(defaultSize)
  }

  const go = (next: Screen) => {
    setScreen(next)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const addToCart = (
    product: Product,
    quantity: number = 1,
    variant?: string,
    size?: string,
    goToCart: boolean = true,
    fromAR: boolean = false
  ) => {
    const chosenVariant = variant || product.variants[0]?.name || ""
    const chosenSize = size || "M"

    setCartItems((prev) => {
      const existingIndex = prev.findIndex(
        (item) =>
          item.product.id === product.id &&
          item.variant === chosenVariant &&
          item.size === chosenSize
      )
      if (existingIndex > -1) {
        const next = [...prev]
        next[existingIndex] = {
          ...next[existingIndex],
          quantity: next[existingIndex].quantity + quantity,
          addedFromAR: next[existingIndex].addedFromAR || fromAR,
        }
        return next
      }
      return [
        ...prev,
        {
          product,
          quantity,
          variant: chosenVariant,
          size: chosenSize,
          addedFromAR: fromAR,
        },
      ]
    })

    if (goToCart) {
      go("cart")
    } else if (!fromAR) {
      setGlobalToast(`${product.name} (${chosenVariant} · Size ${chosenSize}) masuk keranjang!`)
      setTimeout(() => setGlobalToast(null), 3200)
    }
  }

  const updateCartQuantity = (index: number, quantity: number) => {
    if (quantity <= 0) {
      removeCartItem(index)
      return
    }
    setCartItems((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], quantity }
      return next
    })
  }

  const updateCartItemOption = (index: number, variant: string, size: string) => {
    setCartItems((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], variant, size }
      return next
    })
  }

  const removeCartItem = (index: number) => {
    setCartItems((prev) => prev.filter((_, i) => i !== index))
  }

  const handleCompleteOrder = (newOrder: DemoOrder) => {
    const updated = [newOrder, ...orders]
    setOrders(updated)
    // Note: localStorage write for new API orders removed (DB-4).
    // Historical orders already loaded from localStorage at init are preserved in `orders` state.
    setLatestOrder(newOrder)
    setCartItems([])
    setPromoApplied(false)
    go("order-success")
  }

  const handleAddReview = (newRev: Omit<ProductReview, "id" | "date">) => {
    const created: ProductReview = {
      ...newRev,
      id: `rev-${Date.now()}`,
      date: "Baru saja",
    }
    setReviews((prev) => [created, ...prev])
    setGlobalToast("Terima kasih! Ulasan Anda berhasil ditambahkan.")
    setTimeout(() => setGlobalToast(null), 3200)
  }

  const handleUpdateMetrics = useCallback((_fps: number, _latencyMs: number) => {
    // Live metrics tracked inside AR HUD
  }, [])

  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0)

  return (
    <div className="app">
      <Navbar
        go={go}
        cartCount={totalCartCount}
        onOpenProfileModal={(modal) => setProfileModal(modal)}
        onSelectCategoryFromNav={(cat) => setSelectedCategory(cat)}
      />

      {globalToast && (
        <div className="toast">
          <span>
            <Icon name="check" size={18} />
          </span>
          <div>
            <strong>Berhasil</strong>
            <small style={{ display: "block" }}>{globalToast}</small>
          </div>
          <button type="button" onClick={() => go("cart")} style={{ color: "var(--blue)", fontWeight: 700, fontSize: 12 }}>
            Keranjang →
          </button>
        </div>
      )}

      {screen === "catalog" && (
        <Catalog
          go={go}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          onSelectProduct={handleSelectProduct}
          onStartTryOnProduct={(prod) => {
            handleSelectProduct(prod)
            go("tryon")
          }}
          onQuickAddToCart={(prod) =>
            addToCart(prod, 1, prod.variants[0]?.name, "M", false, false)
          }
        />
      )}

      {screen === "detail" && (
        <Detail
          product={selectedProduct}
          selectedVariant={selectedVariant}
          setSelectedVariant={setSelectedVariant}
          selectedSize={selectedSize}
          setSelectedSize={setSelectedSize}
          reviews={reviews}
          onAddReview={handleAddReview}
          go={go}
          addToCart={addToCart}
          onStartTryOn={() => go("tryon")}
        />
      )}

      {screen === "permission" && <Permission product={selectedProduct} go={go} />}

      {screen === "tryon" && (
        <TryOn
          product={selectedProduct}
          onSelectProduct={handleSelectProduct}
          selectedVariant={selectedVariant}
          setSelectedVariant={setSelectedVariant}
          selectedSize={selectedSize}
          setSelectedSize={setSelectedSize}
          cartItems={cartItems}
          snapshots={snapshots}
          onSaveSnapshot={(snap) => setSnapshots((prev) => [snap, ...prev])}
          onDeleteSnapshot={(id) => setSnapshots((prev) => prev.filter((s) => s.id !== id))}
          go={go}
          addToCartFromAR={(prod, variant, size, navigateImmediately) =>
            addToCart(prod, 1, variant, size, navigateImmediately, true)
          }
          onUpdateMetrics={handleUpdateMetrics}
        />
      )}

      {screen === "cart" && (
        <Cart
          go={go}
          items={cartItems}
          promoCode={promoCode}
          setPromoCode={setPromoCode}
          promoApplied={promoApplied}
          setPromoApplied={setPromoApplied}
          updateQuantity={updateCartQuantity}
          updateItemOption={updateCartItemOption}
          removeItem={removeCartItem}
          onSelectProductForAR={(prod) => {
            handleSelectProduct(prod)
            go("tryon")
          }}
        />
      )}

      {screen === "checkout" && (
        <Checkout
          go={go}
          items={cartItems}
          promoApplied={promoApplied}
          onCompleteOrder={handleCompleteOrder}
        />
      )}

      {screen === "order-success" && (
        <OrderSuccess
          order={latestOrder}
          go={go}
          onViewOrders={() => setProfileModal("orders")}
        />
      )}

      {profileModal && (
        <ProfileModal
          type={profileModal}
          close={() => setProfileModal(null)}
        />
      )}

      <footer>
        <Logo onClick={() => go("catalog")} />
        <span>Koleksi Kacamata, Topi, Pakaian &amp; Jam Tangan dengan Virtual Try-On 3D</span>
        <span>© 2026 VisionFit</span>
      </footer>
    </div>
  )
}
