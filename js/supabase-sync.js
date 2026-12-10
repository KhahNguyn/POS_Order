/**
 * CoffeeCloud - Supabase Auth + Real-time 2-Way Sync Layer for Gió Cao Nguyên Coffee POS
 * Zero-build browser module (works on file://, GitHub Pages, Vercel).
 * Uses @supabase/supabase-js v2 (`window.supabase.createClient`) when available,
 * and stays cleanly in 'local' mode with zero errors when unconfigured or offline.
 */
(function (global) {
  const CLOUD_STORAGE_KEY = "annhien_pos_cloud_config_v1";
  const DEFAULT_TIMEOUT_MS = 10000;
  const DEFAULT_POLL_MS = 15000;
  const SNAPSHOT_ORDER_LIMIT = 200;
  const IN_CHUNK_SIZE = 80;
  const VALID_PREP_STATUSES = ["pending", "preparing", "ready", "served"];
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  let cachedClient = null;
  let cachedClientSig = "";
  let internalAuthSub = null;
  let activeUnsubscribe = null;

  let authState = {
    authenticated: false,
    session: null,
    user: null,
    profile: null
  };

  function normalizeUrl(rawUrl) {
    return String(rawUrl || "").trim().replace(/\/+$/, "");
  }

  function isValidUuid(value) {
    return typeof value === "string" && UUID_RE.test(value.trim());
  }

  function isValidSupabaseUrl(url) {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") return true;
      if (
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
      ) {
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function readLocalStorageConfig() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(CLOUD_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const url = normalizeUrl(parsed && (parsed.url || parsed.SUPABASE_URL));
      const anonKey = String((parsed && (parsed.anonKey || parsed.SUPABASE_ANON_KEY)) || "").trim();
      if (url && anonKey) {
        return { url, anonKey, source: "localStorage" };
      }
    } catch (_) {
      // Ignore storage/parse errors (e.g. restricted storage contexts)
    }
    return null;
  }

  function readWindowConfig() {
    try {
      const cfg = global.POS_CLOUD_CONFIG;
      if (!cfg) return null;
      let resolved = cfg;
      if (typeof cfg.getConfig === "function") {
        const res = cfg.getConfig();
        if (res && typeof res === "object") resolved = res;
      }
      const url = normalizeUrl(resolved.SUPABASE_URL || resolved.url);
      const anonKey = String(resolved.SUPABASE_ANON_KEY || resolved.anonKey || "").trim();
      if (url && anonKey) {
        return { url, anonKey, source: "window" };
      }
    } catch (_) {
      // Ignore
    }
    return null;
  }

  function getConfig() {
    const localCfg = readLocalStorageConfig();
    if (localCfg) return localCfg;
    const winCfg = readWindowConfig();
    if (winCfg) return winCfg;
    return { url: "", anonKey: "", source: "none" };
  }

  function isConfigured() {
    const cfg = getConfig();
    return isValidSupabaseUrl(cfg.url) && cfg.anonKey.length > 0;
  }

  function getMode() {
    return isConfigured() ? "cloud" : "local";
  }

  function clearAuthState() {
    authState = {
      authenticated: false,
      session: null,
      user: null,
      profile: null
    };
  }

  function stopRealtime() {
    if (typeof activeUnsubscribe === "function") {
      try {
        activeUnsubscribe();
      } catch (_) {
        // Ignore cleanup errors
      }
      activeUnsubscribe = null;
    }
  }

  function resetClient() {
    stopRealtime();
    if (internalAuthSub && typeof internalAuthSub.unsubscribe === "function") {
      try {
        internalAuthSub.unsubscribe();
      } catch (_) {
        // Ignore
      }
    }
    internalAuthSub = null;
    cachedClient = null;
    cachedClientSig = "";
    clearAuthState();
  }

  function saveConfig(url, anonKey) {
    const cleanUrl = normalizeUrl(url);
    const cleanKey = String(anonKey || "").trim();

    if (!isValidSupabaseUrl(cleanUrl)) {
      return {
        ok: false,
        error: "INVALID_URL",
        message: "URL Supabase không hợp lệ (cần bắt đầu bằng https://)."
      };
    }
    if (!cleanKey) {
      return {
        ok: false,
        error: "MISSING_ANON_KEY",
        message: "Vui lòng nhập Supabase Anon Key."
      };
    }

    try {
      global.localStorage.setItem(
        CLOUD_STORAGE_KEY,
        JSON.stringify({ url: cleanUrl, anonKey: cleanKey, updatedAt: new Date().toISOString() })
      );
      if (global.POS_CLOUD_CONFIG && typeof global.POS_CLOUD_CONFIG.saveConfig === "function") {
        try {
          global.POS_CLOUD_CONFIG.saveConfig(cleanUrl, cleanKey);
        } catch (_) {
          // Ignore optional config helper error
        }
      }
      resetClient();
      return { ok: true, mode: "cloud", url: cleanUrl };
    } catch (_) {
      return {
        ok: false,
        error: "STORAGE_ERROR",
        message: "Không thể lưu cấu hình Cloud vào trình duyệt."
      };
    }
  }

  function clearConfig() {
    resetClient();
    try {
      if (global.localStorage) {
        global.localStorage.removeItem(CLOUD_STORAGE_KEY);
      }
      if (global.POS_CLOUD_CONFIG && typeof global.POS_CLOUD_CONFIG.clearConfig === "function") {
        try {
          global.POS_CLOUD_CONFIG.clearConfig();
        } catch (_) {
          // Ignore
        }
      }
    } catch (_) {
      // Ignore
    }
    return { ok: true, mode: getMode() };
  }

  function getSupabaseClient() {
    if (!isConfigured()) return null;
    if (!global.supabase || typeof global.supabase.createClient !== "function") {
      return null;
    }
    const cfg = getConfig();
    const sig = cfg.url + "::" + cfg.anonKey;
    if (cachedClient && cachedClientSig === sig) {
      return cachedClient;
    }
    resetClient();
    try {
      const client = global.supabase.createClient(cfg.url, cfg.anonKey);
      cachedClient = client;
      cachedClientSig = sig;

      if (client.auth && typeof client.auth.onAuthStateChange === "function") {
        const subRes = client.auth.onAuthStateChange((_event, session) => {
          const user = (session && session.user) || null;
          if (session && user) {
            const keepProfile =
              authState.profile && authState.profile.id === user.id ? authState.profile : null;
            authState = {
              authenticated: true,
              session,
              user,
              profile: keepProfile
            };
          } else {
            clearAuthState();
          }
        });
        internalAuthSub =
          (subRes && subRes.data && subRes.data.subscription) || null;
      }

      return cachedClient;
    } catch (_) {
      return null;
    }
  }

  function normalizeProfile(row) {
    if (!row || typeof row !== "object") return null;
    return {
      id: row.id,
      username: row.username || "",
      full_name: row.full_name || "Nhân viên",
      fullName: row.full_name || "Nhân viên",
      role: row.role || "cashier",
      is_active: row.is_active !== false,
      isActive: row.is_active !== false
    };
  }

  async function fetchProfile(client, userId) {
    if (!client || !userId) return null;
    try {
      const { data, error } = await client
        .from("profiles")
        .select("id, username, full_name, role, is_active")
        .eq("id", userId)
        .maybeSingle();
      if (error || !data) return null;
      return normalizeProfile(data);
    } catch (_) {
      return null;
    }
  }

  function isAuthenticated() {
    return isConfigured() && Boolean(authState.authenticated && authState.session && authState.user);
  }

  function getAuthState() {
    return {
      authenticated: isAuthenticated(),
      user: authState.user,
      profile: authState.profile
    };
  }

  async function signIn(email, password) {
    if (!isConfigured()) {
      return {
        ok: false,
        user: null,
        profile: null,
        error: "NOT_CONFIGURED",
        message: "Chưa cấu hình URL và Anon Key cho Supabase."
      };
    }

    const cleanEmail = String(email || "").trim();
    const rawPassword = String(password || "");
    if (!cleanEmail || !rawPassword) {
      return {
        ok: false,
        user: null,
        profile: null,
        error: "MISSING_CREDENTIALS",
        message: "Vui lòng nhập đầy đủ email và mật khẩu."
      };
    }

    const client = getSupabaseClient();
    if (!client || !client.auth) {
      return {
        ok: false,
        user: null,
        profile: null,
        error: "SDK_UNAVAILABLE",
        message: "Thư viện Supabase JS chưa sẵn sàng (kiểm tra kết nối mạng)."
      };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: cleanEmail,
        password: rawPassword
      });

      if (error || !data || !data.user || !data.session) {
        return {
          ok: false,
          user: null,
          profile: null,
          error: (error && error.code) || "AUTH_FAILED",
          message: (error && error.message) || "Đăng nhập Supabase thất bại."
        };
      }

      const profile = await fetchProfile(client, data.user.id);
      if (profile && profile.is_active === false) {
        try {
          await client.auth.signOut();
        } catch (_) {
          // Ignore
        }
        clearAuthState();
        return {
          ok: false,
          user: null,
          profile,
          error: "INACTIVE_PROFILE",
          message: "Tài khoản nhân viên đã bị vô hiệu hóa trên hệ thống."
        };
      }

      authState = {
        authenticated: true,
        session: data.session,
        user: data.user,
        profile
      };

      return {
        ok: true,
        session: data.session,
        user: data.user,
        profile,
        message: "Đăng nhập Supabase thành công."
      };
    } catch (err) {
      return {
        ok: false,
        user: null,
        profile: null,
        error: "NETWORK_ERROR",
        message: (err && err.message) || "Không thể kết nối tới Supabase Auth."
      };
    }
  }

  async function signOut() {
    stopRealtime();
    const client = getSupabaseClient();
    clearAuthState();

    if (client && client.auth) {
      try {
        await client.auth.signOut();
      } catch (_) {
        // Ignore network errors on signOut; local session is cleared
      }
    }

    return { ok: true, message: "Đã đăng xuất Supabase." };
  }

  async function getSession() {
    if (!isConfigured()) {
      clearAuthState();
      return { ok: false, skipped: true, session: null, user: null, profile: null };
    }

    const client = getSupabaseClient();
    if (!client || !client.auth) {
      clearAuthState();
      return { ok: false, skipped: true, session: null, user: null, profile: null };
    }

    try {
      const { data, error } = await client.auth.getSession();
      if (error) {
        clearAuthState();
        return {
          ok: false,
          session: null,
          user: null,
          profile: null,
          error: error.code || "SESSION_ERROR",
          message: error.message || "Không thể kiểm tra phiên đăng nhập."
        };
      }

      const session = (data && data.session) || null;
      const user = (session && session.user) || null;

      if (!session || !user) {
        clearAuthState();
        return { ok: true, session: null, user: null, profile: null };
      }

      const profile = await fetchProfile(client, user.id);
      authState = {
        authenticated: true,
        session,
        user,
        profile
      };

      return { ok: true, session, user, profile };
    } catch (err) {
      clearAuthState();
      return {
        ok: false,
        session: null,
        user: null,
        profile: null,
        error: "NETWORK_ERROR",
        message: (err && err.message) || "Lỗi kiểm tra phiên Supabase."
      };
    }
  }

  function onAuthStateChange(callback) {
    if (typeof callback !== "function") {
      return function noopUnsubscribe() {};
    }
    const client = getSupabaseClient();
    if (!client || !client.auth || typeof client.auth.onAuthStateChange !== "function") {
      return function noopUnsubscribe() {};
    }

    const { data } = client.auth.onAuthStateChange(async (event, session) => {
      const user = (session && session.user) || null;
      let profile = null;
      if (session && user) {
        profile =
          authState.profile && authState.profile.id === user.id
            ? authState.profile
            : await fetchProfile(client, user.id);
        authState = {
          authenticated: true,
          session,
          user,
          profile
        };
      } else {
        clearAuthState();
      }
      try {
        callback(event, session, profile);
      } catch (_) {
        // Prevent consumer callback errors from breaking auth listener
      }
    });

    const subscription = data && data.subscription;
    return function unsubscribeAuth() {
      if (subscription && typeof subscription.unsubscribe === "function") {
        try {
          subscription.unsubscribe();
        } catch (_) {
          // Ignore
        }
      }
    };
  }

  async function restFetch(path, options, overrideCfg) {
    const cfg = overrideCfg || getConfig();
    if (!isValidSupabaseUrl(cfg.url) || !cfg.anonKey) {
      return { ok: false, skipped: true, status: 0, error: "NOT_CONFIGURED", data: null };
    }

    const opts = options || {};
    const method = opts.method || "GET";
    const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    const bearer =
      (authState.session && authState.session.access_token) || cfg.anonKey;

    const headers = Object.assign(
      {
        apikey: cfg.anonKey,
        Authorization: "Bearer " + bearer,
        Accept: "application/json"
      },
      opts.body ? { "Content-Type": "application/json" } : {},
      opts.headers || {}
    );

    try {
      const response = await fetch(cfg.url + path, {
        method,
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: controller ? controller.signal : undefined
      });

      let data = null;
      const text = await response.text();
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (_) {
          data = text;
        }
      }

      if (!response.ok) {
        const msg =
          (data && typeof data === "object" && (data.message || data.error_description || data.error)) ||
          "HTTP " + response.status;
        return { ok: false, status: response.status, error: msg, data };
      }

      return { ok: true, status: response.status, data };
    } catch (err) {
      const isAbort = err && err.name === "AbortError";
      return {
        ok: false,
        status: 0,
        error: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort ? "Hết thời gian kết nối Supabase." : "Không thể kết nối mạng tới Supabase.",
        data: null
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function testConnection(overrideUrl, overrideAnonKey) {
    const cfg =
      overrideUrl || overrideAnonKey
        ? { url: normalizeUrl(overrideUrl), anonKey: String(overrideAnonKey || "").trim() }
        : getConfig();

    if (!isValidSupabaseUrl(cfg.url) || !cfg.anonKey) {
      return {
        ok: false,
        status: 0,
        error: "INVALID_CONFIG",
        message: "Thiếu hoặc sai định dạng Supabase URL / Anon Key."
      };
    }

    const start = Date.now();
    let res = await restFetch("/rest/v1/categories?select=id&limit=1", { method: "GET" }, cfg);

    // If categories table is not created yet or restricted, probe OpenAPI root as fallback
    if (!res.ok && res.status === 404) {
      res = await restFetch("/rest/v1/", { method: "GET" }, cfg);
    }

    const latencyMs = Date.now() - start;
    if (res.ok) {
      return {
        ok: true,
        status: res.status,
        latencyMs,
        message: `Kết nối Supabase thành công (${latencyMs}ms).`
      };
    }

    return {
      ok: false,
      status: res.status || 0,
      latencyMs,
      error: res.error || "CONNECTION_FAILED",
      message: res.message || `Kết nối thất bại (${res.error || "lỗi không xác định"}).`
    };
  }

  function requireAuthenticatedClient() {
    if (!isConfigured()) {
      return {
        ok: false,
        skipped: true,
        mode: "local",
        error: "NOT_CONFIGURED",
        message: "Đang chạy chế độ cục bộ."
      };
    }
    const client = getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        mode: "cloud",
        error: "SDK_UNAVAILABLE",
        message: "Chưa tải được Supabase JS SDK."
      };
    }
    if (!isAuthenticated()) {
      return {
        ok: false,
        mode: "cloud",
        error: "UNAUTHENTICATED",
        message: "Vui lòng đăng nhập tài khoản Supabase Auth trước khi đồng bộ."
      };
    }
    return { ok: true, client };
  }

  async function pushOrder(orderPayload) {
    if (!orderPayload || typeof orderPayload !== "object") {
      return {
        ok: false,
        data: null,
        error: "INVALID_PAYLOAD",
        message: "Dữ liệu đơn hàng không hợp lệ."
      };
    }

    const guard = requireAuthenticatedClient();
    if (!guard.ok) return Object.assign({ data: null }, guard);

    try {
      const { data, error } = await guard.client.rpc("create_pos_order", {
        p_payload: orderPayload
      });
      if (error) {
        return {
          ok: false,
          mode: "cloud",
          data: null,
          error: error.code || "RPC_ERROR",
          message: error.message || "Không thể tạo đơn hàng trên Supabase."
        };
      }
      return {
        ok: true,
        mode: "cloud",
        data,
        message: "Đã đồng bộ đơn hàng lên Supabase."
      };
    } catch (err) {
      return {
        ok: false,
        mode: "cloud",
        data: null,
        error: "CLIENT_ERROR",
        message: (err && err.message) || "Lỗi kết nối khi đẩy đơn lên Supabase."
      };
    }
  }

  async function voidOrder(orderId, reason) {
    if (!isValidUuid(orderId)) {
      return {
        ok: false,
        data: null,
        error: "INVALID_ORDER_ID",
        message: "Mã đơn hàng không phải UUID hợp lệ trên Supabase."
      };
    }

    const guard = requireAuthenticatedClient();
    if (!guard.ok) return Object.assign({ data: null }, guard);

    try {
      const { data, error } = await guard.client.rpc("void_pos_order", {
        p_order_id: orderId,
        p_reason: String(reason || "")
      });
      if (error) {
        return {
          ok: false,
          mode: "cloud",
          data: null,
          error: error.code || "RPC_ERROR",
          message: error.message || "Không thể hủy đơn hàng trên Supabase."
        };
      }
      return {
        ok: true,
        mode: "cloud",
        data,
        message: "Đã hủy đơn hàng trên Supabase."
      };
    } catch (err) {
      return {
        ok: false,
        mode: "cloud",
        data: null,
        error: "CLIENT_ERROR",
        message: (err && err.message) || "Lỗi kết nối khi hủy đơn trên Supabase."
      };
    }
  }

  async function updatePrepStatus(orderId, prepStatus) {
    if (!isValidUuid(orderId)) {
      return {
        ok: false,
        data: null,
        error: "INVALID_ORDER_ID",
        message: "Mã đơn hàng không phải UUID hợp lệ trên Supabase."
      };
    }
    if (!VALID_PREP_STATUSES.includes(prepStatus)) {
      return {
        ok: false,
        data: null,
        error: "INVALID_PREP_STATUS",
        message: "Trạng thái pha chế không hợp lệ."
      };
    }

    const guard = requireAuthenticatedClient();
    if (!guard.ok) return Object.assign({ data: null }, guard);

    try {
      const { data, error } = await guard.client.rpc("update_prep_status", {
        p_order_id: orderId,
        p_prep_status: prepStatus
      });
      if (error) {
        return {
          ok: false,
          mode: "cloud",
          data: null,
          error: error.code || "RPC_ERROR",
          message: error.message || "Không thể cập nhật trạng thái pha chế."
        };
      }
      return {
        ok: true,
        mode: "cloud",
        data,
        message: "Đã cập nhật trạng thái pha chế trên Supabase."
      };
    } catch (err) {
      return {
        ok: false,
        mode: "cloud",
        data: null,
        error: "CLIENT_ERROR",
        message: (err && err.message) || "Lỗi kết nối khi cập nhật pha chế."
      };
    }
  }

  async function releaseTable(tableId) {
    const cleanId = String(tableId || "").trim();
    if (!cleanId) {
      return {
        ok: false,
        error: "INVALID_TABLE_ID",
        message: "Mã bàn không hợp lệ."
      };
    }

    const guard = requireAuthenticatedClient();
    if (!guard.ok) return guard;

    try {
      const { error } = await guard.client
        .from("cafe_tables")
        .update({ status: "empty", current_order_id: null })
        .eq("id", cleanId);

      if (error) {
        return {
          ok: false,
          mode: "cloud",
          error: error.code || "UPDATE_ERROR",
          message: error.message || "Không thể trả bàn trên Supabase."
        };
      }

      return {
        ok: true,
        mode: "cloud",
        message: "Đã cập nhật trạng thái bàn trống trên Supabase."
      };
    } catch (err) {
      return {
        ok: false,
        mode: "cloud",
        error: "CLIENT_ERROR",
        message: (err && err.message) || "Lỗi kết nối khi trả bàn trên Supabase."
      };
    }
  }

  function chunkArray(arr, size) {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }

  async function fetchInChunks(client, table, column, ids) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const chunks = chunkArray(ids, IN_CHUNK_SIZE);
    const results = await Promise.all(
      chunks.map((chunk) => client.from(table).select("*").in(column, chunk))
    );
    const rows = [];
    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      if (!res.error && Array.isArray(res.data)) {
        for (let j = 0; j < res.data.length; j++) {
          rows.push(res.data[j]);
        }
      }
    }
    return rows;
  }

  function normalizeCategory(row) {
    return {
      id: row.id,
      name: row.name || "",
      icon: row.icon || "☕",
      sortOrder: Number(row.sort_order) || 0,
      isActive: row.is_active !== false
    };
  }

  function normalizeProduct(row) {
    const tempOptions = Array.isArray(row.temp_options) ? row.temp_options : [];
    return {
      id: row.id,
      categoryId: row.category_id,
      name: row.name || "",
      description: row.description || "",
      basePrice: Number(row.base_price) || 0,
      tempOptions,
      defaultTemp: row.default_temp || tempOptions[0] || "none",
      isSnack: Boolean(row.is_snack),
      isAvailable: row.is_available !== false,
      image: row.image_url || "",
      sortOrder: Number(row.sort_order) || 0
    };
  }

  function normalizeTopping(row) {
    return {
      id: row.id,
      name: row.name || "",
      price: Number(row.price) || 0,
      isAvailable: row.is_available !== false,
      sortOrder: Number(row.sort_order) || 0
    };
  }

  function normalizeTable(row) {
    return {
      id: row.id,
      name: row.name || "",
      sortOrder: Number(row.sort_order) || 0,
      status: row.status === "occupied" ? "occupied" : "empty",
      activeOrderId: row.current_order_id || null
    };
  }

  function normalizeOrder(row) {
    return {
      id: row.id,
      orderCode: row.order_code || "",
      userId: row.user_id || null,
      staffName: row.staff_name || "Thu ngân",
      orderType: row.order_type || "dine_in",
      tableId: row.table_id || null,
      tableNumber: row.table_number || "",
      createdAt: row.created_at || new Date().toISOString(),
      subtotal: Number(row.subtotal) || 0,
      discount: Number(row.discount) || 0,
      total: Number(row.total) || 0,
      promoCode: row.promo_code || "",
      status: row.status === "voided" ? "voided" : "completed",
      prepStatus: row.prep_status || "pending",
      voidReason: row.void_reason || ""
    };
  }

  function normalizeOrderDetail(row, toppingsByItemId) {
    const rawToppings = toppingsByItemId[row.id] || [];
    const toppings = rawToppings.map((t) => ({
      id: t.topping_id || t.id,
      name: t.topping_name || "",
      price: Number(t.price) || 0
    }));
    const toppingsPrice = toppings.reduce((sum, t) => sum + t.price, 0);

    return {
      id: row.id,
      orderId: row.order_id,
      productId: row.product_id || null,
      productName: row.product_name || "",
      unitPrice: Number(row.unit_price) || 0,
      temp: row.temp || "iced",
      size: row.size || "S",
      iceOption: row.ice_option || "",
      sugarOption: row.sugar_option || "",
      toppings,
      toppingsPrice,
      note: row.note || "",
      quantity: Number(row.quantity) || 1,
      lineTotal: Number(row.line_total) || 0
    };
  }

  function normalizePayment(row) {
    return {
      id: row.id,
      orderId: row.order_id,
      method: row.method || "cash",
      amountPaid: Number(row.amount_paid) || 0,
      changeAmount: Number(row.change_amount) || 0,
      paidAt: row.paid_at || new Date().toISOString(),
      status: row.status || "paid"
    };
  }

  function normalizeAuditLog(row) {
    return {
      id: row.id,
      action: row.action || "",
      targetId: row.target_id || "",
      actor: row.actor_name || "Quản Trị Viên",
      actorId: row.actor_id || null,
      entityType: row.entity_type || "order",
      reason: row.reason || "",
      metadata: row.metadata && typeof row.metadata === "object" ? row.metadata : {},
      createdAt: row.created_at || new Date().toISOString()
    };
  }

  function normalizeSettings(row) {
    if (!row || typeof row !== "object") return null;
    return {
      shopName: row.shop_name || "Gió Cao Nguyên Coffee",
      shopSubtitle: row.shop_subtitle || "Coffee & Tea — Hệ Thống Order & Quản Trị",
      shopAddress: row.shop_address || "",
      shopPhone: row.shop_phone || "",
      shopFooter: row.shop_footer || "Cảm ơn quý khách & hẹn gặp lại!",
      sizePrices:
        row.size_prices && typeof row.size_prices === "object"
          ? row.size_prices
          : { S: 0, M: 5000, L: 10000 },
      shifts:
        row.shifts && typeof row.shifts === "object"
          ? row.shifts
          : {
              morning: { start: "07:00", end: "12:00" },
              afternoon: { start: "13:00", end: "17:00" },
              evening: { start: "17:30", end: "22:30" }
            },
      promoCodes:
        row.promo_codes && typeof row.promo_codes === "object" ? row.promo_codes : {}
    };
  }

  async function pullFullSnapshot(options) {
    const guard = requireAuthenticatedClient();
    if (!guard.ok) return Object.assign({ data: null }, guard);

    const client = guard.client;
    const opts = options || {};
    const orderLimit = Math.max(1, Math.min(500, Number(opts.orderLimit) || SNAPSHOT_ORDER_LIMIT));

    try {
      const [catRes, prodRes, topRes, tblRes, ordRes, settingsRes, auditRes] = await Promise.all([
        client.from("categories").select("*").order("sort_order", { ascending: true }),
        client.from("products").select("*").order("sort_order", { ascending: true }),
        client.from("toppings").select("*").order("sort_order", { ascending: true }),
        client.from("cafe_tables").select("*").order("sort_order", { ascending: true }),
        client
          .from("orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(orderLimit),
        client.from("shop_settings").select("*").eq("id", "default").maybeSingle(),
        // Gracefully ignore 403/RLS errors on audit_logs for non-admin/manager roles
        client
          .from("audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200)
          .then(
            (res) => res,
            () => ({ data: [], error: null })
          )
      ]);

      const coreResults = [catRes, prodRes, topRes, tblRes, ordRes];
      const anyOk = coreResults.some((r) => r && !r.error);
      if (!anyOk) {
        const firstErr = coreResults.find((r) => r && r.error);
        return {
          ok: false,
          mode: "cloud",
          data: null,
          error: (firstErr && firstErr.error && firstErr.error.code) || "PULL_FAILED",
          message:
            (firstErr && firstErr.error && firstErr.error.message) ||
            "Không thể tải dữ liệu từ Supabase."
        };
      }

      const rawOrders = !ordRes.error && Array.isArray(ordRes.data) ? ordRes.data : [];
      const orderIds = rawOrders.map((o) => o.id).filter(Boolean);

      const [rawOrderItems, rawPayments] = await Promise.all([
        fetchInChunks(client, "order_items", "order_id", orderIds),
        fetchInChunks(client, "payments", "order_id", orderIds)
      ]);

      const orderItemIds = rawOrderItems.map((it) => it.id).filter(Boolean);
      const rawItemToppings = await fetchInChunks(
        client,
        "order_item_toppings",
        "order_item_id",
        orderItemIds
      );

      const toppingsByItemId = {};
      for (let i = 0; i < rawItemToppings.length; i++) {
        const row = rawItemToppings[i];
        const key = row.order_item_id;
        if (!key) continue;
        if (!toppingsByItemId[key]) toppingsByItemId[key] = [];
        toppingsByItemId[key].push(row);
      }

      const Categories =
        !catRes.error && Array.isArray(catRes.data) ? catRes.data.map(normalizeCategory) : null;
      const Products =
        !prodRes.error && Array.isArray(prodRes.data) ? prodRes.data.map(normalizeProduct) : null;
      const Toppings =
        !topRes.error && Array.isArray(topRes.data) ? topRes.data.map(normalizeTopping) : null;
      const Tables =
        !tblRes.error && Array.isArray(tblRes.data) ? tblRes.data.map(normalizeTable) : null;
      const Orders = !ordRes.error ? rawOrders.map(normalizeOrder) : null;
      const Order_Details = !ordRes.error
        ? rawOrderItems.map((it) => normalizeOrderDetail(it, toppingsByItemId))
        : null;
      const Payments = !ordRes.error ? rawPayments.map(normalizePayment) : null;
      const Audit_Log =
        auditRes && !auditRes.error && Array.isArray(auditRes.data)
          ? auditRes.data.map(normalizeAuditLog)
          : [];
      const Settings =
        settingsRes && !settingsRes.error && settingsRes.data
          ? normalizeSettings(settingsRes.data)
          : null;

      return {
        ok: true,
        mode: "cloud",
        fetchedAt: new Date().toISOString(),
        data: {
          Categories,
          Products,
          Toppings,
          Tables,
          Orders,
          Order_Details,
          Payments,
          Audit_Log,
          Settings
        }
      };
    } catch (err) {
      return {
        ok: false,
        mode: "cloud",
        data: null,
        error: "NETWORK_ERROR",
        message: (err && err.message) || "Không thể tải dữ liệu đồng bộ từ Supabase."
      };
    }
  }

  async function pullLatestMenuAndOrders(options) {
    return pullFullSnapshot(options);
  }

  function subscribeRealtime(onChangeCallback, options) {
    if (!isConfigured() || typeof onChangeCallback !== "function") {
      return function noopUnsubscribe() {};
    }

    stopRealtime();

    const client = getSupabaseClient();
    const tables = ["orders", "cafe_tables", "products", "categories", "toppings"];

    if (client && typeof client.channel === "function") {
      try {
        const channel = client.channel("pos-realtime-sync");
        tables.forEach((tbl) => {
          channel.on(
            "postgres_changes",
            { event: "*", schema: "public", table: tbl },
            (payload) => {
              try {
                onChangeCallback({
                  table: tbl,
                  eventType: (payload && payload.eventType) || "CHANGE",
                  payload,
                  source: "realtime"
                });
              } catch (_) {
                // Prevent callback errors from breaking subscription
              }
            }
          );
        });
        channel.subscribe();

        activeUnsubscribe = function unsubscribeRealtimeChannel() {
          try {
            client.removeChannel(channel);
          } catch (_) {
            // Ignore
          }
          activeUnsubscribe = null;
        };
        return activeUnsubscribe;
      } catch (_) {
        // Fall through only if SDK channel creation fails
      }
    }

    // Fallback to 15s polling ONLY when window.supabase SDK is not available
    if (global.supabase && typeof global.supabase.createClient === "function") {
      return function noopUnsubscribe() {};
    }

    const pollMs = Math.max(5000, Number(options && options.pollIntervalMs) || DEFAULT_POLL_MS);
    let stopped = false;
    const timerId = setInterval(async () => {
      if (stopped || !isConfigured()) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      try {
        onChangeCallback({
          table: "*",
          eventType: "SYNC",
          fetchedAt: new Date().toISOString(),
          source: "poll"
        });
      } catch (_) {
        // Ignore callback errors
      }
    }, pollMs);

    activeUnsubscribe = function unsubscribePolling() {
      stopped = true;
      clearInterval(timerId);
      activeUnsubscribe = null;
    };
    return activeUnsubscribe;
  }

  global.CoffeeCloud = {
    CLOUD_STORAGE_KEY,
    isConfigured,
    getMode,
    getConfig,
    saveConfig,
    clearConfig,
    testConnection,
    isValidUuid,
    isAuthenticated,
    getAuthState,
    signIn,
    signOut,
    getSession,
    onAuthStateChange,
    pushOrder,
    voidOrder,
    updatePrepStatus,
    releaseTable,
    pullFullSnapshot,
    pullLatestMenuAndOrders,
    subscribeRealtime
  };
})(window);
