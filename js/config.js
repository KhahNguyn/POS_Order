/**
 * Gió Cao Nguyên Coffee & Tea POS — Cloud Configuration
 *
 * SECURITY NOTICE:
 * - Leave SUPABASE_URL and SUPABASE_ANON_KEY empty in source control.
 * - NEVER paste a Supabase service_role key into any frontend file.
 * - Only use the public `anon` key (protected by PostgreSQL Row Level Security).
 * - Staff/Admin can also configure URL & Anon Key directly inside Admin -> Cài đặt.
 */
(function (global) {
  const STORAGE_KEY = "gcn_pos_cloud_config_v1";

  // File-level defaults (empty placeholders — never commit real secrets)
  const DEFAULTS = {
    SUPABASE_URL: "",
    SUPABASE_ANON_KEY: ""
  };

  function normalizeUrl(url) {
    return String(url || "").trim().replace(/\/+$/, "");
  }

  function normalizeKey(key) {
    return String(key || "").trim();
  }

  function isValidUrl(url) {
    const clean = normalizeUrl(url);
    if (!clean) return false;
    try {
      const parsed = new URL(clean);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch (_) {
      return false;
    }
  }

  function readStored() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      return {
        SUPABASE_URL: normalizeUrl(parsed.SUPABASE_URL || parsed.url || ""),
        SUPABASE_ANON_KEY: normalizeKey(parsed.SUPABASE_ANON_KEY || parsed.anonKey || "")
      };
    } catch (_) {
      return null;
    }
  }

  function getConfig() {
    const stored = readStored();
    const url = (stored && stored.SUPABASE_URL) || normalizeUrl(config.SUPABASE_URL);
    const anonKey = (stored && stored.SUPABASE_ANON_KEY) || normalizeKey(config.SUPABASE_ANON_KEY);
    return {
      SUPABASE_URL: url,
      SUPABASE_ANON_KEY: anonKey,
      url,
      anonKey,
      source: stored && stored.SUPABASE_URL && stored.SUPABASE_ANON_KEY ? "localStorage" : "config"
    };
  }

  function isConfigured() {
    const current = getConfig();
    return isValidUrl(current.SUPABASE_URL) && current.SUPABASE_ANON_KEY.length > 0;
  }

  function saveConfig(url, anonKey) {
    const cleanUrl = normalizeUrl(url);
    const cleanKey = normalizeKey(anonKey);

    if (!isValidUrl(cleanUrl)) {
      return { ok: false, error: "INVALID_URL", message: "Supabase URL không hợp lệ (cần bắt đầu bằng https://)." };
    }
    if (!cleanKey) {
      return { ok: false, error: "EMPTY_KEY", message: "Vui lòng nhập Supabase Anon Key." };
    }

    try {
      global.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          SUPABASE_URL: cleanUrl,
          SUPABASE_ANON_KEY: cleanKey,
          updatedAt: new Date().toISOString()
        })
      );
      config.SUPABASE_URL = cleanUrl;
      config.SUPABASE_ANON_KEY = cleanKey;
      return { ok: true, SUPABASE_URL: cleanUrl, SUPABASE_ANON_KEY: cleanKey };
    } catch (_) {
      return { ok: false, error: "STORAGE_FAILED", message: "Không thể lưu cấu hình vào trình duyệt." };
    }
  }

  function clearConfig() {
    try {
      if (global.localStorage) {
        global.localStorage.removeItem(STORAGE_KEY);
      }
    } catch (_) {
      // Ignore storage errors
    }
    config.SUPABASE_URL = DEFAULTS.SUPABASE_URL;
    config.SUPABASE_ANON_KEY = DEFAULTS.SUPABASE_ANON_KEY;
    return { ok: true };
  }

  const initial = readStored();
  const config = {
    STORAGE_KEY,
    SUPABASE_URL: (initial && initial.SUPABASE_URL) || DEFAULTS.SUPABASE_URL,
    SUPABASE_ANON_KEY: (initial && initial.SUPABASE_ANON_KEY) || DEFAULTS.SUPABASE_ANON_KEY,
    getConfig,
    saveConfig,
    clearConfig,
    isConfigured,
    isValidUrl
  };

  global.POS_CLOUD_CONFIG = config;
})(typeof window !== "undefined" ? window : globalThis);
