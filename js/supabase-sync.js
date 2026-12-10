/**
 * CoffeeCloud - Optional Supabase Cloud Sync Layer for Gió Cao Nguyên Coffee POS
 * Zero-build browser module (works on file://, GitHub Pages, Vercel).
 * Stays cleanly in 'local' mode with zero errors when not configured.
 */
(function (global) {
  const CLOUD_STORAGE_KEY = "annhien_pos_cloud_config_v1";
  const DEFAULT_TIMEOUT_MS = 10000;
  const DEFAULT_POLL_MS = 15000;

  let cachedClient = null;
  let cachedClientSig = "";
  let activeUnsubscribe = null;

  function normalizeUrl(rawUrl) {
    return String(rawUrl || "").trim().replace(/\/+$/, "");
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

  function resetClient() {
    if (typeof activeUnsubscribe === "function") {
      try {
        activeUnsubscribe();
      } catch (_) {
        // Ignore cleanup errors
      }
      activeUnsubscribe = null;
    }
    cachedClient = null;
    cachedClientSig = "";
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
    try {
      cachedClient = global.supabase.createClient(cfg.url, cfg.anonKey);
      cachedClientSig = sig;
      return cachedClient;
    } catch (_) {
      return null;
    }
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

    const headers = Object.assign(
      {
        apikey: cfg.anonKey,
        Authorization: "Bearer " + cfg.anonKey,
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

  async function pushOrder(orderPayload) {
    if (!isConfigured()) {
      return { ok: false, skipped: true, mode: "local", message: "Đang chạy chế độ cục bộ." };
    }
    if (!orderPayload || typeof orderPayload !== "object") {
      return { ok: false, error: "INVALID_PAYLOAD", message: "Dữ liệu đơn hàng không hợp lệ." };
    }

    const client = getSupabaseClient();
    if (client) {
      try {
        const { data, error } = await client.rpc("create_pos_order", { p_payload: orderPayload });
        if (!error) return { ok: true, mode: "cloud", data };
        return { ok: false, mode: "cloud", error: error.code || "RPC_ERROR", message: error.message };
      } catch (err) {
        return {
          ok: false,
          mode: "cloud",
          error: "CLIENT_ERROR",
          message: (err && err.message) || "Lỗi đẩy đơn lên Supabase."
        };
      }
    }

    const res = await restFetch("/rest/v1/rpc/create_pos_order", {
      method: "POST",
      body: { p_payload: orderPayload }
    });

    if (res.ok) {
      return { ok: true, mode: "cloud", data: res.data };
    }
    return {
      ok: false,
      mode: "cloud",
      status: res.status,
      error: res.error,
      message: res.message || "Không thể đồng bộ đơn lên Supabase."
    };
  }

  async function updatePrepStatus(orderId, prepStatus) {
    if (!isConfigured()) {
      return { ok: false, skipped: true, mode: "local" };
    }
    const res = await restFetch("/rest/v1/rpc/update_prep_status", {
      method: "POST",
      body: { p_order_id: orderId, p_prep_status: prepStatus }
    });
    return res.ok
      ? { ok: true, mode: "cloud", data: res.data }
      : { ok: false, mode: "cloud", status: res.status, error: res.error };
  }

  async function pullLatestMenuAndOrders(options) {
    if (!isConfigured()) {
      return { ok: false, skipped: true, mode: "local", data: null };
    }

    const opts = options || {};
    const orderLimit = Math.max(1, Math.min(500, Number(opts.orderLimit) || 100));

    const [catRes, prodRes, topRes, tblRes, ordRes] = await Promise.all([
      restFetch("/rest/v1/categories?select=*&order=sort_order.asc"),
      restFetch("/rest/v1/products?select=*"),
      restFetch("/rest/v1/toppings?select=*"),
      restFetch("/rest/v1/cafe_tables?select=*&order=id.asc"),
      restFetch(
        `/rest/v1/orders?select=*,order_items(*),payments(*)&order=created_at.desc&limit=${orderLimit}`
      )
    ]);

    const anyOk = catRes.ok || prodRes.ok || topRes.ok || tblRes.ok || ordRes.ok;
    if (!anyOk) {
      return {
        ok: false,
        mode: "cloud",
        error: catRes.error || ordRes.error || "PULL_FAILED",
        message: "Không thể tải dữ liệu từ Supabase.",
        data: null
      };
    }

    return {
      ok: true,
      mode: "cloud",
      fetchedAt: new Date().toISOString(),
      data: {
        categories: catRes.ok && Array.isArray(catRes.data) ? catRes.data : null,
        products: prodRes.ok && Array.isArray(prodRes.data) ? prodRes.data : null,
        toppings: topRes.ok && Array.isArray(topRes.data) ? topRes.data : null,
        tables: tblRes.ok && Array.isArray(tblRes.data) ? tblRes.data : null,
        orders: ordRes.ok && Array.isArray(ordRes.data) ? ordRes.data : null
      }
    };
  }

  function subscribeRealtime(onChangeCallback, options) {
    if (!isConfigured() || typeof onChangeCallback !== "function") {
      return function noopUnsubscribe() {};
    }

    // Tear down any previous subscription owned by CoffeeCloud
    if (typeof activeUnsubscribe === "function") {
      try {
        activeUnsubscribe();
      } catch (_) {
        // Ignore
      }
      activeUnsubscribe = null;
    }

    const client = getSupabaseClient();
    const tables = ["orders", "products", "categories", "toppings", "cafe_tables"];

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
        // Fall through to lightweight polling fallback
      }
    }

    // Zero-build REST fallback: lightweight polling when Supabase JS CDN client is not loaded
    const pollMs = Math.max(5000, Number(options && options.pollIntervalMs) || DEFAULT_POLL_MS);
    let stopped = false;
    const timerId = setInterval(async () => {
      if (stopped || !isConfigured()) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const res = await pullLatestMenuAndOrders();
      if (!stopped && res.ok) {
        try {
          onChangeCallback({
            table: "*",
            eventType: "SYNC",
            data: res.data,
            fetchedAt: res.fetchedAt,
            source: "poll"
          });
        } catch (_) {
          // Ignore callback errors
        }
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
    pushOrder,
    updatePrepStatus,
    pullLatestMenuAndOrders,
    subscribeRealtime
  };
})(window);
