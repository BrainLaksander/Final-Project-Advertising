export type ProductCategory = "kacamata" | "topi" | "baju" | "jam"

export type Model3DType =
  | "wayfarer"
  | "aviator"
  | "round"
  | "cap"
  | "bucket"
  | "fedora"
  | "shirt"
  | "hoodie"
  | "blazer"
  | "smartwatch"
  | "chronograph"

export type ARAnchorType = "face-eyes" | "face-head" | "body-torso" | "wrist-hand"

export interface ProductVariant {
  name: string
  value: string
  secondaryColor?: string
  detailColor?: string
}

export interface ProductSize {
  label: "S" | "M" | "L" | "XL"
  name: string
  measurement: string
  scaleFactor: number
}

export interface Product {
  id: string
  name: string
  category: ProductCategory
  categoryLabel: string
  price: string
  priceNumber: number
  originalPrice?: string
  rating: string
  reviewCount: string
  kind: Model3DType
  model3dType: Model3DType
  arAnchor: ARAnchorType
  description: string
  virtualTryOnAvailable: boolean
  adTagline: string
  fitConfidence: number
  variants: ProductVariant[]
  sizes: ProductSize[]
}

export const CATEGORY_LABELS: Record<ProductCategory | "all", string> = {
  all: "Semua Kategori",
  kacamata: "Kacamata",
  topi: "Topi",
  baju: "Baju & Pakaian",
  jam: "Jam Tangan",
}

export const DEFAULT_EYEWEAR_SIZES: ProductSize[] = [
  { label: "S", name: "Small (Narrow Fit)", measurement: "Lebar 132 mm", scaleFactor: 0.92 },
  { label: "M", name: "Medium (Standard Fit)", measurement: "Lebar 140 mm", scaleFactor: 1.0 },
  { label: "L", name: "Large (Wide Fit)", measurement: "Lebar 148 mm", scaleFactor: 1.08 },
]

export const DEFAULT_HEADWEAR_SIZES: ProductSize[] = [
  { label: "S", name: "Small", measurement: "Lingkar 54–55 cm", scaleFactor: 0.93 },
  { label: "M", name: "Medium", measurement: "Lingkar 56–57 cm", scaleFactor: 1.0 },
  { label: "L", name: "Large", measurement: "Lingkar 58–59 cm", scaleFactor: 1.07 },
  { label: "XL", name: "Extra Large", measurement: "Lingkar 60–61 cm", scaleFactor: 1.13 },
]

export const DEFAULT_APPAREL_SIZES: ProductSize[] = [
  { label: "S", name: "Small (Slim)", measurement: "LD 98 cm · P 68 cm", scaleFactor: 0.92 },
  { label: "M", name: "Medium (Regular)", measurement: "LD 104 cm · P 71 cm", scaleFactor: 1.0 },
  { label: "L", name: "Large (Relaxed)", measurement: "LD 110 cm · P 74 cm", scaleFactor: 1.08 },
  { label: "XL", name: "Extra Large (Oversize)", measurement: "LD 116 cm · P 77 cm", scaleFactor: 1.16 },
]

export const DEFAULT_WATCH_SIZES: ProductSize[] = [
  { label: "S", name: "40mm Case · S/M Strap", measurement: "Pergelangan 130–160 mm", scaleFactor: 0.92 },
  { label: "M", name: "44mm Case · M/L Strap", measurement: "Pergelangan 150–185 mm", scaleFactor: 1.0 },
  { label: "L", name: "49mm Ultra · L/XL Strap", measurement: "Pergelangan 170–210 mm", scaleFactor: 1.1 },
]

export const products: Product[] = [
  // ===========================================================================
  // KATEGORI 1: KACAMATA (EYEWEAR 3D)
  // ===========================================================================
  {
    id: "classic-black-glasses",
    name: "Classic Wayfarer Glasses",
    category: "kacamata",
    categoryLabel: "Kacamata",
    price: "Rp399.000",
    priceNumber: 399000,
    originalPrice: "Rp499.000",
    rating: "4,9",
    reviewCount: "328 ulasan",
    kind: "wayfarer",
    model3dType: "wayfarer",
    arAnchor: "face-eyes",
    description:
      "Kacamata Wayfarer ikonik dengan bingkai asetat tebal berdimensi penuh, gagang temple presisi, dan lensa UV400 anti-reflektif. Dipetakan secara real-time mengikuti postur wajah Anda di kamera AR.",
    virtualTryOnAvailable: true,
    adTagline: "Best Seller AR · Cocok untuk wajah oval & persegi",
    fitConfidence: 98,
    variants: [
      { name: "Onyx Black", value: "#181b20", secondaryColor: "#2d333b", detailColor: "#60a5fa" },
      { name: "Havana Tortoise", value: "#6b4423", secondaryColor: "#9c6635", detailColor: "#fbbf24" },
      { name: "Navy Frost", value: "#1e3a8a", secondaryColor: "#3b82f6", detailColor: "#93c5fd" },
      { name: "Crimson Matte", value: "#7f1d1d", secondaryColor: "#b91c1c", detailColor: "#fca5a5" },
    ],
    sizes: DEFAULT_EYEWEAR_SIZES,
  },
  {
    id: "modern-silver-glasses",
    name: "Titanium Aviator Eyewear",
    category: "kacamata",
    categoryLabel: "Kacamata",
    price: "Rp479.000",
    priceNumber: 479000,
    originalPrice: "Rp580.000",
    rating: "4,8",
    reviewCount: "194 ulasan",
    kind: "aviator",
    model3dType: "aviator",
    arAnchor: "face-eyes",
    description:
      "Bingkai pilot double-bridge berbahan titanium ringan dengan nosepad ergonomis dan pantulan lensa gradasi dinamis saat kepala bergerak di kamera AR.",
    virtualTryOnAvailable: true,
    adTagline: "Ultra-Light Titanium · Double Bridge Premium",
    fitConfidence: 96,
    variants: [
      { name: "Brushed Silver", value: "#94a3b8", secondaryColor: "#cbd5e1", detailColor: "#38bdf8" },
      { name: "Champagne Gold", value: "#d97706", secondaryColor: "#fbbf24", detailColor: "#fef08a" },
      { name: "Gunmetal Stealth", value: "#334155", secondaryColor: "#64748b", detailColor: "#818cf8" },
    ],
    sizes: DEFAULT_EYEWEAR_SIZES,
  },
  {
    id: "round-brown-glasses",
    name: "Artisan Round Vintage Eyewear",
    category: "kacamata",
    categoryLabel: "Kacamata",
    price: "Rp379.000",
    priceNumber: 379000,
    rating: "4,8",
    reviewCount: "152 ulasan",
    kind: "round",
    model3dType: "round",
    arAnchor: "face-eyes",
    description:
      "Desain bulat retro dengan jembatan keyhole melengkung halus dan profil rim bertekstur hangat. Sempurna untuk gaya akademik, kreatif, dan kasual.",
    virtualTryOnAvailable: true,
    adTagline: "Retro Keyhole Bridge · Anti-Blue Light",
    fitConfidence: 95,
    variants: [
      { name: "Tortoise Brown", value: "#704828", secondaryColor: "#a16207", detailColor: "#fde68a" },
      { name: "Rose Copper", value: "#9a3412", secondaryColor: "#ea580c", detailColor: "#fed7aa" },
      { name: "Classic Jet", value: "#1e293b", secondaryColor: "#475569", detailColor: "#cbd5e1" },
    ],
    sizes: DEFAULT_EYEWEAR_SIZES,
  },

  // ===========================================================================
  // KATEGORI 2: TOPI (HEADWEAR)
  // ===========================================================================
  {
    id: "aero-baseball-cap",
    name: "Aero Pro Baseball Cap",
    category: "topi",
    categoryLabel: "Topi",
    price: "Rp249.000",
    priceNumber: 249000,
    originalPrice: "Rp319.000",
    rating: "4,9",
    reviewCount: "276 ulasan",
    kind: "cap",
    model3dType: "cap",
    arAnchor: "face-head",
    description:
      "Topi baseball 6-panel berstruktur kokoh dengan visor melengkung presisi, bordir emblem timbul di bagian depan, dan sirkulasi udara breathable. Dipetakan langsung ke mahkota kepala & dahi secara real-time.",
    virtualTryOnAvailable: true,
    adTagline: "Contoured Crown Fit · Visor Melengkung Presisi",
    fitConfidence: 97,
    variants: [
      { name: "Royal Navy", value: "#1e3a8a", secondaryColor: "#172554", detailColor: "#f8fafc" },
      { name: "Stealth Black", value: "#18181b", secondaryColor: "#09090b", detailColor: "#38bdf8" },
      { name: "Crimson Sport", value: "#b91c1c", secondaryColor: "#7f1d1d", detailColor: "#ffffff" },
      { name: "Forest Olive", value: "#365314", secondaryColor: "#1a2e05", detailColor: "#fef08a" },
    ],
    sizes: DEFAULT_HEADWEAR_SIZES,
  },
  {
    id: "urban-bucket-hat",
    name: "Urban Street Bucket Hat",
    category: "topi",
    categoryLabel: "Topi",
    price: "Rp229.000",
    priceNumber: 229000,
    rating: "4,8",
    reviewCount: "189 ulasan",
    kind: "bucket",
    model3dType: "bucket",
    arAnchor: "face-head",
    description:
      "Bucket hat streetwear dengan brim 360 derajat berdimensi penuh dan jahitan aksen kontras. Menyesuaikan kemiringan kepala dan memberikan efek oklusi realistis di kamera AR.",
    virtualTryOnAvailable: true,
    adTagline: "360° All-Around Brim · Streetwear Favorit",
    fitConfidence: 96,
    variants: [
      { name: "Sand Khaki", value: "#d6b88a", secondaryColor: "#b49260", detailColor: "#451a03" },
      { name: "Washed Denim", value: "#3b82f6", secondaryColor: "#1d4ed8", detailColor: "#e0f2fe" },
      { name: "Charcoal Tech", value: "#27272a", secondaryColor: "#18181b", detailColor: "#a1a1aa" },
    ],
    sizes: DEFAULT_HEADWEAR_SIZES,
  },
  {
    id: "artisan-fedora-hat",
    name: "Signature Felt Fedora Hat",
    category: "topi",
    categoryLabel: "Topi",
    price: "Rp349.000",
    priceNumber: 349000,
    originalPrice: "Rp429.000",
    rating: "4,7",
    reviewCount: "112 ulasan",
    kind: "fedora",
    model3dType: "fedora",
    arAnchor: "face-head",
    description:
      "Topi Fedora klasik dengan mahkota teardrop berlekuk tegas, pita satin kontras, dan tepi brim lebar yang elegan. Memberikan siluet berkelas secara instan di kamera Virtual Try-On.",
    virtualTryOnAvailable: true,
    adTagline: "Teardrop Crown · Pita Satin Eksklusif",
    fitConfidence: 94,
    variants: [
      { name: "Espresso Brown", value: "#5c3a21", secondaryColor: "#3b2313", detailColor: "#f59e0b" },
      { name: "Midnight Noir", value: "#1e293b", secondaryColor: "#0f172a", detailColor: "#cbd5e1" },
      { name: "Camel Cream", value: "#c29b61", secondaryColor: "#9c7840", detailColor: "#451a03" },
    ],
    sizes: DEFAULT_HEADWEAR_SIZES,
  },

  // ===========================================================================
  // KATEGORI 3: BAJU & PAKAIAN (APPAREL)
  // ===========================================================================
  {
    id: "casual-shirt",
    name: "Oxford Tailored Casual Shirt",
    category: "baju",
    categoryLabel: "Baju",
    price: "Rp329.000",
    priceNumber: 329000,
    originalPrice: "Rp399.000",
    rating: "4,8",
    reviewCount: "245 ulasan",
    kind: "shirt",
    model3dType: "shirt",
    arAnchor: "body-torso",
    description:
      "Kemeja kasual katun Oxford dengan kerah berstruktur rapi, plaket kancing berdimensi, saku dada, dan lengan yang mengikuti postur tubuh Anda secara real-time di kamera AR.",
    virtualTryOnAvailable: true,
    adTagline: "Torso & Sleeve Tracking · Bahan Anti-Kusut",
    fitConfidence: 96,
    variants: [
      { name: "Sky Oxford Blue", value: "#60a5fa", secondaryColor: "#3b82f6", detailColor: "#f8fafc" },
      { name: "Navy Executive", value: "#1e3a8a", secondaryColor: "#172554", detailColor: "#93c5fd" },
      { name: "Emerald Sage", value: "#059669", secondaryColor: "#065f46", detailColor: "#d1fae5" },
      { name: "Crisp White", value: "#e2e8f0", secondaryColor: "#cbd5e1", detailColor: "#334155" },
    ],
    sizes: DEFAULT_APPAREL_SIZES,
  },
  {
    id: "essential-fleece-hoodie",
    name: "Heavyweight Streetwear Hoodie",
    category: "baju",
    categoryLabel: "Baju",
    price: "Rp429.000",
    priceNumber: 429000,
    originalPrice: "Rp529.000",
    rating: "4,9",
    reviewCount: "318 ulasan",
    kind: "hoodie",
    model3dType: "hoodie",
    arAnchor: "body-torso",
    description:
      "Hoodie fleece 380gsm berdimensi penuh dengan tudung bervolume hangat di leher, kantong kanguru depan, dan tali drawstring metal-tip. Lengan pakaian bergerak mulus mengikuti gestur tangan Anda.",
    virtualTryOnAvailable: true,
    adTagline: "Sculpted Hood · Cotton Fleece 380gsm",
    fitConfidence: 97,
    variants: [
      { name: "Cobalt Electric", value: "#2563eb", secondaryColor: "#1d4ed8", detailColor: "#ffffff" },
      { name: "Obsidian Black", value: "#18181b", secondaryColor: "#27272a", detailColor: "#38bdf8" },
      { name: "Burgundy Maroon", value: "#881337", secondaryColor: "#4c0519", detailColor: "#fda4af" },
      { name: "Heather Ash", value: "#94a3b8", secondaryColor: "#64748b", detailColor: "#0f172a" },
    ],
    sizes: DEFAULT_APPAREL_SIZES,
  },
  {
    id: "urban-structured-blazer",
    name: "Structured Smart Blazer",
    category: "baju",
    categoryLabel: "Baju",
    price: "Rp599.000",
    priceNumber: 599000,
    originalPrice: "Rp749.000",
    rating: "4,9",
    reviewCount: "164 ulasan",
    kind: "blazer",
    model3dType: "blazer",
    arAnchor: "body-torso",
    description:
      "Blazer modern semi-formal dengan kerah lapel tegas, siluet bahu proporsional, dan lengan artikulatif yang elegan. Cocok untuk menguji tampilan profesional secara instan.",
    virtualTryOnAvailable: true,
    adTagline: "Tailored Lapel & Shoulder Fit · Smart Casual",
    fitConfidence: 95,
    variants: [
      { name: "Charcoal Slate", value: "#334155", secondaryColor: "#1e293b", detailColor: "#f8fafc" },
      { name: "Midnight Navy", value: "#172554", secondaryColor: "#0f172a", detailColor: "#e2e8f0" },
      { name: "Warm Taupe", value: "#78716c", secondaryColor: "#57534e", detailColor: "#fef3c7" },
    ],
    sizes: DEFAULT_APPAREL_SIZES,
  },

  // ===========================================================================
  // KATEGORI 4: JAM TANGAN (WATCHES)
  // ===========================================================================
  {
    id: "smart-watch",
    name: "Apex Watch Ultra Titanium",
    category: "jam",
    categoryLabel: "Jam Tangan",
    price: "Rp699.000",
    priceNumber: 699000,
    originalPrice: "Rp849.000",
    rating: "4,9",
    reviewCount: "412 ulasan",
    kind: "smartwatch",
    model3dType: "smartwatch",
    arAnchor: "wrist-hand",
    description:
      "Smartwatch berbalut bodi titanium aerodinamis, Digital Crown timbul, layar AMOLED interaktif dengan jarum jam real-time, serta strap fleksibel yang memeluk pergelangan tangan Anda secara presisi.",
    virtualTryOnAvailable: true,
    adTagline: "Live Watch Face · Titanium Aerospace Case",
    fitConfidence: 98,
    variants: [
      { name: "Titanium Midnight", value: "#1e293b", secondaryColor: "#475569", detailColor: "#38bdf8" },
      { name: "Alpine Orange", value: "#ea580c", secondaryColor: "#9a3412", detailColor: "#fed7aa" },
      { name: "Ocean Blue", value: "#1d4ed8", secondaryColor: "#1e3a8a", detailColor: "#93c5fd" },
      { name: "Starlight Silver", value: "#cbd5e1", secondaryColor: "#94a3b8", detailColor: "#2563eb" },
    ],
    sizes: DEFAULT_WATCH_SIZES,
  },
  {
    id: "chrono-heritage-watch",
    name: "Chrono Heritage Metallic Watch",
    category: "jam",
    categoryLabel: "Jam Tangan",
    price: "Rp849.000",
    priceNumber: 849000,
    originalPrice: "Rp1.050.000",
    rating: "4,9",
    reviewCount: "229 ulasan",
    kind: "chronograph",
    model3dType: "chronograph",
    arAnchor: "wrist-hand",
    description:
      "Jam tangan analog chronograph mewah dengan bezel tachymeter metalik, tiga sub-dial presisi, tombol pusher mekanis, dan rantai strap berkilau mengikuti pergelangan tangan Anda.",
    virtualTryOnAvailable: true,
    adTagline: "Metallic Tachymeter Bezel · Live Chronograph",
    fitConfidence: 97,
    variants: [
      { name: "Royal Gold & Black", value: "#d97706", secondaryColor: "#18181b", detailColor: "#fef08a" },
      { name: "Stainless Silver", value: "#94a3b8", secondaryColor: "#0f172a", detailColor: "#38bdf8" },
      { name: "Rose Gold Brown", value: "#b45309", secondaryColor: "#451a03", detailColor: "#fde68a" },
    ],
    sizes: DEFAULT_WATCH_SIZES,
  },
]
