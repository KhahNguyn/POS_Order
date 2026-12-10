-- ============================================================================
-- Gió Cao Nguyên Coffee & Tea POS — Official Initial Seed Data
-- 11 categories, 51 products, 6 toppings, 12 cafe tables, and shop_settings.
-- Completely idempotent (INSERT ... ON CONFLICT DO NOTHING).
-- ============================================================================

-- 1. CATEGORIES (11 danh mục)
INSERT INTO public.categories (id, name, icon, sort_order, is_active) VALUES
  ('cat_coffee',    'Cà Phê',       '☕', 1,  true),
  ('cat_cacao',     'Cacao',        '🍫', 2,  true),
  ('cat_yogurt',    'Sữa Chua',     '🥣', 3,  true),
  ('cat_soda',      'Soda',         '🫧', 4,  true),
  ('cat_milktea',   'Trà Sữa',      '🧋', 5,  true),
  ('cat_fruittea',  'Trà Trái Cây', '🍑', 6,  true),
  ('cat_matcha',    'Matcha',       '🍵', 7,  true),
  ('cat_juice',     'Nước Ép',      '🍊', 8,  true),
  ('cat_softdrink', 'Nước Ngọt',    '🥤', 9,  true),
  ('cat_hottea',    'Trà Nóng',     '🫖', 10, true),
  ('cat_snack',     'Nhóp Nhép',    '🍿', 11, true)
ON CONFLICT (id) DO NOTHING;

-- 2. PRODUCTS (51 món chính thức Gió Cao Nguyên Coffee & Tea)
INSERT INTO public.products (
  id, category_id, name, description, base_price,
  temp_options, default_temp, is_snack, is_available, image_url, sort_order
) VALUES
  -- 1. CÀ PHÊ (6 món)
  ('gcn_cf_1', 'cat_coffee', 'Cà Phê Đen / Sữa Pha Phin', 'Cà phê phin truyền thống đậm vị cao nguyên.', 18000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/ca-phe-den.jpg', 1),
  ('gcn_cf_2', 'cat_coffee', 'Cà Phê Đen / Sữa Pha Máy', 'Espresso pha máy thơm nồng, lớp crema sánh mịn.', 20000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/ca-phe-sua-da.jpg', 2),
  ('gcn_cf_3', 'cat_coffee', 'Cà Phê Sữa Đá Sài Gòn', 'Cà phê đậm đà hòa quyện sữa đặc béo ngọt chuẩn vị Sài Gòn.', 22000, ARRAY['iced'], 'iced', false, true, 'assets/images/ca-phe-sua-da.jpg', 3),
  ('gcn_cf_4', 'cat_coffee', 'Bạc Xỉu Nóng / Đá', 'Sữa tươi thơm béo cùng hương cà phê dịu nhẹ.', 25000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/bac-xiu.jpg', 4),
  ('gcn_cf_5', 'cat_coffee', 'Cà Phê Kem Muối', 'Cà phê đậm vị phủ lớp kem muối béo mặn hài hòa.', 30000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/caramel-da-xay.jpg', 5),
  ('gcn_cf_6', 'cat_coffee', 'Cà Phê Kem Trứng', 'Cà phê thơm nồng kết hợp lớp kem trứng đánh bông béo ngậy.', 30000, ARRAY['hot','iced'], 'hot', false, true, 'assets/images/cappuccino.jpg', 6),

  -- 2. CACAO (2 món)
  ('gcn_cc_1', 'cat_cacao', 'Cacao Nóng / Đá', 'Bột cacao nguyên chất thơm đắng nhẹ, ngọt dịu.', 28000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/mocha.jpg', 7),
  ('gcn_cc_2', 'cat_cacao', 'Cacao Kem Trứng', 'Cacao đậm đà phủ lớp kem trứng mềm mịn béo thơm.', 32000, ARRAY['hot','iced'], 'hot', false, true, 'assets/images/mocha.jpg', 8),

  -- 3. SỮA CHUA (6 món)
  ('gcn_sc_1', 'cat_yogurt', 'Sữa Chua Đá', 'Sữa chua nhà làm mát lạnh, chua ngọt thanh dịu.', 25000, ARRAY['iced'], 'iced', false, true, 'assets/images/sua-chua.jpg', 9),
  ('gcn_sc_2', 'cat_yogurt', 'Sữa Chua Hạt Đắt', 'Sữa chua mát lạnh ăn kèm hạt đác rim giòn sần sật.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/sua-chua.jpg', 10),
  ('gcn_sc_3', 'cat_yogurt', 'Sữa Chua Xoài', 'Sữa chua quyện mứt xoài chín thơm ngọt nhiệt đới.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/sua-chua.jpg', 11),
  ('gcn_sc_4', 'cat_yogurt', 'Sữa Chua Dâu', 'Sữa chua sánh mịn hòa cùng sốt dâu tây chua ngọt.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/sua-chua.jpg', 12),
  ('gcn_sc_5', 'cat_yogurt', 'Sữa Chua Việt Quất', 'Sữa chua kết hợp mứt việt quất thơm lừng đẹp da.', 32000, ARRAY['iced'], 'iced', false, true, 'assets/images/sua-chua.jpg', 13),
  ('gcn_sc_6', 'cat_yogurt', 'Sữa Chua Chanh Dây', 'Sữa chua mát lạnh cùng chanh dây tươi chua thanh.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/sua-chua.jpg', 14),

  -- 4. SODA (3 món)
  ('gcn_sd_1', 'cat_soda', 'Soda Blue', 'Soda tươi sảng khoái cùng syrup Blue Curacao mát lạnh.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/soda.jpg', 15),
  ('gcn_sd_2', 'cat_soda', 'Soda Việt Quất', 'Soda có ga bùng nổ vị việt quất thơm mát.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/soda.jpg', 16),
  ('gcn_sd_3', 'cat_soda', 'Soda Dâu', 'Soda tươi kết hợp mứt dâu tây ngọt thanh giải nhiệt.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/soda.jpg', 17),

  -- 5. TRÀ SỮA (4 món)
  ('gcn_ts_1', 'cat_milktea', 'Trà Sữa Truyền Thống', 'Trà đen ủ đậm vị quyện sữa thơm béo chuẩn quán.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-sua.jpg', 18),
  ('gcn_ts_2', 'cat_milktea', 'Trà Sữa Kem Trứng', 'Trà sữa truyền thống phủ lớp kem trứng béo ngậy.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-sua.jpg', 19),
  ('gcn_ts_3', 'cat_milktea', 'Trà Sữa Kem Muối', 'Trà sữa đậm trà kết hợp lớp kem muối mặn ngọt cực cuốn.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-sua.jpg', 20),
  ('gcn_ts_4', 'cat_milktea', 'Trà Sữa Socola', 'Trà sữa hòa quyện hương socola đậm đà ngọt dịu.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/mocha.jpg', 21),

  -- 6. TRÀ TRÁI CÂY (8 món — bao gồm Trà Đác Thơm 35k)
  ('gcn_tt_1', 'cat_fruittea', 'Trà Đào', 'Trà ủ lạnh thanh mát kết hợp đào miếng giòn ngọt.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-dao.jpg', 22),
  ('gcn_tt_2', 'cat_fruittea', 'Trà Chanh', 'Trà xanh thơm chát nhẹ cùng chanh tươi giải khát.', 25000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-dao.jpg', 23),
  ('gcn_tt_3', 'cat_fruittea', 'Trà Ổi Hồng', 'Trà thanh mát hòa quyện vị ổi hồng thơm ngọt tự nhiên.', 32000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-vai.jpg', 24),
  ('gcn_tt_4', 'cat_fruittea', 'Trà Dâu', 'Trà trái cây tươi mát kết hợp dâu tây chua ngọt.', 32000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-vai.jpg', 25),
  ('gcn_tt_5', 'cat_fruittea', 'Trà Dưa Lưới', 'Hương dưa lưới thơm ngọt dịu hòa cùng nền trà thanh.', 32000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-dao.jpg', 26),
  ('gcn_tt_6', 'cat_fruittea', 'Trà Vải', 'Trà thanh khiết cùng những trái vải thiều ngọt mọng.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-vai.jpg', 27),
  ('gcn_tt_7', 'cat_fruittea', 'Trà Mãng Cầu', 'Trà tươi kết hợp thịt mãng cầu xiêm chua ngọt hấp dẫn.', 32000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-dao.jpg', 28),
  ('gcn_tt_8', 'cat_fruittea', 'Trà Đác Thơm', 'Trà trái cây thanh mát kết hợp thơm (dứa) tươi và hạt đác rim giòn.', 35000, ARRAY['iced'], 'iced', false, true, 'assets/images/tra-dao.jpg', 29),

  -- 7. MATCHA (4 món)
  ('gcn_mc_1', 'cat_matcha', 'Matcha Latte', 'Bột matcha Nhật Bản nguyên chất cùng sữa tươi thanh béo.', 35000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/matcha-latte.jpg', 30),
  ('gcn_mc_2', 'cat_matcha', 'Matcha Cold Whisk', 'Matcha đánh lạnh trực tiếp với sữa, vị trà đậm mịn.', 40000, ARRAY['iced'], 'iced', false, true, 'assets/images/matcha-latte.jpg', 31),
  ('gcn_mc_3', 'cat_matcha', 'Matcha Kem Muối', 'Matcha thơm chát nhẹ phủ lớp kem muối sánh mịn.', 40000, ARRAY['iced'], 'iced', false, true, 'assets/images/matcha-latte.jpg', 32),
  ('gcn_mc_4', 'cat_matcha', 'Matcha Kem Trứng', 'Matcha cao cấp kết hợp lớp kem trứng béo thơm.', 40000, ARRAY['iced','hot'], 'iced', false, true, 'assets/images/matcha-latte.jpg', 33),

  -- 8. NƯỚC ÉP (7 món)
  ('gcn_ep_1', 'cat_juice', 'Ép Thơm', 'Nước ép thơm (dứa) tươi nguyên chất giàu vitamin.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 34),
  ('gcn_ep_2', 'cat_juice', 'Ép Cam', 'Cam tươi vắt nguyên chất ngọt thanh tăng đề kháng.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 35),
  ('gcn_ep_3', 'cat_juice', 'Ép Táo', 'Nước ép táo tươi mát dịu, thơm ngon tự nhiên.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 36),
  ('gcn_ep_4', 'cat_juice', 'Ép Cà Rốt', 'Nước ép cà rốt tươi nguyên chất tốt cho sức khỏe.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 37),
  ('gcn_ep_5', 'cat_juice', 'Ép Ổi', 'Nước ép ổi tươi thơm lừng, vị ngọt thanh.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 38),
  ('gcn_ep_6', 'cat_juice', 'Ép Dưa Hấu', 'Nước ép dưa hấu đỏ tươi mát giải nhiệt tức thì.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 39),
  ('gcn_ep_7', 'cat_juice', 'Ép Mix Các Loại', 'Kết hợp các loại trái cây tươi theo yêu cầu của khách.', 30000, ARRAY['iced'], 'iced', false, true, 'assets/images/nuoc-ep.jpg', 40),

  -- 9. NƯỚC NGỌT (3 món)
  ('gcn_ng_1', 'cat_softdrink', 'Bò Húc', 'Nước tăng lực Red Bull ướp lạnh sảng khoái.', 24000, ARRAY['iced'], 'iced', false, true, 'assets/images/soda.jpg', 41),
  ('gcn_ng_2', 'cat_softdrink', 'Sting', 'Nước tăng lực Sting dâu ướp lạnh.', 18000, ARRAY['iced'], 'iced', false, true, 'assets/images/soda.jpg', 42),
  ('gcn_ng_3', 'cat_softdrink', 'Pepsi', 'Pepsi lon ướp lạnh sảng khoái.', 18000, ARRAY['iced'], 'iced', false, true, 'assets/images/soda.jpg', 43),

  -- 10. TRÀ NÓNG (4 món)
  ('gcn_tn_1', 'cat_hottea', 'Trà Gừng', 'Trà gừng nóng ấm bụng, thơm cay dịu nhẹ.', 28000, ARRAY['hot'], 'hot', false, true, 'assets/images/tra-nong.jpg', 44),
  ('gcn_tn_2', 'cat_hottea', 'Trà Lipton Thảo Mộc', 'Trà Lipton nóng kết hợp thảo mộc thanh nhẹ thư giãn.', 30000, ARRAY['hot'], 'hot', false, true, 'assets/images/tra-nong.jpg', 45),
  ('gcn_tn_3', 'cat_hottea', 'Trà La Hán Quả', 'Trà la hán quả ngọt thanh tự nhiên, mát cổ họng.', 30000, ARRAY['hot'], 'hot', false, true, 'assets/images/tra-nong.jpg', 46),
  ('gcn_tn_4', 'cat_hottea', 'Trà Hoa Cúc Mật Ong', 'Trà hoa cúc dịu hương hòa quyện mật ong nguyên chất.', 30000, ARRAY['hot'], 'hot', false, true, 'assets/images/tra-nong.jpg', 47),

  -- 11. NHÓP NHÉP (4 món ăn vặt)
  ('gcn_sn_1', 'cat_snack', 'Hạt Dưa', 'Hạt dưa rang giòn thơm béo nhâm nhi cùng cà phê.', 15000, ARRAY[]::text[], 'none', true, true, 'assets/images/nhop-nhep.jpg', 48),
  ('gcn_sn_2', 'cat_snack', 'Hạt Hướng Dương', 'Hạt hướng dương rang thơm giòn rụm.', 15000, ARRAY[]::text[], 'none', true, true, 'assets/images/nhop-nhep.jpg', 49),
  ('gcn_sn_3', 'cat_snack', 'Oishi', 'Snack Oishi giòn tan ăn vặt vui miệng.', 10000, ARRAY[]::text[], 'none', true, true, 'assets/images/nhop-nhep.jpg', 50),
  ('gcn_sn_4', 'cat_snack', 'Bánh Tráng', 'Bánh tráng trộn / ăn vặt đậm đà.', 10000, ARRAY[]::text[], 'none', true, true, 'assets/images/nhop-nhep.jpg', 51)
ON CONFLICT (id) DO NOTHING;

-- 3. TOPPINGS (6 topping)
INSERT INTO public.toppings (id, name, price, is_available, sort_order) VALUES
  ('top_1', 'Trân châu trắng',      8000,  true, 1),
  ('top_2', 'Trân châu đường đen',  10000, true, 2),
  ('top_3', 'Kem Muối',             10000, true, 3),
  ('top_4', 'Kem Trứng',            10000, true, 4),
  ('top_5', 'Hạt Đắt thêm',         10000, true, 5),
  ('top_6', 'Đào / Vải miếng thêm', 10000, true, 6)
ON CONFLICT (id) DO NOTHING;

-- 4. CAFE TABLES (12 bàn mặc định: Bàn 1 .. Bàn 12)
INSERT INTO public.cafe_tables (id, name, sort_order, status) VALUES
  ('tbl_1',  'Bàn 1',  1,  'empty'),
  ('tbl_2',  'Bàn 2',  2,  'empty'),
  ('tbl_3',  'Bàn 3',  3,  'empty'),
  ('tbl_4',  'Bàn 4',  4,  'empty'),
  ('tbl_5',  'Bàn 5',  5,  'empty'),
  ('tbl_6',  'Bàn 6',  6,  'empty'),
  ('tbl_7',  'Bàn 7',  7,  'empty'),
  ('tbl_8',  'Bàn 8',  8,  'empty'),
  ('tbl_9',  'Bàn 9',  9,  'empty'),
  ('tbl_10', 'Bàn 10', 10, 'empty'),
  ('tbl_11', 'Bàn 11', 11, 'empty'),
  ('tbl_12', 'Bàn 12', 12, 'empty')
ON CONFLICT (id) DO NOTHING;

-- 5. SHOP SETTINGS (Gió Cao Nguyên Coffee — Buôn Ma Thuột)
INSERT INTO public.shop_settings (
  id,
  shop_name,
  shop_subtitle,
  shop_address,
  shop_phone,
  shop_footer,
  size_prices,
  shifts,
  promo_codes
) VALUES (
  'default',
  'Gió Cao Nguyên Coffee',
  'Coffee & Tea — Hệ Thống Order & Quản Trị',
  'Võ Nguyên Giáp, TP.Buôn Ma Thuột, Đắk Lắk',
  '0909 123 456',
  'Cảm ơn quý khách & hẹn gặp lại!',
  '{"S":0,"M":5000,"L":10000}'::jsonb,
  '{"morning":{"start":"07:00","end":"12:00"},"afternoon":{"start":"13:00","end":"17:00"},"evening":{"start":"17:30","end":"22:30"}}'::jsonb,
  '{"GIAM10":{"type":"percent","value":10,"label":"Giảm 10%","active":true},"FREE5K":{"type":"fixed","value":5000,"label":"Giảm 5.000đ","active":true}}'::jsonb
)
ON CONFLICT (id) DO NOTHING;
