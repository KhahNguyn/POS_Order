-- ============================================================================
-- Gió Cao Nguyên Coffee & Tea POS — Centralized PostgreSQL / Supabase Schema
-- 11 normalized tables, strict RLS policies, atomic RPCs, and Realtime setup.
-- Idempotent where possible so it can be safely run in Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABLES (11 Normalized Tables)
-- ============================================================================

-- 1.1 Staff Profiles (linked 1:1 with Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE,
  full_name text NOT NULL DEFAULT 'Nhân viên',
  role text NOT NULL DEFAULT 'cashier'
    CHECK (role IN ('admin', 'manager', 'cashier', 'barista')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.2 Menu Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id text PRIMARY KEY,
  name text NOT NULL,
  icon text NOT NULL DEFAULT '☕',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.3 Products
CREATE TABLE IF NOT EXISTS public.products (
  id text PRIMARY KEY,
  category_id text NOT NULL REFERENCES public.categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  base_price numeric(12, 0) NOT NULL CHECK (base_price >= 0),
  temp_options text[] NOT NULL DEFAULT ARRAY['iced']::text[],
  default_temp text NOT NULL DEFAULT 'iced'
    CHECK (default_temp IN ('iced', 'hot', 'none')),
  is_snack boolean NOT NULL DEFAULT false,
  is_available boolean NOT NULL DEFAULT true,
  image_url text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.4 Toppings
CREATE TABLE IF NOT EXISTS public.toppings (
  id text PRIMARY KEY,
  name text NOT NULL,
  price numeric(12, 0) NOT NULL CHECK (price >= 0),
  is_available boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.5 Cafe Tables (FK current_order_id -> orders added after orders table)
CREATE TABLE IF NOT EXISTS public.cafe_tables (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'empty'
    CHECK (status IN ('empty', 'occupied')),
  current_order_id uuid NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.6 Orders
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text NOT NULL UNIQUE,
  user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  staff_name text NOT NULL,
  order_type text NOT NULL DEFAULT 'dine_in'
    CHECK (order_type IN ('dine_in', 'takeaway', 'delivery')),
  table_id text NULL REFERENCES public.cafe_tables(id) ON DELETE SET NULL,
  table_number text NOT NULL DEFAULT '',
  subtotal numeric(12, 0) NOT NULL CHECK (subtotal >= 0),
  discount numeric(12, 0) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total numeric(12, 0) NOT NULL CHECK (total >= 0),
  promo_code text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'voided')),
  prep_status text NOT NULL DEFAULT 'pending'
    CHECK (prep_status IN ('pending', 'preparing', 'ready', 'served')),
  void_reason text NOT NULL DEFAULT '',
  voided_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  voided_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_orders_total_le_subtotal CHECK (total <= subtotal)
);

-- Deferred FK for cafe_tables.current_order_id -> orders.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_cafe_tables_current_order'
  ) THEN
    ALTER TABLE public.cafe_tables
      ADD CONSTRAINT fk_cafe_tables_current_order
      FOREIGN KEY (current_order_id)
      REFERENCES public.orders(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 1.7 Order Items (immutable snapshot of product name & price at sale time)
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id text NULL REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  unit_price numeric(12, 0) NOT NULL CHECK (unit_price >= 0),
  temp text NOT NULL DEFAULT 'iced'
    CHECK (temp IN ('iced', 'hot', 'none')),
  size text NOT NULL DEFAULT 'S'
    CHECK (size IN ('S', 'M', 'L', 'none')),
  ice_option text NOT NULL DEFAULT '',
  sugar_option text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  quantity integer NOT NULL CHECK (quantity > 0),
  line_total numeric(12, 0) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1.8 Order Item Toppings (immutable snapshot of topping name & price)
CREATE TABLE IF NOT EXISTS public.order_item_toppings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  topping_id text NULL REFERENCES public.toppings(id) ON DELETE SET NULL,
  topping_name text NOT NULL,
  price numeric(12, 0) NOT NULL CHECK (price >= 0)
);

-- 1.9 Payments
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  method text NOT NULL DEFAULT 'cash'
    CHECK (method IN ('cash', 'transfer', 'card', 'ewallet')),
  amount_paid numeric(12, 0) NOT NULL CHECK (amount_paid >= 0),
  change_amount numeric(12, 0) NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
  status text NOT NULL DEFAULT 'paid'
    CHECK (status IN ('paid', 'refunded', 'pending')),
  paid_at timestamptz NOT NULL DEFAULT now()
);

-- 1.10 Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL DEFAULT 'order',
  target_id text NOT NULL,
  reason text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1.11 Shop Settings (singleton row id = 'default')
CREATE TABLE IF NOT EXISTS public.shop_settings (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  shop_name text NOT NULL,
  shop_subtitle text NOT NULL DEFAULT '',
  shop_address text NOT NULL DEFAULT '',
  shop_phone text NOT NULL DEFAULT '',
  shop_footer text NOT NULL DEFAULT '',
  size_prices jsonb NOT NULL DEFAULT '{"S":0,"M":5000,"L":10000}'::jsonb,
  shifts jsonb NOT NULL DEFAULT '{"morning":{"start":"07:00","end":"12:00"},"afternoon":{"start":"13:00","end":"17:00"},"evening":{"start":"17:30","end":"22:30"}}'::jsonb,
  promo_codes jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_is_available ON public.products(is_available);

CREATE INDEX IF NOT EXISTS idx_cafe_tables_status ON public.cafe_tables(status);
CREATE INDEX IF NOT EXISTS idx_cafe_tables_current_order_id ON public.cafe_tables(current_order_id);

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_prep_status ON public.orders(prep_status);
CREATE INDEX IF NOT EXISTS idx_orders_order_code ON public.orders(order_code);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_table_id ON public.orders(table_id);
CREATE INDEX IF NOT EXISTS idx_orders_status_created_at ON public.orders(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items(product_id);

CREATE INDEX IF NOT EXISTS idx_order_item_toppings_order_item_id ON public.order_item_toppings(order_item_id);
CREATE INDEX IF NOT EXISTS idx_order_item_toppings_topping_id ON public.order_item_toppings(topping_id);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON public.payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON public.payments(paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target_id ON public.audit_logs(target_id);

-- ============================================================================
-- 3. TRIGGERS (updated_at & auto-profile on auth.users signup)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_toppings_updated_at ON public.toppings;
CREATE TRIGGER trg_toppings_updated_at
  BEFORE UPDATE ON public.toppings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_cafe_tables_updated_at ON public.cafe_tables;
CREATE TRIGGER trg_cafe_tables_updated_at
  BEFORE UPDATE ON public.cafe_tables
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_shop_settings_updated_at ON public.shop_settings;
CREATE TRIGGER trg_shop_settings_updated_at
  BEFORE UPDATE ON public.shop_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision a profile row (default role = 'cashier') when a user signs up.
-- Admin/manager elevation must be done explicitly by an existing admin or via SQL Editor.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, full_name, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'username', split_part(NEW.email, '@', 1)),
    COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name', ''), split_part(NEW.email, '@', 1), 'Nhân viên'),
    'cashier',
    true
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ============================================================================
-- 4. AUTH / ROLE HELPER FUNCTIONS FOR RLS & RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_active = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_active = true
        AND p.role IN ('admin', 'manager')
    );
$$;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) — Default Deny All on Every Table
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.toppings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cafe_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_item_toppings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_settings ENABLE ROW LEVEL SECURITY;

-- 5.1 profiles
DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_self_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin_or_manager());

DROP POLICY IF EXISTS "profiles_insert_admin" ON public.profiles;
CREATE POLICY "profiles_insert_admin"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "profiles_update_self_limited_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_limited_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin_or_manager())
  WITH CHECK (
    public.is_admin_or_manager()
    OR (
      id = auth.uid()
      AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
      AND is_active = (SELECT p.is_active FROM public.profiles p WHERE p.id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "profiles_delete_admin" ON public.profiles;
CREATE POLICY "profiles_delete_admin"
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.is_admin_or_manager());

-- 5.2 categories
DROP POLICY IF EXISTS "categories_select_staff" ON public.categories;
CREATE POLICY "categories_select_staff"
  ON public.categories FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "categories_insert_admin" ON public.categories;
CREATE POLICY "categories_insert_admin"
  ON public.categories FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "categories_update_admin" ON public.categories;
CREATE POLICY "categories_update_admin"
  ON public.categories FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "categories_delete_admin" ON public.categories;
CREATE POLICY "categories_delete_admin"
  ON public.categories FOR DELETE
  TO authenticated
  USING (public.is_admin_or_manager());

-- 5.3 products
DROP POLICY IF EXISTS "products_select_staff" ON public.products;
CREATE POLICY "products_select_staff"
  ON public.products FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "products_insert_admin" ON public.products;
CREATE POLICY "products_insert_admin"
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "products_update_admin" ON public.products;
CREATE POLICY "products_update_admin"
  ON public.products FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "products_delete_admin" ON public.products;
CREATE POLICY "products_delete_admin"
  ON public.products FOR DELETE
  TO authenticated
  USING (public.is_admin_or_manager());

-- 5.4 toppings
DROP POLICY IF EXISTS "toppings_select_staff" ON public.toppings;
CREATE POLICY "toppings_select_staff"
  ON public.toppings FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "toppings_insert_admin" ON public.toppings;
CREATE POLICY "toppings_insert_admin"
  ON public.toppings FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "toppings_update_admin" ON public.toppings;
CREATE POLICY "toppings_update_admin"
  ON public.toppings FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "toppings_delete_admin" ON public.toppings;
CREATE POLICY "toppings_delete_admin"
  ON public.toppings FOR DELETE
  TO authenticated
  USING (public.is_admin_or_manager());

-- 5.5 cafe_tables
DROP POLICY IF EXISTS "cafe_tables_select_staff" ON public.cafe_tables;
CREATE POLICY "cafe_tables_select_staff"
  ON public.cafe_tables FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "cafe_tables_insert_admin" ON public.cafe_tables;
CREATE POLICY "cafe_tables_insert_admin"
  ON public.cafe_tables FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "cafe_tables_update_staff" ON public.cafe_tables;
CREATE POLICY "cafe_tables_update_staff"
  ON public.cafe_tables FOR UPDATE
  TO authenticated
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

DROP POLICY IF EXISTS "cafe_tables_delete_admin" ON public.cafe_tables;
CREATE POLICY "cafe_tables_delete_admin"
  ON public.cafe_tables FOR DELETE
  TO authenticated
  USING (public.is_admin_or_manager());

-- 5.6 orders (read by staff; mutations enforced via atomic SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "orders_select_staff" ON public.orders;
CREATE POLICY "orders_select_staff"
  ON public.orders FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

-- 5.7 order_items (read by staff; mutations enforced via atomic RPCs)
DROP POLICY IF EXISTS "order_items_select_staff" ON public.order_items;
CREATE POLICY "order_items_select_staff"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

-- 5.8 order_item_toppings (read by staff; mutations enforced via atomic RPCs)
DROP POLICY IF EXISTS "order_item_toppings_select_staff" ON public.order_item_toppings;
CREATE POLICY "order_item_toppings_select_staff"
  ON public.order_item_toppings FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

-- 5.9 payments (read by staff; mutations enforced via atomic RPCs)
DROP POLICY IF EXISTS "payments_select_staff" ON public.payments;
CREATE POLICY "payments_select_staff"
  ON public.payments FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

-- 5.10 audit_logs (read-only for admin/manager; written only by SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin_or_manager());

-- 5.11 shop_settings
DROP POLICY IF EXISTS "shop_settings_select_staff" ON public.shop_settings;
CREATE POLICY "shop_settings_select_staff"
  ON public.shop_settings FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "shop_settings_insert_admin" ON public.shop_settings;
CREATE POLICY "shop_settings_insert_admin"
  ON public.shop_settings FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "shop_settings_update_admin" ON public.shop_settings;
CREATE POLICY "shop_settings_update_admin"
  ON public.shop_settings FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

-- ============================================================================
-- 6. ATOMIC POSTGRESQL RPC FUNCTIONS (SECURITY DEFINER)
-- ============================================================================

-- 6.1 create_pos_order(p_payload jsonb)
-- Validates product prices & availability from DB, generates unique daily
-- order_code (HD-YYYYMMDD-001) safely via advisory lock, inserts orders +
-- order_items + order_item_toppings + payments atomically, and updates
-- cafe_tables if dine_in.
CREATE OR REPLACE FUNCTION public.create_pos_order(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_settings public.shop_settings%ROWTYPE;

  v_order_type text;
  v_table_id text;
  v_table_number text;
  v_table_name text;
  v_payment_method text;
  v_promo_code text;
  v_items jsonb;

  v_item jsonb;
  v_product public.products%ROWTYPE;
  v_qty integer;
  v_size text;
  v_temp text;
  v_size_upcharge numeric(12, 0);
  v_topping_elem jsonb;
  v_topping_id text;
  v_topping public.toppings%ROWTYPE;
  v_item_toppings_sum numeric(12, 0);
  v_unit_price numeric(12, 0);
  v_line_total numeric(12, 0);

  v_subtotal numeric(12, 0) := 0;
  v_discount numeric(12, 0) := 0;
  v_total numeric(12, 0) := 0;
  v_amount_paid numeric(12, 0) := 0;
  v_change_amount numeric(12, 0) := 0;
  v_promo_obj jsonb;
  v_all_snacks boolean := true;

  v_now_vn timestamp;
  v_date_compact text;
  v_prefix text;
  v_next_seq integer;
  v_order_code text;
  v_order_id uuid;
  v_order_item_id uuid;
  v_prep_status text;

  v_result_order jsonb;
  v_result_items jsonb := '[]'::jsonb;
  v_result_payment jsonb;
BEGIN
  -- 1. Authenticate & authorize active staff
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_uid AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: active staff profile required' USING ERRCODE = '42501';
  END IF;

  -- 2. Validate payload structure
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payload: expected JSON object' USING ERRCODE = '22023';
  END IF;

  v_items := p_payload -> 'items';
  IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'Invalid payload: order must contain at least one item' USING ERRCODE = '22023';
  END IF;

  v_order_type := COALESCE(NULLIF(trim(COALESCE(p_payload ->> 'order_type', p_payload ->> 'orderType')), ''), 'dine_in');
  IF v_order_type NOT IN ('dine_in', 'takeaway', 'delivery') THEN
    RAISE EXCEPTION 'Invalid order_type: %', v_order_type USING ERRCODE = '22023';
  END IF;

  v_payment_method := COALESCE(NULLIF(trim(COALESCE(p_payload ->> 'payment_method', p_payload ->> 'paymentMethod')), ''), 'cash');
  IF v_payment_method NOT IN ('cash', 'transfer', 'card', 'ewallet') THEN
    RAISE EXCEPTION 'Invalid payment_method: %', v_payment_method USING ERRCODE = '22023';
  END IF;

  v_table_id := NULLIF(trim(COALESCE(p_payload ->> 'table_id', p_payload ->> 'tableId', '')), '');
  v_table_number := trim(COALESCE(p_payload ->> 'table_number', p_payload ->> 'tableNumber', ''));
  v_promo_code := upper(trim(COALESCE(p_payload ->> 'promo_code', p_payload ->> 'promoCode', '')));

  IF v_table_id IS NOT NULL THEN
    SELECT name INTO v_table_name
    FROM public.cafe_tables
    WHERE id = v_table_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid table_id: %', v_table_id USING ERRCODE = '22023';
    END IF;

    IF v_table_number = '' THEN
      v_table_number := v_table_name;
    END IF;
  END IF;

  -- Load shop settings (size prices & promo codes)
  SELECT * INTO v_settings
  FROM public.shop_settings
  WHERE id = 'default';

  -- 3. Pre-validate every item and calculate authoritative subtotal
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items)
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = COALESCE(v_item ->> 'product_id', v_item ->> 'productId');

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found: %', COALESCE(v_item ->> 'product_id', v_item ->> 'productId', 'NULL') USING ERRCODE = '22023';
    END IF;

    IF NOT v_product.is_available THEN
      RAISE EXCEPTION 'Product is currently unavailable: %', v_product.name USING ERRCODE = '22023';
    END IF;

    v_qty := COALESCE((v_item ->> 'quantity')::integer, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity for product %', v_product.name USING ERRCODE = '22023';
    END IF;

    IF NOT v_product.is_snack THEN
      v_all_snacks := false;
    END IF;

    v_size := COALESCE(NULLIF(trim(v_item ->> 'size'), ''), CASE WHEN v_product.is_snack THEN 'none' ELSE 'S' END);
    IF v_size NOT IN ('S', 'M', 'L', 'none') THEN
      RAISE EXCEPTION 'Invalid size % for product %', v_size, v_product.name USING ERRCODE = '22023';
    END IF;

    v_size_upcharge := 0;
    IF NOT v_product.is_snack AND v_size <> 'none' AND v_settings.size_prices ? v_size THEN
      v_size_upcharge := COALESCE((v_settings.size_prices ->> v_size)::numeric(12, 0), 0);
    END IF;

    v_item_toppings_sum := 0;
    IF jsonb_typeof(v_item -> 'toppings') = 'array' THEN
      FOR v_topping_elem IN SELECT * FROM jsonb_array_elements(v_item -> 'toppings')
      LOOP
        IF jsonb_typeof(v_topping_elem) = 'string' THEN
          v_topping_id := v_topping_elem #>> '{}';
        ELSE
          v_topping_id := COALESCE(v_topping_elem ->> 'topping_id', v_topping_elem ->> 'id');
        END IF;

        IF v_topping_id IS NOT NULL AND v_topping_id <> '' THEN
          SELECT * INTO v_topping
          FROM public.toppings
          WHERE id = v_topping_id;

          IF NOT FOUND OR NOT v_topping.is_available THEN
            RAISE EXCEPTION 'Topping unavailable or not found: %', v_topping_id USING ERRCODE = '22023';
          END IF;

          v_item_toppings_sum := v_item_toppings_sum + v_topping.price;
        END IF;
      END LOOP;
    END IF;

    v_unit_price := v_product.base_price + v_size_upcharge + v_item_toppings_sum;
    v_line_total := v_unit_price * v_qty;
    v_subtotal := v_subtotal + v_line_total;
  END LOOP;

  -- 4. Compute authoritative discount
  IF v_promo_code <> '' AND v_settings.promo_codes ? v_promo_code THEN
    v_promo_obj := v_settings.promo_codes -> v_promo_code;
    IF COALESCE((v_promo_obj ->> 'active')::boolean, false) THEN
      IF (v_promo_obj ->> 'type') = 'percent' THEN
        v_discount := ROUND(v_subtotal * COALESCE((v_promo_obj ->> 'value')::numeric, 0) / 100.0);
      ELSIF (v_promo_obj ->> 'type') = 'fixed' THEN
        v_discount := COALESCE((v_promo_obj ->> 'value')::numeric(12, 0), 0);
      END IF;
    END IF;
  ELSIF (p_payload ? 'discount') AND v_profile.role IN ('admin', 'manager') THEN
    v_discount := GREATEST(0, COALESCE((p_payload ->> 'discount')::numeric(12, 0), 0));
  END IF;

  v_discount := LEAST(v_discount, v_subtotal);
  v_total := GREATEST(v_subtotal - v_discount, 0);

  v_amount_paid := COALESCE(
    NULLIF((COALESCE(p_payload ->> 'amount_paid', p_payload ->> 'cashReceived'))::numeric(12, 0), 0),
    v_total
  );
  IF v_amount_paid < v_total THEN
    v_amount_paid := v_total;
  END IF;
  v_change_amount := GREATEST(v_amount_paid - v_total, 0);

  -- 5. Generate race-free daily order code HD-YYYYMMDD-001 (Asia/Ho_Chi_Minh)
  v_now_vn := timezone('Asia/Ho_Chi_Minh', now());
  v_date_compact := to_char(v_now_vn, 'YYYYMMDD');
  v_prefix := 'HD-' || v_date_compact || '-';

  PERFORM pg_advisory_xact_lock(hashtext('gcn_pos_order_code_' || v_date_compact));

  SELECT COALESCE(
    MAX(
      CASE
        WHEN substring(order_code FROM length(v_prefix) + 1) ~ '^[0-9]+$'
          THEN substring(order_code FROM length(v_prefix) + 1)::integer
        ELSE 0
      END
    ),
    0
  ) + 1
  INTO v_next_seq
  FROM public.orders
  WHERE order_code LIKE v_prefix || '%';

  v_order_code := v_prefix || lpad(v_next_seq::text, 3, '0');
  v_prep_status := CASE WHEN v_all_snacks THEN 'served' ELSE 'pending' END;

  -- 6. Insert order header
  INSERT INTO public.orders (
    order_code,
    user_id,
    staff_name,
    order_type,
    table_id,
    table_number,
    subtotal,
    discount,
    total,
    promo_code,
    status,
    prep_status
  )
  VALUES (
    v_order_code,
    v_uid,
    COALESCE(NULLIF(trim(COALESCE(p_payload ->> 'staff_name', p_payload ->> 'staffName', '')), ''), v_profile.full_name),
    v_order_type,
    CASE WHEN v_order_type = 'dine_in' THEN v_table_id ELSE NULL END,
    v_table_number,
    v_subtotal,
    v_discount,
    v_total,
    v_promo_code,
    'completed',
    v_prep_status
  )
  RETURNING id INTO v_order_id;

  -- 7. Insert order items & topping snapshots
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items)
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = COALESCE(v_item ->> 'product_id', v_item ->> 'productId');

    v_qty := (v_item ->> 'quantity')::integer;
    v_size := COALESCE(NULLIF(trim(v_item ->> 'size'), ''), CASE WHEN v_product.is_snack THEN 'none' ELSE 'S' END);
    v_temp := COALESCE(NULLIF(trim(v_item ->> 'temp'), ''), v_product.default_temp);
    IF v_temp NOT IN ('iced', 'hot', 'none') THEN
      v_temp := v_product.default_temp;
    END IF;

    v_size_upcharge := 0;
    IF NOT v_product.is_snack AND v_size <> 'none' AND v_settings.size_prices ? v_size THEN
      v_size_upcharge := COALESCE((v_settings.size_prices ->> v_size)::numeric(12, 0), 0);
    END IF;

    v_item_toppings_sum := 0;
    IF jsonb_typeof(v_item -> 'toppings') = 'array' THEN
      FOR v_topping_elem IN SELECT * FROM jsonb_array_elements(v_item -> 'toppings')
      LOOP
        IF jsonb_typeof(v_topping_elem) = 'string' THEN
          v_topping_id := v_topping_elem #>> '{}';
        ELSE
          v_topping_id := COALESCE(v_topping_elem ->> 'topping_id', v_topping_elem ->> 'id');
        END IF;

        IF v_topping_id IS NOT NULL AND v_topping_id <> '' THEN
          SELECT * INTO v_topping FROM public.toppings WHERE id = v_topping_id;
          v_item_toppings_sum := v_item_toppings_sum + v_topping.price;
        END IF;
      END LOOP;
    END IF;

    v_unit_price := v_product.base_price + v_size_upcharge + v_item_toppings_sum;
    v_line_total := v_unit_price * v_qty;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_name,
      unit_price,
      temp,
      size,
      ice_option,
      sugar_option,
      note,
      quantity,
      line_total
    )
    VALUES (
      v_order_id,
      v_product.id,
      v_product.name,
      v_unit_price,
      v_temp,
      v_size,
      COALESCE(v_item ->> 'ice_option', v_item ->> 'iceOption', ''),
      COALESCE(v_item ->> 'sugar_option', v_item ->> 'sugarOption', ''),
      COALESCE(v_item ->> 'note', ''),
      v_qty,
      v_line_total
    )
    RETURNING id INTO v_order_item_id;

    IF jsonb_typeof(v_item -> 'toppings') = 'array' THEN
      FOR v_topping_elem IN SELECT * FROM jsonb_array_elements(v_item -> 'toppings')
      LOOP
        IF jsonb_typeof(v_topping_elem) = 'string' THEN
          v_topping_id := v_topping_elem #>> '{}';
        ELSE
          v_topping_id := COALESCE(v_topping_elem ->> 'topping_id', v_topping_elem ->> 'id');
        END IF;

        IF v_topping_id IS NOT NULL AND v_topping_id <> '' THEN
          SELECT * INTO v_topping FROM public.toppings WHERE id = v_topping_id;
          INSERT INTO public.order_item_toppings (
            order_item_id,
            topping_id,
            topping_name,
            price
          )
          VALUES (
            v_order_item_id,
            v_topping.id,
            v_topping.name,
            v_topping.price
          );
        END IF;
      END LOOP;
    END IF;

    v_result_items := v_result_items || jsonb_build_array(
      (SELECT to_jsonb(oi) FROM public.order_items oi WHERE oi.id = v_order_item_id)
    );
  END LOOP;

  -- 8. Insert payment record
  INSERT INTO public.payments (
    order_id,
    method,
    amount_paid,
    change_amount,
    status
  )
  VALUES (
    v_order_id,
    v_payment_method,
    v_amount_paid,
    v_change_amount,
    'paid'
  )
  RETURNING to_jsonb(payments.*) INTO v_result_payment;

  -- 9. Occupy table if dine_in and table_id specified
  IF v_order_type = 'dine_in' AND v_table_id IS NOT NULL THEN
    UPDATE public.cafe_tables
    SET status = 'occupied',
        current_order_id = v_order_id,
        updated_at = now()
    WHERE id = v_table_id;
  END IF;

  SELECT to_jsonb(o.*) INTO v_result_order
  FROM public.orders o
  WHERE o.id = v_order_id;

  RETURN jsonb_build_object(
    'order', v_result_order,
    'items', v_result_items,
    'payment', v_result_payment
  );
END;
$$;

-- 6.2 void_pos_order(p_order_id uuid, p_reason text)
-- Checks admin/manager permission, marks order status='voided', refunds payment,
-- releases any linked table, and appends an immutable audit_logs entry.
CREATE OR REPLACE FUNCTION public.void_pos_order(
  p_order_id uuid,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_reason text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_uid AND is_active = true;

  IF NOT FOUND OR v_profile.role NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Forbidden: only admin or manager can void orders' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status = 'voided' THEN
    RAISE EXCEPTION 'Order % is already voided', v_order.order_code USING ERRCODE = '22023';
  END IF;

  v_reason := COALESCE(NULLIF(trim(p_reason), ''), 'Hủy theo yêu cầu');

  UPDATE public.orders
  SET status = 'voided',
      void_reason = v_reason,
      voided_by = v_uid,
      voided_at = now(),
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.payments
  SET status = 'refunded'
  WHERE order_id = p_order_id;

  UPDATE public.cafe_tables
  SET status = 'empty',
      current_order_id = NULL,
      updated_at = now()
  WHERE current_order_id = p_order_id;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_name,
    action,
    entity_type,
    target_id,
    reason,
    metadata
  )
  VALUES (
    v_uid,
    v_profile.full_name,
    'VOID_ORDER',
    'order',
    v_order.order_code,
    v_reason,
    jsonb_build_object(
      'order_id', v_order.id,
      'previous_total', v_order.total,
      'table_id', v_order.table_id
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'order_code', v_order.order_code,
    'status', 'voided',
    'void_reason', v_reason
  );
END;
$$;

-- 6.3 update_prep_status(p_order_id uuid, p_prep_status text)
-- Updates orders.prep_status ('pending' -> 'preparing' -> 'ready' -> 'served')
-- and frees any linked cafe_table when marked 'served'.
CREATE OR REPLACE FUNCTION public.update_prep_status(
  p_order_id uuid,
  p_prep_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_released_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_uid AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: active staff profile required' USING ERRCODE = '42501';
  END IF;

  IF p_prep_status NOT IN ('pending', 'preparing', 'ready', 'served') THEN
    RAISE EXCEPTION 'Invalid prep_status: %', p_prep_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status = 'voided' THEN
    RAISE EXCEPTION 'Cannot update prep_status of a voided order' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
  SET prep_status = p_prep_status,
      updated_at = now()
  WHERE id = p_order_id;

  IF p_prep_status = 'served' THEN
    UPDATE public.cafe_tables
    SET status = 'empty',
        current_order_id = NULL,
        updated_at = now()
    WHERE current_order_id = p_order_id;

    GET DIAGNOSTICS v_released_count = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'order_code', v_order.order_code,
    'prep_status', p_prep_status,
    'table_released', (v_released_count > 0)
  );
END;
$$;

-- Restrict RPC execution to authenticated users only
REVOKE ALL ON FUNCTION public.create_pos_order(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_pos_order(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.void_pos_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_pos_order(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_prep_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_prep_status(uuid, text) TO authenticated;

-- ============================================================================
-- 7. SUPABASE REALTIME PUBLICATION
-- ============================================================================

DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY['orders', 'products', 'categories', 'toppings', 'cafe_tables']
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;
