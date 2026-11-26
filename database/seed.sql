-- VisionFit Product Seed Data
-- Idempotent inserts using ON DUPLICATE KEY UPDATE

USE visionfit;

-- -------------------------------------------------------------
-- 1. Seed Products (11 Official VisionFit Catalog Items)
-- -------------------------------------------------------------
INSERT INTO products (
    product_code,
    name,
    description,
    category,
    price,
    image_url,
    ar_supported,
    ar_type,
    active
) VALUES
(
    'classic-black-glasses',
    'Classic Wayfarer Glasses',
    'Kacamata Wayfarer ikonik dengan bingkai asetat tebal berdimensi penuh, gagang temple presisi, dan lensa UV400 anti-reflektif. Dipetakan secara real-time mengikuti postur wajah Anda di kamera AR.',
    'kacamata',
    399000.00,
    NULL,
    TRUE,
    'wayfarer',
    TRUE
),
(
    'modern-silver-glasses',
    'Titanium Aviator Eyewear',
    'Bingkai pilot double-bridge berbahan titanium ringan dengan nosepad ergonomis dan pantulan lensa gradasi dinamis saat kepala bergerak di kamera AR.',
    'kacamata',
    479000.00,
    NULL,
    TRUE,
    'aviator',
    TRUE
),
(
    'round-brown-glasses',
    'Artisan Round Vintage Eyewear',
    'Desain bulat retro dengan jembatan keyhole melengkung halus dan profil rim bertekstur hangat. Sempurna untuk gaya akademik, kreatif, dan kasual.',
    'kacamata',
    379000.00,
    NULL,
    TRUE,
    'round',
    TRUE
),
(
    'aero-baseball-cap',
    'Aero Pro Baseball Cap',
    'Topi baseball 6-panel berstruktur kokoh dengan visor melengkung presisi, bordir emblem timbul di bagian depan, dan sirkulasi udara breathable. Dipetakan langsung ke mahkota kepala & dahi secara real-time.',
    'topi',
    249000.00,
    NULL,
    TRUE,
    'cap',
    TRUE
),
(
    'urban-bucket-hat',
    'Urban Street Bucket Hat',
    'Bucket hat streetwear dengan brim 360 derajat berdimensi penuh dan jahitan aksen kontras. Menyesuaikan kemiringan kepala dan memberikan efek oklusi realistis di kamera AR.',
    'topi',
    229000.00,
    NULL,
    TRUE,
    'bucket',
    TRUE
),
(
    'artisan-fedora-hat',
    'Signature Felt Fedora Hat',
    'Topi Fedora klasik dengan mahkota teardrop berlekuk tegas, pita satin kontras, dan tepi brim lebar yang elegan. Memberikan siluet berkelas secara instan di kamera Virtual Try-On.',
    'topi',
    349000.00,
    NULL,
    TRUE,
    'fedora',
    TRUE
),
(
    'casual-shirt',
    'Oxford Tailored Casual Shirt',
    'Kemeja kasual katun Oxford dengan kerah berstruktur rapi, plaket kancing berdimensi, saku dada, dan lengan yang mengikuti postur tubuh Anda secara real-time di kamera AR.',
    'baju',
    329000.00,
    NULL,
    TRUE,
    'shirt',
    TRUE
),
(
    'essential-fleece-hoodie',
    'Heavyweight Streetwear Hoodie',
    'Hoodie fleece 380gsm berdimensi penuh dengan tudung bervolume hangat di leher, kantong kanguru depan, dan tali drawstring metal-tip. Lengan pakaian bergerak mulus mengikuti gestur tangan Anda.',
    'baju',
    429000.00,
    NULL,
    TRUE,
    'hoodie',
    TRUE
),
(
    'urban-structured-blazer',
    'Structured Smart Blazer',
    'Blazer modern semi-formal dengan kerah lapel tegas, siluet bahu proporsional, dan lengan artikulatif yang elegan. Cocok untuk menguji tampilan profesional secara instan.',
    'baju',
    599000.00,
    NULL,
    TRUE,
    'blazer',
    TRUE
),
(
    'smart-watch',
    'Apex Watch Ultra Titanium',
    'Smartwatch berbalut bodi titanium aerodinamis, Digital Crown timbul, layar AMOLED interaktif dengan jarum jam real-time, serta strap fleksibel yang memeluk pergelangan tangan Anda secara presisi.',
    'jam',
    699000.00,
    NULL,
    TRUE,
    'smartwatch',
    TRUE
),
(
    'chrono-heritage-watch',
    'Chrono Heritage Metallic Watch',
    'Jam tangan analog chronograph mewah dengan bezel tachymeter metalik, tiga sub-dial presisi, tombol pusher mekanis, dan rantai strap berkilau mengikuti pergelangan tangan Anda.',
    'jam',
    849000.00,
    NULL,
    TRUE,
    'chronograph',
    TRUE
)
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    description = VALUES(description),
    category = VALUES(category),
    price = VALUES(price),
    ar_supported = VALUES(ar_supported),
    ar_type = VALUES(ar_type),
    active = VALUES(active);

-- -------------------------------------------------------------
-- 2. Seed Product Variants (Sample initial stock per SKU)
-- -------------------------------------------------------------
INSERT INTO product_variants (product_id, sku, color, size, stock, price_override)
SELECT p.id, v.sku, v.color, v.size, v.stock, v.price_override
FROM (
    -- Classic Black Glasses (Sizes: S, M, L)
    SELECT 'classic-black-glasses' as pcode, 'VF-CBG-ONYX-S' as sku, 'Onyx Black' as color, 'S' as size, 25 as stock, NULL as price_override UNION ALL
    SELECT 'classic-black-glasses', 'VF-CBG-ONYX-M', 'Onyx Black', 'M', 50, NULL UNION ALL
    SELECT 'classic-black-glasses', 'VF-CBG-ONYX-L', 'Onyx Black', 'L', 30, NULL UNION ALL
    SELECT 'classic-black-glasses', 'VF-CBG-TORTOISE-M', 'Havana Tortoise', 'M', 40, NULL UNION ALL
    SELECT 'classic-black-glasses', 'VF-CBG-NAVY-M', 'Navy Frost', 'M', 20, NULL UNION ALL

    -- Titanium Aviator Eyewear
    SELECT 'modern-silver-glasses', 'VF-MSG-SILVER-M', 'Brushed Silver', 'M', 35, NULL UNION ALL
    SELECT 'modern-silver-glasses', 'VF-MSG-GOLD-M', 'Champagne Gold', 'M', 25, NULL UNION ALL
    SELECT 'modern-silver-glasses', 'VF-MSG-GUNMETAL-M', 'Gunmetal Stealth', 'M', 30, NULL UNION ALL

    -- Artisan Round Vintage Eyewear
    SELECT 'round-brown-glasses', 'VF-RBG-TORTOISE-M', 'Tortoise Brown', 'M', 40, NULL UNION ALL
    SELECT 'round-brown-glasses', 'VF-RBG-COPPER-M', 'Rose Copper', 'M', 20, NULL UNION ALL

    -- Aero Pro Baseball Cap (Sizes: S, M, L, XL)
    SELECT 'aero-baseball-cap', 'VF-APC-NAVY-M', 'Royal Navy', 'M', 50, NULL UNION ALL
    SELECT 'aero-baseball-cap', 'VF-APC-BLACK-M', 'Stealth Black', 'M', 60, NULL UNION ALL
    SELECT 'aero-baseball-cap', 'VF-APC-BLACK-L', 'Stealth Black', 'L', 40, NULL UNION ALL

    -- Urban Street Bucket Hat
    SELECT 'urban-bucket-hat', 'VF-UBH-KHAKI-M', 'Sand Khaki', 'M', 30, NULL UNION ALL
    SELECT 'urban-bucket-hat', 'VF-UBH-DENIM-M', 'Washed Denim', 'M', 25, NULL UNION ALL

    -- Signature Felt Fedora Hat
    SELECT 'artisan-fedora-hat', 'VF-AFH-ESPRESSO-M', 'Espresso Brown', 'M', 20, NULL UNION ALL
    SELECT 'artisan-fedora-hat', 'VF-AFH-NOIR-L', 'Midnight Noir', 'L', 15, NULL UNION ALL

    -- Oxford Tailored Casual Shirt (Sizes: S, M, L, XL)
    SELECT 'casual-shirt', 'VF-CS-BLUE-M', 'Sky Oxford Blue', 'M', 45, NULL UNION ALL
    SELECT 'casual-shirt', 'VF-CS-BLUE-L', 'Sky Oxford Blue', 'L', 35, NULL UNION ALL
    SELECT 'casual-shirt', 'VF-CS-WHITE-M', 'Crisp White', 'M', 50, NULL UNION ALL
    SELECT 'casual-shirt', 'VF-CS-WHITE-L', 'Crisp White', 'L', 40, NULL UNION ALL

    -- Heavyweight Streetwear Hoodie
    SELECT 'essential-fleece-hoodie', 'VF-EFH-COBALT-L', 'Cobalt Electric', 'L', 30, NULL UNION ALL
    SELECT 'essential-fleece-hoodie', 'VF-EFH-BLACK-L', 'Obsidian Black', 'L', 50, NULL UNION ALL
    SELECT 'essential-fleece-hoodie', 'VF-EFH-BLACK-XL', 'Obsidian Black', 'XL', 35, NULL UNION ALL

    -- Structured Smart Blazer
    SELECT 'urban-structured-blazer', 'VF-USB-SLATE-M', 'Charcoal Slate', 'M', 20, NULL UNION ALL
    SELECT 'urban-structured-blazer', 'VF-USB-NAVY-L', 'Midnight Navy', 'L', 25, NULL UNION ALL

    -- Apex Watch Ultra Titanium (Sizes: S, M, L)
    SELECT 'smart-watch', 'VF-SW-TITANIUM-M', 'Titanium Midnight', 'M', 40, NULL UNION ALL
    SELECT 'smart-watch', 'VF-SW-ORANGE-M', 'Alpine Orange', 'M', 30, NULL UNION ALL
    SELECT 'smart-watch', 'VF-SW-OCEAN-L', 'Ocean Blue', 'L', 25, NULL UNION ALL

    -- Chrono Heritage Metallic Watch
    SELECT 'chrono-heritage-watch', 'VF-CHW-GOLD-M', 'Royal Gold & Black', 'M', 20, NULL UNION ALL
    SELECT 'chrono-heritage-watch', 'VF-CHW-SILVER-M', 'Stainless Silver', 'M', 30, NULL
) v
JOIN products p ON p.product_code = v.pcode
ON DUPLICATE KEY UPDATE
    stock = VALUES(stock),
    price_override = VALUES(price_override);

