(function () {
  const {
    DB_KEY,
    load,
    save,
    resetAll,
    seedDemoOrders,
    hashPassword,
    getShiftFromDate,
    getSessionName,
    formatVND,
    dateToYMD,
    makeDrinkSvg,
    Orders,
    Tables
  } = window.CoffeeDB;

  const Cloud = window.CoffeeCloud || null;

  const SESSION_KEY = "annhien_pos_session_v1";
  let db = load();

  const state = {
    isLoggedIn: false,
    staffName: "Thu ngân",
    isAdmin: false,
    activeView: "pos",
    mobileTab: "menu",
    pendingProtectedView: null,
    pendingConfirmCallback: null,
    failedAttempts: 0,
    lockoutUntil: 0,
    inactivityTimer: null,
    selectedCategory: "all",
    selectedTemp: "all",
    searchQuery: "",
    cart: [],
    orderType: "dine_in",
    selectedTableId: null,
    promoCode: null,
    paymentMethod: "cash",
    editingFromOrderCode: null,
    // Prep queue state
    prepFilter: "all",
    showServedTickets: false,
    // Cloud realtime & sync state
    cloudUnsubscribe: null,
    cloudAuthUnsubscribe: null,
    cloudSyncDebounceTimer: null,
    isCloudSyncing: false,
    // Receipt modal state
    currentReceiptOrderId: null,
    // Drink modal state
    dmProduct: null,
    dmTemp: "iced",
    dmIce: "Đá chung",
    dmSize: "S",
    dmSizeExtra: 0,
    dmSugar: "100%",
    dmToppings: new Set(),
    dmQty: 1
  };

  const $ = (id) => document.getElementById(id);
  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeImgSrc(src) {
    const s = String(src || "").trim();
    if (
      s.startsWith("data:image/") ||
      s.startsWith("https://") ||
      s.startsWith("http://") ||
      s.startsWith("assets/images/")
    ) {
      return escapeHtml(s);
    }
    return "";
  }

  function showToast(msg) {
    const toast = $("toast");
    toast.textContent = msg;
    toast.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.add("hidden"), 2800);
  }

  function persistDB() {
    const res = save(db);
    if (!res.ok) alert(res.message);
    return res.ok;
  }

  function formatTime(isoStr) {
    return new Date(isoStr).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }

  function formatDateTime(isoStr) {
    const d = new Date(isoStr);
    return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) + " " + d.toLocaleDateString("vi-VN");
  }

  function updateHeaderInfo() {
    const now = new Date();
    const sessionName = getSessionName(getShiftFromDate(now, db.Settings));
    const shopName = db.Settings.shopName || "An Nhiên Coffee";
    const timeStr = now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

    // Login Screen info
    $("login-shop-name").textContent = shopName;
    $("login-shop-subtitle").textContent = db.Settings.shopSubtitle || "Hệ Thống Order & Quản Trị Quán Cà Phê";
    $("login-shop-address").textContent = "📍 " + (db.Settings.shopAddress || "");
    $("login-shift-badge").textContent = sessionName;
    if ($("login-live-clock")) $("login-live-clock").textContent = timeStr;

    // App Shell info
    $("shop-name-display").textContent = shopName;
    $("current-shift-badge").textContent = sessionName;
    $("topbar-shift-pill").textContent = sessionName;
    if ($("topbar-live-clock")) $("topbar-live-clock").textContent = timeStr;

    const ymd = dateToYMD(now);
    const seq = (db.dailySeq[ymd] || 0) + 1;
    $("cart-order-code").textContent = `Đơn mới #${String(seq).padStart(3, "0")}`;
  }

  // ==================== 1. LOGIN GATE & SESSION ====================
  function saveSession() {
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          isLoggedIn: state.isLoggedIn,
          staffName: state.staffName,
          isAdmin: state.isAdmin
        })
      );
    } catch (_) {}
  }

  function restoreSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (s && s.isLoggedIn) {
        state.isLoggedIn = true;
        state.staffName = s.staffName || "Thu ngân";
        state.isAdmin = Boolean(s.isAdmin);
        return true;
      }
    } catch (_) {}
    return false;
  }

  function showLoginScreen() {
    state.isLoggedIn = false;
    state.isAdmin = false;
    sessionStorage.removeItem(SESSION_KEY);
    clearTimeout(state.inactivityTimer);

    $("app-shell").classList.add("hidden");
    $("login-screen").classList.remove("hidden");
    switchLoginTab("staff");
  }

  function enterAppShell() {
    state.isLoggedIn = true;
    saveSession();
    $("login-screen").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    updateAuthUI();
    if (state.isAdmin) resetInactivityTimer();
    switchView("pos");
  }

  function switchLoginTab(role) {
    qsa(".login-tab").forEach((t) => t.classList.toggle("active", t.dataset.role === role));
    $("login-admin-error").classList.add("hidden");
    $("login-setup-error").classList.add("hidden");

    if (role === "staff") {
      $("login-staff-form").classList.remove("hidden");
      $("login-admin-form").classList.add("hidden");
      $("login-setup-form").classList.add("hidden");
    } else {
      $("login-staff-form").classList.add("hidden");
      const adminUser = db.Users.find((u) => u.role === "admin");
      const needsSetup = !adminUser || adminUser.needsPasswordSetup || !adminUser.passwordHash;
      if (needsSetup) {
        $("login-admin-form").classList.add("hidden");
        $("login-setup-form").classList.remove("hidden");
      } else {
        $("login-setup-form").classList.add("hidden");
        $("login-admin-form").classList.remove("hidden");
      }
    }
  }

  // ==================== 2. ADMIN AUTH & SECURITY ====================
  function resetInactivityTimer() {
    clearTimeout(state.inactivityTimer);
    if (state.isAdmin) {
      state.inactivityTimer = setTimeout(() => {
        lockAdmin(true);
      }, 10 * 60 * 1000);
    }
  }

  function lockAdmin(isAuto = false) {
    state.isAdmin = false;
    saveSession();
    clearTimeout(state.inactivityTimer);
    updateAuthUI();
    if (state.activeView === "revenue" || state.activeView === "menu-admin") {
      switchView("pos");
    }
    if (isAuto) showToast("Đã tự động khóa quyền Admin do không thao tác");
  }

  function updateAuthUI() {
    const pill = $("auth-status-pill");
    const label = $("auth-role-label");
    const sub = $("auth-sub-label");
    const avatar = $("user-avatar-char");
    const chip = $("topbar-user-chip");
    const logoutBtn = $("btn-admin-logout");
    const lock1 = $("lock-badge-revenue");
    const lock2 = $("lock-badge-admin");

    if (state.isAdmin) {
      pill.classList.add("is-admin");
      label.textContent = "Quản Trị Viên";
      sub.textContent = "Toàn quyền hệ thống";
      avatar.textContent = "A";
      chip.textContent = "🔓 Quản Trị Viên";
      logoutBtn.classList.remove("hidden");
      lock1.textContent = "🔓";
      lock2.textContent = "🔓";
    } else {
      pill.classList.remove("is-admin");
      label.textContent = state.staffName || "Thu ngân";
      sub.textContent = "Thu ngân trực ca";
      avatar.textContent = (state.staffName || "T").charAt(0).toUpperCase();
      chip.textContent = "🧑‍💼 Thu ngân: " + (state.staffName || "Thu ngân");
      logoutBtn.classList.add("hidden");
      lock1.textContent = "🔒";
      lock2.textContent = "🔒";
    }
  }

  function switchView(viewName, mobileTab = "menu") {
    if ((viewName === "revenue" || viewName === "menu-admin") && !state.isAdmin) {
      state.pendingProtectedView = viewName;
      state.pendingConfirmCallback = null;
      openAuthModal();
      return;
    }

    state.activeView = viewName;
    state.mobileTab = mobileTab;
    qsa(".view").forEach((v) => v.classList.remove("active"));
    $("view-" + viewName).classList.add("active");

    const titleMap = {
      pos: "Order Món & Lập Bill",
      "prep-queue": "Quầy Pha Chế (Barista)",
      revenue: "Thống Kê Doanh Thu",
      "menu-admin": "Quản Lý Thực Đơn & Cài Đặt"
    };
    $("topbar-page-title").textContent = titleMap[viewName] || "POS";

    qsa(".nav-btn[data-view]").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === viewName);
    });

    qsa(".mobile-nav-btn").forEach((b) => {
      if (viewName === "pos") {
        b.classList.toggle("active", b.dataset.view === "pos" && b.dataset.mobileTab === mobileTab);
      } else {
        b.classList.toggle("active", b.dataset.view === viewName);
      }
    });

    const posLayout = qs(".pos-layout");
    if (viewName === "pos") {
      posLayout.classList.toggle("mobile-show-cart", mobileTab === "cart");
    }
    updateFloatingBillBar();

    if (viewName === "prep-queue") {
      renderPrepQueue();
    } else if (viewName === "revenue") {
      renderRevenueDashboard();
    } else if (viewName === "menu-admin") {
      renderAdminProducts();
      renderAdminToppings();
      renderAdminCategories();
      renderAdminPricingAndPromos();
      loadShopSettingsForm();
    }
  }

  function openAuthModal(confirmCallback = null) {
    state.pendingConfirmCallback = confirmCallback;
    const adminUser = db.Users.find((u) => u.role === "admin");
    const needsSetup = !adminUser || adminUser.needsPasswordSetup || !adminUser.passwordHash;

    $("auth-error-msg").classList.add("hidden");
    $("setup-error-msg").classList.add("hidden");

    if (needsSetup) {
      $("auth-modal-title").textContent = "Thiết lập mật khẩu Admin lần đầu";
      $("auth-modal-desc").textContent = "Tạo mật khẩu riêng để bảo vệ doanh thu và cấu hình quán.";
      $("auth-form").classList.add("hidden");
      $("auth-setup-form").classList.remove("hidden");
      $("setup-pwd-1").value = "";
      $("setup-pwd-2").value = "";
      $("auth-modal").classList.remove("hidden");
      setTimeout(() => $("setup-pwd-1").focus(), 50);
    } else {
      $("auth-modal-title").textContent = confirmCallback ? "Xác nhận lại mật khẩu Admin" : "Xác thực Quản Trị Viên";
      $("auth-modal-desc").textContent = "Nhập mật khẩu Quản trị viên để tiếp tục.";
      $("auth-setup-form").classList.add("hidden");
      $("auth-form").classList.remove("hidden");
      $("admin-password-input").value = "";
      $("auth-modal").classList.remove("hidden");
      setTimeout(() => $("admin-password-input").focus(), 50);
    }
  }

  function closeAuthModal() {
    $("auth-modal").classList.add("hidden");
    state.pendingProtectedView = null;
    state.pendingConfirmCallback = null;
  }

  async function verifyAdminPassword(pwd) {
    const now = Date.now();
    if (now < state.lockoutUntil) {
      const secs = Math.ceil((state.lockoutUntil - now) / 1000);
      return { ok: false, msg: `Nhập sai nhiều lần. Vui lòng thử lại sau ${secs} giây.` };
    }
    const adminUser = db.Users.find((u) => u.role === "admin");
    const inputHash = await hashPassword(pwd);
    if (adminUser && inputHash === adminUser.passwordHash) {
      state.failedAttempts = 0;
      return { ok: true };
    }
    state.failedAttempts += 1;
    if (state.failedAttempts >= 5) {
      state.lockoutUntil = Date.now() + 30 * 1000;
      state.failedAttempts = 0;
      return { ok: false, msg: "Nhập sai 5 lần. Tài khoản tạm khóa 30 giây!" };
    }
    return { ok: false, msg: `Mật khẩu không chính xác! (Còn ${5 - state.failedAttempts} lần thử)` };
  }

  async function handleAuthSetupSubmit(e) {
    e.preventDefault();
    const p1 = $("setup-pwd-1").value;
    const p2 = $("setup-pwd-2").value;
    const errEl = $("setup-error-msg");

    if (p1.length < 6) {
      errEl.textContent = "Mật khẩu phải có ít nhất 6 ký tự.";
      errEl.classList.remove("hidden");
      return;
    }
    if (p1 !== p2) {
      errEl.textContent = "Hai mật khẩu không khớp!";
      errEl.classList.remove("hidden");
      return;
    }

    const adminUser = db.Users.find((u) => u.role === "admin");
    adminUser.passwordHash = await hashPassword(p1);
    adminUser.needsPasswordSetup = false;
    persistDB();

    state.isAdmin = true;
    saveSession();
    updateAuthUI();
    resetInactivityTimer();
    const target = state.pendingProtectedView || "revenue";
    closeAuthModal();
    switchView(target);
    showToast("Đã thiết lập mật khẩu Admin thành công!");
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errEl = $("auth-error-msg");
    const res = await verifyAdminPassword($("admin-password-input").value);

    if (res.ok) {
      state.isAdmin = true;
      saveSession();
      updateAuthUI();
      resetInactivityTimer();

      const cb = state.pendingConfirmCallback;
      const target = state.pendingProtectedView || "revenue";
      closeAuthModal();
      if (cb) cb();
      else {
        switchView(target);
        showToast("Đã mở khóa quyền Quản Trị Viên");
      }
    } else {
      errEl.textContent = res.msg;
      errEl.classList.remove("hidden");
    }
  }

  // ==================== 3. POS MENU ====================
  function renderCategories() {
    const strip = $("category-strip");
    const cats = [...db.Categories].sort((a, b) => a.sortOrder - b.sortOrder);
    let html = `
      <button class="cat-card ${state.selectedCategory === "all" ? "active" : ""}" data-cat="all">
        <div class="cat-icon">✨</div>
        <span>Tất cả</span>
      </button>
    `;
    cats.forEach((c) => {
      html += `
        <button class="cat-card ${state.selectedCategory === c.id ? "active" : ""}" data-cat="${escapeHtml(c.id)}">
          <div class="cat-icon">${escapeHtml(c.icon || "☕")}</div>
          <span>${escapeHtml(c.name)}</span>
        </button>
      `;
    });
    strip.innerHTML = html;

    qsa(".cat-card", strip).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedCategory = btn.dataset.cat;
        renderCategories();
        renderProducts();
      });
    });
  }

  function renderProducts() {
    const grid = $("product-grid");
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = db.Products.filter((p) => {
      if (state.selectedCategory !== "all" && p.categoryId !== state.selectedCategory) return false;
      if (state.selectedTemp !== "all" && !p.tempOptions.includes(state.selectedTemp)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.description || "").toLowerCase().includes(q)) return false;
      return true;
    });

    $("product-count-badge").textContent = `${filtered.length} món`;

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="cart-empty" style="grid-column:1/-1">
        <div class="empty-icon">☕</div>
        <p>Không tìm thấy món nước phù hợp.</p>
      </div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((p, idx) => {
        const tempBadges = p.tempOptions
          .map((t) => (t === "iced" ? `<span class="pc-badge">❄️ Lạnh</span>` : `<span class="pc-badge">🔥 Nóng</span>`))
          .join("");
        return `
          <article class="product-card ${p.isAvailable ? "" : "sold-out"}" data-id="${escapeHtml(p.id)}" style="animation-delay:${Math.min(idx * 35, 320)}ms">
            <div class="pc-img-wrap">
              <img src="${sanitizeImgSrc(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy">
              <div class="pc-temp-badges">${tempBadges}</div>
            </div>
            <h3 class="pc-name">${escapeHtml(p.name)}</h3>
            <p class="pc-desc">${escapeHtml(p.description || "")}</p>
            <div class="pc-bottom">
              <span class="pc-price">${formatVND(p.basePrice)}</span>
              <button class="pc-add-btn" type="button" aria-label="Chọn ${escapeHtml(p.name)}">${p.isAvailable ? "+" : "✕"}</button>
            </div>
          </article>
        `;
      })
      .join("");

    qsa(".product-card", grid).forEach((card) => {
      card.addEventListener("click", () => {
        const prod = db.Products.find((x) => x.id === card.dataset.id);
        if (!prod) return;
        if (!prod.isAvailable) {
          showToast("Món này hiện đang tạm hết!");
          return;
        }
        openDrinkModal(prod);
      });
    });
  }

  // ==================== 4. DRINK MODAL ====================
  function openDrinkModal(prod) {
    const isSnack = Boolean(prod.isSnack) || !prod.tempOptions || prod.tempOptions.length === 0;
    const sizePrices = db.Settings.sizePrices || { S: 0, M: 5000, L: 10000 };
    state.dmProduct = prod;
    state.dmTemp = isSnack
      ? "none"
      : prod.tempOptions.includes(prod.defaultTemp)
      ? prod.defaultTemp
      : prod.tempOptions[0] || "iced";
    state.dmIce = isSnack ? "" : state.dmTemp === "iced" ? "Đá chung" : "Nóng";
    state.dmSize = isSnack ? "" : "S";
    state.dmSizeExtra = isSnack ? 0 : Number(sizePrices.S) || 0;
    state.dmSugar = isSnack ? "" : "100%";
    state.dmToppings = new Set();
    state.dmQty = 1;

    $("dm-image").src = sanitizeImgSrc(prod.image);
    $("dm-title").textContent = prod.name;
    const cat = db.Categories.find((c) => c.id === prod.categoryId);
    $("dm-category-label").textContent = cat ? cat.name : "Đồ uống";
    $("dm-desc").textContent = prod.description || "";
    $("dm-note").value = "";
    $("dm-qty-val").textContent = "1";

    // Hide drink-only customization blocks for snacks (Nhóp Nhép)
    $("dm-temp-block").classList.toggle("hidden", isSnack);
    $("dm-size-block").classList.toggle("hidden", isSnack);
    $("dm-sugar-block").classList.toggle("hidden", isSnack);
    $("dm-topping-block").classList.toggle("hidden", isSnack);

    const tempWrap = $("dm-temp-options");
    if (isSnack) {
      tempWrap.innerHTML = "";
      $("dm-ice-block").classList.add("hidden");
    } else {
      tempWrap.innerHTML = prod.tempOptions
        .map(
          (t) =>
            `<button type="button" class="opt-pill ${state.dmTemp === t ? "active" : ""}" data-temp="${t}">
              ${t === "iced" ? "❄️ Lạnh" : "🔥 Nóng"}
            </button>`
        )
        .join("");
      qsa(".opt-pill", tempWrap).forEach((btn) => {
        btn.addEventListener("click", () => {
          state.dmTemp = btn.dataset.temp;
          qsa(".opt-pill", tempWrap).forEach((b) => b.classList.toggle("active", b === btn));
          syncIceBlockVisibility();
        });
      });
      syncIceBlockVisibility();
    }

    qsa("#dm-ice-options .opt-pill").forEach((b) => b.classList.toggle("active", b.dataset.ice === "Đá chung"));

    const sizeWrap = $("dm-size-options");
    const sizeMeta = [
      { key: "S", label: "Nhỏ (S)", cls: "cup-s", extra: Number(sizePrices.S) || 0 },
      { key: "M", label: "Vừa (M)", cls: "cup-m", extra: Number(sizePrices.M) || 0 },
      { key: "L", label: "Lớn (L)", cls: "cup-l", extra: Number(sizePrices.L) || 0 }
    ];
    sizeWrap.innerHTML = sizeMeta
      .map(
        (s, i) => `
      <button type="button" class="size-card ${i === 0 ? "active" : ""}" data-size="${s.key}" data-extra="${s.extra}">
        <span class="cup-icon ${s.cls}">🥤</span>
        <strong>${s.label}</strong>
        <small>+${formatVND(s.extra)}</small>
      </button>`
      )
      .join("");
    qsa(".size-card", sizeWrap).forEach((btn) => {
      btn.addEventListener("click", () => {
        state.dmSize = btn.dataset.size;
        state.dmSizeExtra = Number(btn.dataset.extra) || 0;
        qsa(".size-card", sizeWrap).forEach((b) => b.classList.toggle("active", b === btn));
        updateDrinkModalPrice();
      });
    });

    qsa("#dm-sugar-options .opt-pill").forEach((b) => b.classList.toggle("active", b.dataset.sugar === "100%"));

    const topWrap = $("dm-topping-list");
    const activeToppings = db.Toppings.filter((t) => t.isAvailable);
    if (activeToppings.length === 0) {
      topWrap.innerHTML = `<p class="muted">Không có topping khả dụng.</p>`;
    } else {
      topWrap.innerHTML = activeToppings
        .map(
          (t) => `
          <label class="topping-item">
            <span><input type="checkbox" value="${escapeHtml(t.id)}"> ${escapeHtml(t.name)}</span>
            <strong>+${formatVND(t.price)}</strong>
          </label>`
        )
        .join("");

      qsa(".topping-item input", topWrap).forEach((chk) => {
        chk.addEventListener("change", () => {
          if (chk.checked) state.dmToppings.add(chk.value);
          else state.dmToppings.delete(chk.value);
          chk.closest(".topping-item").classList.toggle("checked", chk.checked);
          updateDrinkModalPrice();
        });
      });
    }

    updateDrinkModalPrice();
    $("drink-modal").classList.remove("hidden");
  }

  function syncIceBlockVisibility() {
    const iceBlock = $("dm-ice-block");
    if (state.dmTemp === "hot") {
      iceBlock.classList.add("hidden");
      state.dmIce = "Nóng";
    } else {
      iceBlock.classList.remove("hidden");
      const activeIceBtn = qs("#dm-ice-options .opt-pill.active");
      state.dmIce = activeIceBtn ? activeIceBtn.dataset.ice : "Đá chung";
    }
  }

  function calculateDrinkModalUnitPrice() {
    if (!state.dmProduct) return 0;
    let toppingSum = 0;
    state.dmToppings.forEach((tid) => {
      const top = db.Toppings.find((t) => t.id === tid);
      if (top) toppingSum += top.price;
    });
    return state.dmProduct.basePrice + state.dmSizeExtra + toppingSum;
  }

  function updateDrinkModalPrice() {
    const unit = calculateDrinkModalUnitPrice();
    $("dm-live-price").textContent = formatVND(unit);
    $("dm-btn-total").textContent = formatVND(unit * state.dmQty);
  }

  function addDrinkModalToCart() {
    const prod = state.dmProduct;
    if (!prod) return;
    const selectedToppings = [];
    let toppingsPrice = 0;
    state.dmToppings.forEach((tid) => {
      const top = db.Toppings.find((t) => t.id === tid);
      if (top) {
        selectedToppings.push({ id: top.id, name: top.name, price: top.price });
        toppingsPrice += top.price;
      }
    });
    selectedToppings.sort((a, b) => a.id.localeCompare(b.id));

    const unitPrice = prod.basePrice + state.dmSizeExtra + toppingsPrice;
    const note = $("dm-note").value.trim();
    const key = JSON.stringify({
      id: prod.id,
      temp: state.dmTemp,
      size: state.dmSize,
      ice: state.dmIce,
      sugar: state.dmSugar,
      tops: selectedToppings.map((t) => t.id),
      note
    });

    const existing = state.cart.find((item) => item.key === key);
    if (existing) {
      existing.quantity += state.dmQty;
      existing.lineTotal = existing.unitPrice * existing.quantity;
    } else {
      state.cart.push({
        key,
        productId: prod.id,
        productName: prod.name,
        image: prod.image,
        temp: state.dmTemp,
        size: state.dmSize,
        iceOption: state.dmIce,
        sugarOption: state.dmSugar,
        toppings: selectedToppings,
        toppingsPrice,
        note,
        unitPrice,
        quantity: state.dmQty,
        lineTotal: unitPrice * state.dmQty
      });
    }

    $("drink-modal").classList.add("hidden");
    renderCart();
    // Subtle pop animation on checkout button & mobile cart badge
    [$("btn-preview-checkout"), $("mobile-cart-badge")].forEach((el) => {
      if (!el) return;
      el.classList.remove("pop-anim");
      void el.offsetWidth;
      el.classList.add("pop-anim");
    });
    showToast(`Đã thêm ${state.dmQty}x ${prod.name} vào Bill`);
  }

  // ==================== 5. CART, 2-STEP PREVIEW & REOPEN EDIT ====================
  function computeBillTotals() {
    const subtotal = state.cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    let discount = 0;
    const promo = state.promoCode && db.Settings.promoCodes[state.promoCode];
    if (promo && promo.active !== false) {
      if (promo.type === "percent") discount = Math.round((subtotal * promo.value) / 100);
      else if (promo.type === "fixed") discount = Math.min(subtotal, promo.value);
    }
    const total = Math.max(0, subtotal - discount);
    return { subtotal, discount, total };
  }

  function updateCashChangeDisplay() {
    const { total } = computeBillTotals();
    const cashIn = Math.max(0, Math.round(Number($("cash-received-input").value) || 0));
    const change = cashIn > 0 ? Math.max(0, cashIn - total) : 0;
    $("cash-change-display").textContent = formatVND(change);
    $("cash-change-display").style.color = cashIn > 0 && cashIn < total ? "var(--danger)" : "var(--success)";
  }

  function updateFloatingBillBar() {
    const bar = $("mobile-float-bill");
    const totalQty = state.cart.reduce((s, i) => s + i.quantity, 0);
    const { total } = computeBillTotals();
    $("float-bill-count").textContent = totalQty;
    $("float-bill-total").textContent = formatVND(total);
    const shouldShow = state.activeView === "pos" && state.mobileTab === "menu" && totalQty > 0;
    bar.classList.toggle("hidden", !shouldShow);
  }

  function renderCart() {
    const container = $("cart-items");
    const totalQty = state.cart.reduce((s, i) => s + i.quantity, 0);

    const mobileBadge = $("mobile-cart-badge");
    mobileBadge.textContent = totalQty;
    mobileBadge.classList.toggle("hidden", totalQty === 0);

    const editBanner = $("editing-order-banner");
    if (state.editingFromOrderCode) {
      $("editing-order-code").textContent = state.editingFromOrderCode;
      editBanner.classList.remove("hidden");
    } else {
      editBanner.classList.add("hidden");
    }

    if (state.cart.length === 0) {
      container.innerHTML = `
        <div class="cart-empty">
          <div class="empty-icon">🧾</div>
          <p>Chưa có món nào trong Bill.<br>Chọn món bên trái để bắt đầu order.</p>
        </div>
      `;
      $("btn-preview-checkout").disabled = true;
    } else {
      $("btn-preview-checkout").disabled = false;
      container.innerHTML = state.cart
        .map((item, idx) => {
          const topStr = item.toppings.length ? " + " + item.toppings.map((t) => t.name).join(", ") : "";
          const metaParts = [];
          if (item.size) metaParts.push(`Size ${item.size}`);
          if (item.temp === "hot") metaParts.push("Nóng");
          else if (item.iceOption) metaParts.push(item.iceOption);
          if (item.sugarOption) metaParts.push(`Đường ${item.sugarOption}`);
          if (item.note) metaParts.push(`Ghi chú: "${item.note}"`);
          const metaLine = metaParts.length || topStr ? metaParts.join(" • ") + topStr : "Món ăn vặt";

          return `
            <div class="cart-item">
              <img class="ci-img" src="${sanitizeImgSrc(item.image)}" alt="${escapeHtml(item.productName)}">
              <div class="ci-info">
                <div class="ci-name">${escapeHtml(item.productName)}</div>
                <div class="ci-meta">${escapeHtml(metaLine)}</div>
                <div class="ci-price">${formatVND(item.unitPrice * item.quantity)}</div>
              </div>
              <div class="ci-actions">
                <button class="ci-remove" data-idx="${idx}" title="Xóa món">🗑️</button>
                <div class="ci-qty">
                  <button type="button" class="ci-minus" data-idx="${idx}">−</button>
                  <span>${item.quantity}</span>
                  <button type="button" class="ci-plus" data-idx="${idx}">+</button>
                </div>
              </div>
            </div>
          `;
        })
        .join("");

      qsa(".ci-minus", container).forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.idx);
          if (state.cart[i].quantity > 1) state.cart[i].quantity--;
          else state.cart.splice(i, 1);
          renderCart();
        });
      });

      qsa(".ci-plus", container).forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.idx);
          state.cart[i].quantity++;
          renderCart();
        });
      });

      qsa(".ci-remove", container).forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.idx);
          state.cart.splice(i, 1);
          renderCart();
        });
      });
    }

    const { subtotal, discount, total } = computeBillTotals();
    $("bill-subtotal").textContent = formatVND(subtotal);
    $("bill-discount").textContent = "-" + formatVND(discount);
    $("bill-discount-row").classList.toggle("hidden", discount === 0);
    $("bill-total").textContent = formatVND(total);
    updateCashChangeDisplay();
    updateFloatingBillBar();
  }

  function paymentMethodLabel(method) {
    const map = { cash: "Tiền mặt", transfer: "Chuyển khoản", card: "Thẻ" };
    return map[method] || "Tiền mặt";
  }

  // Step 1 of Checkout: Preview Bill BEFORE saving or printing (saves paper!)
  function openPreviewBeforeCheckout() {
    if (state.cart.length === 0) return;
    const { subtotal, discount, total } = computeBillTotals();
    const cashReceived =
      state.paymentMethod === "cash"
        ? Math.max(0, Math.round(Number($("cash-received-input").value) || 0))
        : total;

    if (state.paymentMethod === "cash" && cashReceived > 0 && cashReceived < total) {
      alert("Số tiền khách đưa đang nhỏ hơn tổng hóa đơn!");
      return;
    }

    const changeAmount = state.paymentMethod === "cash" && cashReceived >= total ? cashReceived - total : 0;
    const now = new Date();
    const draftOrder = {
      id: null,
      orderCode: "BẢN XEM TRƯỚC",
      createdAt: now.toISOString(),
      orderType: state.orderType,
      tableNumber: $("table-number-input").value.trim(),
      subtotal,
      discount,
      total
    };
    const draftPayment = {
      method: state.paymentMethod,
      amountPaid: cashReceived,
      changeAmount
    };

    renderReceiptModalContent(draftOrder, state.cart, draftPayment, true);
  }

  // Step 2: Confirm Save (with or without printing)
  function confirmSaveOrder(shouldPrint) {
    if (state.cart.length === 0) return;
    const { subtotal, discount, total } = computeBillTotals();
    const cashReceived =
      state.paymentMethod === "cash"
        ? Math.max(0, Math.round(Number($("cash-received-input").value) || 0))
        : total;
    const changeAmount = state.paymentMethod === "cash" && cashReceived >= total ? cashReceived - total : 0;
    const tableNumber = $("table-number-input").value.trim();

    const { res, order, details, payment } = Orders.create(db, {
      userId: state.isAdmin ? "user_admin" : "user_staff",
      staffName: state.isAdmin ? "Quản Trị Viên" : state.staffName,
      orderType: state.orderType,
      tableId: state.orderType === "dine_in" ? state.selectedTableId : null,
      tableNumber,
      subtotal,
      discount,
      total,
      items: state.cart,
      paymentMethod: state.paymentMethod,
      cashReceived,
      changeAmount
    });

    if (!res.ok) {
      alert(res.message);
      return;
    }

    const promoCode = state.promoCode || "";
    const paymentMethod = state.paymentMethod;

    // Sync to Supabase Cloud when configured & authenticated (2-way RPC)
    if (isCloudReady()) {
      const rpcPayload = {
        order_type: order.orderType,
        table_id: order.orderType === "dine_in" ? order.tableId || null : null,
        table_number: order.tableNumber || "",
        staff_name: order.staffName,
        promo_code: promoCode,
        discount: order.discount,
        payment_method: paymentMethod,
        amount_paid: cashReceived,
        items: details.map((d) => ({
          product_id: d.productId,
          quantity: d.quantity,
          size: d.size || "none",
          temp: d.temp || "iced",
          ice_option: d.iceOption || "",
          sugar_option: d.sugarOption || "",
          note: d.note || "",
          toppings: (d.toppings || []).map((t) => ({ id: t.id }))
        }))
      };
      Cloud.pushOrder(rpcPayload)
        .then((pushRes) => {
          if (pushRes && pushRes.ok) {
            return syncFromCloud(true);
          }
          if (pushRes && !pushRes.skipped) {
            showToast(`⚠️ Đã lưu cục bộ (lỗi đồng bộ Cloud: ${pushRes.message || "không xác định"})`);
          }
        })
        .catch(() => {});
    }

    state.cart = [];
    state.promoCode = null;
    state.editingFromOrderCode = null;
    state.selectedTableId = null;
    $("promo-input").value = "";
    $("cash-received-input").value = "";
    $("table-number-input").value = "";
    renderCart();
    renderCartTableSelector();
    updateTableCountBadge();
    updatePrepBadges();
    if (state.activeView === "prep-queue") renderPrepQueue();
    updateHeaderInfo();

    if (shouldPrint) {
      renderReceiptModalContent(order, details, payment, false);
      window.print();
    } else {
      $("receipt-modal").classList.add("hidden");
      showToast(`✓ Đã xác nhận đơn ${order.orderCode} (Không in bill)`);
    }
  }

  function renderReceiptModalContent(order, details, payment, isPreview) {
    state.currentReceiptOrderId = order.id;
    const orderDate = new Date(order.createdAt);
    const sessionLabel = getSessionName(getShiftFromDate(orderDate, db.Settings));

    const badge = $("rc-status-badge");
    if (isPreview) {
      badge.textContent = "🔍 Kiểm tra kỹ món trước khi in để tránh tốn giấy";
      badge.classList.remove("saved");
      $("rc-preview-actions").classList.remove("hidden");
      $("rc-saved-actions").classList.add("hidden");
    } else {
      badge.textContent = "✓ Đã lưu hóa đơn thành công";
      badge.classList.add("saved");
      $("rc-preview-actions").classList.add("hidden");
      $("rc-saved-actions").classList.remove("hidden");
      $("rc-reopen-edit-btn").classList.toggle("hidden", order.status === "voided");
    }

    $("rc-shop-name").textContent = db.Settings.shopName;
    $("rc-shop-address").textContent = db.Settings.shopAddress;
    $("rc-shop-phone").textContent = "ĐT: " + db.Settings.shopPhone;
    $("rc-code").textContent = order.orderCode;
    $("rc-time").textContent = formatDateTime(order.createdAt);

    const typeStr = order.orderType === "takeaway" ? "Mang về" : "Tại quán";
    $("rc-order-type").textContent = order.tableNumber ? `${typeStr} (${order.tableNumber})` : typeStr;
    $("rc-pay-method").textContent = paymentMethodLabel(payment ? payment.method : "cash");

    $("rc-items").innerHTML = details
      .map((d) => {
        const tops = d.toppings && d.toppings.length ? " + " + d.toppings.map((t) => t.name).join(", ") : "";
        const subParts = [];
        if (d.size) subParts.push(d.size);
        if (d.temp === "hot") subParts.push("Nóng");
        else if (d.iceOption) subParts.push(d.iceOption);
        if (d.sugarOption) subParts.push(`Đường ${d.sugarOption}`);
        const sub = subParts.join(", ") + tops;
        const noteLine = d.note ? `<div class="rc-item-sub">Ghi chú: ${escapeHtml(d.note)}</div>` : "";
        return `
          <tr>
            <td>
              <strong>${escapeHtml(d.productName)}</strong>
              ${sub ? `<div class="rc-item-sub">${escapeHtml(sub)}</div>` : ""}
              ${noteLine}
            </td>
            <td class="num"><strong>${Number(d.quantity)}</strong></td>
            <td class="num">${formatVND(d.lineTotal)}</td>
          </tr>
        `;
      })
      .join("");

    $("rc-subtotal").textContent = formatVND(order.subtotal);
    $("rc-discount").textContent = "-" + formatVND(order.discount);
    $("rc-discount-line").classList.toggle("hidden", order.discount === 0);
    $("rc-total").textContent = formatVND(order.total);

    const showCash = payment && payment.method === "cash" && payment.amountPaid > order.total;
    $("rc-cash-line").classList.toggle("hidden", !showCash);
    $("rc-change-line").classList.toggle("hidden", !showCash);
    if (showCash) {
      $("rc-cash-in").textContent = formatVND(payment.amountPaid);
      $("rc-cash-out").textContent = formatVND(payment.changeAmount);
    }

    $("rc-footer").textContent = db.Settings.shopFooter;
    $("receipt-modal").classList.remove("hidden");
  }

  // Reopen an already-saved order back into cart (voids old order so revenue is never doubled!)
  function reopenOrderForEdit(orderId) {
    const order = db.Orders.find((o) => o.id === orderId);
    if (!order || order.status === "voided") return;

    if (state.cart.length > 0) {
      if (!confirm("Giỏ hàng hiện tại đang có món. Bạn có muốn thay thế bằng các món từ đơn " + order.orderCode + " để sửa không?")) {
        return;
      }
    }

    const details = db.Order_Details.filter((d) => d.orderId === order.id);
    const payment = db.Payments.find((p) => p.orderId === order.id);
    const actor = state.isAdmin ? "Quản Trị Viên" : `Thu ngân (${state.staffName})`;

    const voidReason = `Sửa lại đơn ${order.orderCode}`;
    // Void old order cleanly with Audit Log
    Orders.voidOrder(db, order.id, voidReason, actor);

    if (isCloudReady() && isValidUuid(order.id)) {
      Cloud.voidOrder(order.id, voidReason)
        .then((vRes) => {
          if (vRes && vRes.ok) return syncFromCloud(true);
        })
        .catch(() => {});
    }

    // Load items back to cart
    state.cart = details.map((d) => {
      const prod = db.Products.find((p) => p.id === d.productId);
      const tops = d.toppings || [];
      return {
        key: JSON.stringify({
          id: d.productId,
          temp: d.temp,
          size: d.size,
          ice: d.iceOption,
          sugar: d.sugarOption,
          tops: tops.map((t) => t.id),
          note: d.note || ""
        }),
        productId: d.productId,
        productName: d.productName,
        image: prod ? prod.image : makeDrinkSvg("#8d6e63", "#542929", "#fff", "#a1887f", "#fff", "DRINK", true),
        temp: d.temp,
        size: d.size,
        iceOption: d.iceOption,
        sugarOption: d.sugarOption,
        toppings: tops,
        toppingsPrice: d.toppingsPrice || 0,
        note: d.note || "",
        unitPrice: d.unitPrice,
        quantity: d.quantity,
        lineTotal: d.lineTotal
      };
    });

    state.orderType = order.orderType || "dine_in";
    state.selectedTableId = state.orderType === "dine_in" ? order.tableId || null : null;
    qsa(".ot-pill").forEach((b) => b.classList.toggle("active", b.dataset.type === state.orderType));
    $("table-number-input").value = order.tableNumber || "";

    state.paymentMethod = payment ? payment.method : "cash";
    qsa(".pay-pill").forEach((b) => b.classList.toggle("active", b.dataset.method === state.paymentMethod));
    $("cash-calc-box").classList.toggle("hidden", state.paymentMethod !== "cash");

    state.editingFromOrderCode = order.orderCode;
    $("receipt-modal").classList.add("hidden");
    $("recent-bills-modal").classList.add("hidden");
    switchView("pos", "cart");
    renderCart();
    renderCartTableSelector();
    updateTableCountBadge();
    updatePrepBadges();
    showToast(`Đã đưa đơn ${order.orderCode} vào giỏ để sửa lại`);
  }

  // ==================== 6. RECENT BILLS ====================
  function openRecentBillsModal() {
    const today = dateToYMD(new Date());
    const todayOrders = db.Orders.filter((o) => dateToYMD(o.createdAt) === today)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20);

    const tbody = $("recent-bills-tbody");
    if (todayOrders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#71717a;padding:20px;">Hôm nay chưa có hóa đơn nào.</td></tr>`;
    } else {
      tbody.innerHTML = todayOrders
        .map((o) => {
          const typeStr = o.orderType === "takeaway" ? "Mang về" : "Tại quán";
          const tbl = o.tableNumber ? `${typeStr} (${o.tableNumber})` : typeStr;
          const isVoid = o.status === "voided";
          return `
            <tr>
              <td><strong>${escapeHtml(o.orderCode)}</strong> ${isVoid ? `<span class="status-pill off">Đã hủy</span>` : ""}</td>
              <td>${formatTime(o.createdAt)}</td>
              <td>${escapeHtml(tbl)}</td>
              <td><strong>${formatVND(o.total)}</strong></td>
              <td>
                <button class="btn btn-outline btn-sm btn-rb-print" data-id="${escapeHtml(o.id)}">🖨️ In lại</button>
                ${isVoid ? "" : `<button class="btn btn-secondary btn-sm btn-rb-edit" data-id="${escapeHtml(o.id)}">✏️ Sửa đơn</button>`}
              </td>
            </tr>
          `;
        })
        .join("");

      qsa(".btn-rb-print", tbody).forEach((btn) => {
        btn.addEventListener("click", () => {
          const order = db.Orders.find((o) => o.id === btn.dataset.id);
          const details = db.Order_Details.filter((d) => d.orderId === order.id);
          const payment = db.Payments.find((p) => p.orderId === order.id);
          $("recent-bills-modal").classList.add("hidden");
          renderReceiptModalContent(order, details, payment, false);
        });
      });

      qsa(".btn-rb-edit", tbody).forEach((btn) => {
        btn.addEventListener("click", () => reopenOrderForEdit(btn.dataset.id));
      });
    }
    $("recent-bills-modal").classList.remove("hidden");
  }

  // ==================== 6B. VISUAL TABLE MANAGEMENT ====================
  function getTablesList() {
    if (Tables && typeof Tables.getAll === "function") return Tables.getAll(db) || [];
    return db.Tables || [];
  }

  function updateTableCountBadge() {
    const tables = getTablesList();
    const occupied = tables.filter((t) => t.status === "occupied").length;
    const el = $("topbar-table-count");
    if (el) el.textContent = `${occupied}/${tables.length}`;
  }

  function renderCartTableSelector() {
    const wrap = $("cart-table-selector-wrap");
    const strip = $("cart-table-strip");
    if (!wrap || !strip) return;

    const isDineIn = state.orderType === "dine_in";
    wrap.classList.toggle("hidden", !isDineIn);
    if (!isDineIn) return;

    const tables = getTablesList();
    strip.innerHTML = tables
      .map((t) => {
        const isSelected = state.selectedTableId === t.id;
        const statusCls = t.status === "occupied" ? "occupied" : "empty";
        return `
          <button type="button" class="table-chip ${statusCls} ${isSelected ? "selected" : ""}" data-table-id="${escapeHtml(t.id)}" title="${t.status === "occupied" ? "Đang có khách" : "Bàn trống"}">
            <span class="tc-dot"></span>
            <span>${escapeHtml(t.name)}</span>
          </button>`;
      })
      .join("");

    qsa(".table-chip", strip).forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.tableId;
        const tbl = tables.find((x) => x.id === tid);
        if (!tbl) return;
        if (state.selectedTableId === tid) {
          state.selectedTableId = null;
          $("table-number-input").value = "";
        } else {
          state.selectedTableId = tid;
          $("table-number-input").value = tbl.name;
        }
        renderCartTableSelector();
      });
    });
  }

  function renderTableMapModal() {
    const grid = $("table-map-grid");
    if (!grid) return;
    const tables = getTablesList();
    const occupiedCount = tables.filter((t) => t.status === "occupied").length;
    const emptyCount = tables.length - occupiedCount;
    const summaryEl = $("tm-summary-text");
    if (summaryEl) {
      summaryEl.textContent = `Hiện có ${emptyCount} bàn trống • ${occupiedCount} bàn đang phục vụ`;
    }

    grid.innerHTML = tables
      .map((t) => {
        const isOcc = t.status === "occupied";
        const activeOrder = isOcc && t.activeOrderId ? db.Orders.find((o) => o.id === t.activeOrderId) : null;
        const billHtml = isOcc
          ? `<div class="tmc-bill">
              ${
                activeOrder
                  ? `<div><strong>${escapeHtml(activeOrder.orderCode)}</strong> • ${formatTime(activeOrder.createdAt)}</div>
                     <div>Tổng: <strong>${formatVND(activeOrder.total)}</strong></div>`
                  : `<div>Đang có khách ngồi</div>`
              }
            </div>`
          : `<div class="muted" style="font-size:0.76rem;">Sẵn sàng đón khách</div>`;

        return `
          <div class="table-map-card ${isOcc ? "occupied" : "empty"}">
            <div class="tmc-head">
              <strong>${escapeHtml(t.name)}</strong>
              <span class="tmc-status ${isOcc ? "occupied" : "empty"}">${isOcc ? "Có khách" : "Trống"}</span>
            </div>
            ${billHtml}
            <div class="tmc-actions">
              ${
                isOcc
                  ? `<button type="button" class="btn btn-primary btn-sm btn-tm-release" data-table-id="${escapeHtml(t.id)}">🧹 Trả bàn (Trống)</button>
                     <button type="button" class="btn btn-outline btn-sm btn-tm-select" data-table-id="${escapeHtml(t.id)}">➕ Order thêm</button>`
                  : `<button type="button" class="btn btn-secondary btn-sm btn-tm-select" data-table-id="${escapeHtml(t.id)}">🪑 Chọn bàn này</button>`
              }
            </div>
          </div>`;
      })
      .join("");

    qsa(".btn-tm-release", grid).forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.tableId;
        const tbl = tables.find((x) => x.id === tid);
        if (Tables && typeof Tables.releaseTable === "function") {
          Tables.releaseTable(db, tid);
        }
        if (isCloudReady()) {
          Cloud.releaseTable(tid)
            .then((rRes) => {
              if (rRes && rRes.ok) return syncFromCloud(true);
            })
            .catch(() => {});
        }
        if (state.selectedTableId === tid) {
          state.selectedTableId = null;
          $("table-number-input").value = "";
        }
        renderTableMapModal();
        renderCartTableSelector();
        updateTableCountBadge();
        showToast(`Đã trả ${tbl ? tbl.name : "bàn"} về trạng thái Trống`);
      });
    });

    qsa(".btn-tm-select", grid).forEach((btn) => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.tableId;
        const tbl = tables.find((x) => x.id === tid);
        if (!tbl) return;
        state.orderType = "dine_in";
        state.selectedTableId = tid;
        qsa(".ot-pill").forEach((b) => b.classList.toggle("active", b.dataset.type === "dine_in"));
        $("table-number-input").value = tbl.name;
        $("table-map-modal").classList.add("hidden");
        renderCartTableSelector();
        switchView("pos", "cart");
        showToast(`Đã chọn ${tbl.name} cho hóa đơn`);
      });
    });
  }

  function openTableMapModal() {
    renderTableMapModal();
    $("table-map-modal").classList.remove("hidden");
  }

  // ==================== 6C. BARISTA PREP QUEUE (PHA CHẾ) ====================
  function getTodayPrepOrders() {
    const today = dateToYMD(new Date());
    return db.Orders.filter((o) => o.status !== "voided" && dateToYMD(o.createdAt) === today);
  }

  function updatePrepBadges() {
    const activeOrders = getTodayPrepOrders();
    const pendingCount = activeOrders.filter((o) => {
      const ps = o.prepStatus || "pending";
      return ps === "pending" || ps === "preparing";
    }).length;

    [$("sidebar-prep-badge"), $("mobile-prep-badge")].forEach((badge) => {
      if (!badge) return;
      badge.textContent = pendingCount;
      badge.classList.toggle("hidden", pendingCount === 0);
    });
  }

  function buildPrepTicketHtml(order) {
    const status = order.prepStatus || "pending";
    const details = db.Order_Details.filter((d) => d.orderId === order.id);
    const typeStr = order.orderType === "takeaway" ? "🛍️ Mang về" : "🪑 Tại quán";
    const tableBadge = order.tableNumber ? `<span class="pt-badge">${escapeHtml(order.tableNumber)}</span>` : "";

    const itemsHtml = details
      .map((d) => {
        const opts = [];
        if (d.size) opts.push(`Size ${d.size}`);
        if (d.temp === "hot") opts.push("🔥 Nóng");
        else if (d.iceOption) opts.push(`❄️ ${d.iceOption}`);
        if (d.sugarOption) opts.push(`Đường ${d.sugarOption}`);
        if (d.toppings && d.toppings.length) {
          opts.push("+ " + d.toppings.map((t) => t.name).join(", "));
        }
        return `
          <div class="pt-item">
            <div class="pt-item-title">
              <span class="pt-item-qty">${Number(d.quantity)}x</span>${escapeHtml(d.productName)}
            </div>
            ${opts.length ? `<div class="pt-item-opts">${escapeHtml(opts.join(" • "))}</div>` : ""}
            ${d.note ? `<div class="pt-item-note">📝 ${escapeHtml(d.note)}</div>` : ""}
          </div>`;
      })
      .join("");

    let actionBtnHtml = "";
    if (status === "pending") {
      actionBtnHtml = `<button type="button" class="btn btn-primary btn-block btn-sm btn-prep-next" data-order-id="${escapeHtml(order.id)}" data-next="preparing">🔥 Bắt đầu pha</button>`;
    } else if (status === "preparing") {
      actionBtnHtml = `<button type="button" class="btn btn-glow btn-block btn-sm btn-prep-next" data-order-id="${escapeHtml(order.id)}" data-next="ready">✅ Xong món</button>`;
    } else if (status === "ready") {
      actionBtnHtml = `<button type="button" class="btn btn-secondary btn-block btn-sm btn-prep-next" data-order-id="${escapeHtml(order.id)}" data-next="served">🛎️ Đã giao khách</button>`;
    } else {
      actionBtnHtml = `<button type="button" class="btn btn-outline btn-block btn-sm btn-prep-next" data-order-id="${escapeHtml(order.id)}" data-next="ready">↩️ Đưa lại Sẵn sàng</button>`;
    }

    return `
      <article class="prep-ticket status-${escapeHtml(status)}">
        <div class="pt-head">
          <div>
            <div class="pt-code">${escapeHtml(order.orderCode)}</div>
            <div class="pt-meta" style="margin-top:4px;">
              <span class="pt-badge">${typeStr}</span>
              ${tableBadge}
            </div>
          </div>
          <span class="pt-time">🕒 ${formatTime(order.createdAt)}</span>
        </div>
        <div class="pt-items">${itemsHtml || `<div class="muted">Không có chi tiết món</div>`}</div>
        <div class="pt-actions">${actionBtnHtml}</div>
      </article>`;
  }

  function handlePrepStatusTransition(orderId, nextStatus) {
    if (!Orders || typeof Orders.updatePrepStatus !== "function") return;
    const res = Orders.updatePrepStatus(db, orderId, nextStatus);
    if (!res.ok) {
      showToast(res.message || "Không thể cập nhật trạng thái pha chế");
      return;
    }

    if (isCloudReady() && isValidUuid(orderId)) {
      Cloud.updatePrepStatus(orderId, nextStatus)
        .then((pRes) => {
          if (pRes && pRes.ok) return syncFromCloud(true);
        })
        .catch(() => {});
    }

    const labelMap = {
      preparing: "Đã chuyển sang Đang pha 🔥",
      ready: "Món đã Sẵn sàng giao khách ✅",
      served: "Đã giao khách thành công 🛎️"
    };
    renderPrepQueue();
    updatePrepBadges();
    showToast(labelMap[nextStatus] || "Đã cập nhật trạng thái");
  }

  function renderPrepQueue() {
    const todayOrders = getTodayPrepOrders();
    const groups = { pending: [], preparing: [], ready: [], served: [] };

    todayOrders.forEach((o) => {
      const ps = o.prepStatus || "pending";
      if (groups[ps]) groups[ps].push(o);
      else groups.pending.push(o);
    });

    // FIFO for active queues (oldest order first), newest-first for served
    ["pending", "preparing", "ready"].forEach((k) => {
      groups[k].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    });
    groups.served.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    $("prep-count-pending").textContent = groups.pending.length;
    $("prep-count-preparing").textContent = groups.preparing.length;
    $("prep-count-ready").textContent = groups.ready.length;
    $("prep-count-served").textContent = groups.served.length;

    const activeTotal = groups.pending.length + groups.preparing.length + groups.ready.length;
    $("prep-summary-subtitle").textContent = `Hôm nay: ${activeTotal} đơn đang xử lý • ${groups.served.length} đơn đã phục vụ`;

    const emptyMsg = {
      pending: "Không có đơn nào đang chờ pha.",
      preparing: "Chưa có đơn nào đang pha chế.",
      ready: "Chưa có món nào chờ giao khách."
    };

    ["pending", "preparing", "ready"].forEach((colKey) => {
      const listEl = $("prep-list-" + colKey);
      const colEl = qs(`.prep-col[data-prep-col="${colKey}"]`);
      if (colEl) {
        colEl.classList.toggle("hidden", state.prepFilter !== "all" && state.prepFilter !== colKey);
      }
      if (!listEl) return;
      if (groups[colKey].length === 0) {
        listEl.innerHTML = `<div class="prep-empty">${emptyMsg[colKey]}</div>`;
      } else {
        listEl.innerHTML = groups[colKey].map(buildPrepTicketHtml).join("");
      }
    });

    const servedSection = $("prep-served-section");
    const servedList = $("prep-list-served");
    if (servedSection && servedList) {
      servedSection.classList.toggle("hidden", !state.showServedTickets);
      if (state.showServedTickets) {
        servedList.innerHTML =
          groups.served.length === 0
            ? `<div class="prep-empty" style="grid-column:1/-1;">Chưa có đơn nào đã phục vụ hôm nay.</div>`
            : groups.served.map(buildPrepTicketHtml).join("");
      }
    }

    qsa(".btn-prep-next", $("view-prep-queue")).forEach((btn) => {
      btn.addEventListener("click", () => {
        handlePrepStatusTransition(btn.dataset.orderId, btn.dataset.next);
      });
    });

    updatePrepBadges();
  }

  // ==================== 6D. CLOUD SYNC (SUPABASE AUTH & REALTIME) ====================
  function isCloudReady() {
    return Boolean(
      Cloud &&
        typeof Cloud.isConfigured === "function" &&
        Cloud.isConfigured() &&
        typeof Cloud.isAuthenticated === "function" &&
        Cloud.isAuthenticated()
    );
  }

  function isValidUuid(val) {
    if (Cloud && typeof Cloud.isValidUuid === "function") {
      return Cloud.isValidUuid(val);
    }
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val || "").trim());
  }

  function getCloudAuthSummary() {
    const auth = Cloud && typeof Cloud.getAuthState === "function"
      ? Cloud.getAuthState()
      : { authenticated: false, user: null, profile: null };
    if (auth.authenticated && auth.user) {
      const email = auth.user.email || (auth.profile && auth.profile.username) || "Tài khoản Cloud";
      const role = (auth.profile && auth.profile.role) || "staff";
      return {
        authenticated: true,
        email,
        role,
        label: `Đã đăng nhập: ${email} (${role})`
      };
    }
    return {
      authenticated: false,
      email: "",
      role: "",
      label: "Chưa đăng nhập tài khoản Supabase Auth"
    };
  }

  function updateCloudStatusUI() {
    const isCfg = Boolean(Cloud && Cloud.isConfigured());
    const authInfo = getCloudAuthSummary();
    const isAuth = isCfg && authInfo.authenticated;

    const pill = $("sync-status-pill");
    if (pill) {
      pill.classList.remove("local", "cloud-pending", "cloud");
      if (!isCfg) {
        pill.classList.add("local");
        pill.textContent = "💾 Chế độ cục bộ";
      } else if (!isAuth) {
        pill.classList.add("cloud-pending");
        pill.textContent = "☁️ Cloud (Chưa đăng nhập)";
      } else {
        pill.classList.add("cloud");
        pill.textContent = "🟢 Cloud Realtime";
      }
    }

    const refreshBtn = $("btn-cloud-manual-sync");
    if (refreshBtn) {
      refreshBtn.classList.toggle("hidden", !isAuth);
    }

    const badge = $("cloud-status-badge");
    if (badge) {
      if (!isCfg) {
        badge.className = "status-pill off";
        badge.textContent = "💾 Chế độ cục bộ";
      } else if (!isAuth) {
        badge.className = "status-pill off";
        badge.textContent = "☁️ Cloud (Chưa đăng nhập)";
      } else {
        badge.className = "status-pill ok";
        badge.textContent = "🟢 Cloud Realtime";
      }
    }

    // Admin Cloud Auth panel
    const adminStatus = $("cloud-auth-status-text");
    const adminForm = $("cloud-auth-form-admin");
    const adminSignOutBtn = $("btn-cloud-signout-admin");
    if (adminStatus) {
      adminStatus.textContent = isCfg ? authInfo.label : "Hãy lưu Supabase URL & Anon Key ở trên trước khi đăng nhập.";
    }
    if (adminForm) {
      adminForm.classList.toggle("hidden", !isCfg || isAuth);
    }
    if (adminSignOutBtn) {
      adminSignOutBtn.classList.toggle("hidden", !isAuth);
    }

    // Compact Cloud Auth Modal (#cloud-auth-modal)
    const camStatusText = $("cam-status-text");
    const camBadge = $("cam-status-badge");
    const camUnconfigured = $("cam-unconfigured-note");
    const camForm = $("cloud-auth-modal-form");
    const camSignedIn = $("cam-signed-in-actions");

    if (camStatusText) {
      camStatusText.textContent = isCfg ? authInfo.label : "Chế độ cục bộ (chưa cấu hình Supabase)";
    }
    if (camBadge) {
      if (!isCfg) {
        camBadge.className = "status-pill off";
        camBadge.textContent = "💾 Chế độ cục bộ";
      } else if (!isAuth) {
        camBadge.className = "status-pill off";
        camBadge.textContent = "☁️ Cloud (Chưa đăng nhập)";
      } else {
        camBadge.className = "status-pill ok";
        camBadge.textContent = "🟢 Cloud Realtime";
      }
    }
    if (camUnconfigured) camUnconfigured.classList.toggle("hidden", isCfg);
    if (camForm) camForm.classList.toggle("hidden", !isCfg || isAuth);
    if (camSignedIn) camSignedIn.classList.toggle("hidden", !isAuth);
  }

  function openCloudAuthModal() {
    if ($("cam-error-msg")) $("cam-error-msg").classList.add("hidden");
    if ($("cam-password")) $("cam-password").value = "";
    updateCloudStatusUI();
    $("cloud-auth-modal").classList.remove("hidden");
    if (Cloud && Cloud.isConfigured() && !isCloudReady() && $("cam-email")) {
      setTimeout(() => $("cam-email").focus(), 40);
    }
  }

  function loadCloudSettingsForm() {
    if (!Cloud) {
      updateCloudStatusUI();
      return;
    }
    const cfg = Cloud.getConfig();
    if ($("cloud-supabase-url")) $("cloud-supabase-url").value = cfg.url || "";
    if ($("cloud-supabase-key")) $("cloud-supabase-key").value = cfg.anonKey || "";
    if ($("cloud-test-result")) $("cloud-test-result").classList.add("hidden");
    if ($("cloud-auth-msg")) $("cloud-auth-msg").classList.add("hidden");
    updateCloudStatusUI();
  }

  function recomputeTodayDailySeq() {
    const today = dateToYMD(new Date());
    const prefix = "HD-" + today.replace(/-/g, "") + "-";
    let maxSeq = 0;
    (db.Orders || []).forEach((o) => {
      const code = String(o.orderCode || "");
      if (code.startsWith(prefix)) {
        const n = parseInt(code.slice(prefix.length), 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    });
    if (!db.dailySeq || typeof db.dailySeq !== "object") db.dailySeq = {};
    if (maxSeq > 0) db.dailySeq[today] = maxSeq;
  }

  async function syncFromCloud(silent = false) {
    if (!isCloudReady()) return { ok: false, skipped: true };
    if (state.isCloudSyncing) return { ok: false, busy: true };

    state.isCloudSyncing = true;
    const refreshBtn = $("btn-cloud-manual-sync");
    if (refreshBtn) refreshBtn.classList.add("syncing");

    try {
      const res = await Cloud.pullFullSnapshot();
      if (!res || !res.ok || !res.data) {
        if (!silent) {
          showToast(`❌ Đồng bộ thất bại: ${(res && res.message) || "Không thể tải dữ liệu từ Cloud"}`);
        }
        return res || { ok: false };
      }

      const data = res.data;
      if (Array.isArray(data.Categories) && data.Categories.length > 0) {
        db.Categories = data.Categories;
      }
      if (Array.isArray(data.Products) && data.Products.length > 0) {
        db.Products = data.Products;
      }
      if (Array.isArray(data.Toppings)) {
        db.Toppings = data.Toppings;
      }
      if (Array.isArray(data.Tables) && data.Tables.length > 0) {
        db.Tables = data.Tables;
      }
      if (Array.isArray(data.Orders)) {
        db.Orders = data.Orders;
      }
      if (Array.isArray(data.Order_Details)) {
        db.Order_Details = data.Order_Details;
      }
      if (Array.isArray(data.Payments)) {
        db.Payments = data.Payments;
      }
      if (Array.isArray(data.Audit_Log)) {
        db.Audit_Log = data.Audit_Log;
      }
      if (data.Settings && typeof data.Settings === "object") {
        db.Settings = {
          ...db.Settings,
          ...data.Settings,
          sizePrices: data.Settings.sizePrices || db.Settings.sizePrices,
          shifts: data.Settings.shifts || db.Settings.shifts,
          promoCodes: data.Settings.promoCodes || db.Settings.promoCodes
        };
      }

      recomputeTodayDailySeq();
      persistDB();

      updateHeaderInfo();
      renderCategories();
      renderProducts();
      renderCartTableSelector();
      updateTableCountBadge();
      updatePrepBadges();

      if (state.activeView === "prep-queue") renderPrepQueue();
      if (state.activeView === "revenue") renderRevenueDashboard();
      if (state.activeView === "menu-admin") {
        renderAdminProducts();
        renderAdminToppings();
        renderAdminCategories();
        renderAdminPricingAndPromos();
        loadShopSettingsForm();
      }
      const tmModal = $("table-map-modal");
      if (tmModal && !tmModal.classList.contains("hidden")) {
        renderTableMapModal();
      }

      if (!silent) {
        showToast("🟢 Đã đồng bộ dữ liệu mới nhất từ Supabase Cloud");
      }
      return { ok: true, fetchedAt: res.fetchedAt };
    } catch (err) {
      if (!silent) {
        showToast(`❌ Lỗi đồng bộ Cloud: ${(err && err.message) || "Không xác định"}`);
      }
      return { ok: false, error: err };
    } finally {
      state.isCloudSyncing = false;
      if (refreshBtn) refreshBtn.classList.remove("syncing");
    }
  }

  function initCloudRealtime() {
    clearTimeout(state.cloudSyncDebounceTimer);
    if (typeof state.cloudUnsubscribe === "function") {
      try {
        state.cloudUnsubscribe();
      } catch (_) {}
      state.cloudUnsubscribe = null;
    }
    if (!isCloudReady()) return;

    state.cloudUnsubscribe = Cloud.subscribeRealtime(() => {
      clearTimeout(state.cloudSyncDebounceTimer);
      state.cloudSyncDebounceTimer = setTimeout(() => {
        syncFromCloud(true);
      }, 350);
    });
  }

  function attachCloudAuthListener() {
    if (typeof state.cloudAuthUnsubscribe === "function") {
      try {
        state.cloudAuthUnsubscribe();
      } catch (_) {}
      state.cloudAuthUnsubscribe = null;
    }
    if (!Cloud || !Cloud.isConfigured() || typeof Cloud.onAuthStateChange !== "function") return;
    state.cloudAuthUnsubscribe = Cloud.onAuthStateChange((event, session) => {
      updateCloudStatusUI();
      if (session && isCloudReady()) {
        initCloudRealtime();
        if (event === "SIGNED_IN") {
          syncFromCloud(true);
        }
      } else {
        initCloudRealtime();
      }
    });
  }

  async function handleCloudSignOut() {
    if (!Cloud || typeof Cloud.signOut !== "function") return;
    await Cloud.signOut();
    initCloudRealtime();
    updateCloudStatusUI();
    showToast("Đã đăng xuất tài khoản Supabase Cloud");
  }

  async function bootstrapCloudSession() {
    if (!Cloud || !Cloud.isConfigured() || typeof Cloud.getSession !== "function") {
      updateCloudStatusUI();
      return;
    }
    try {
      await Cloud.getSession();
      attachCloudAuthListener();
      updateCloudStatusUI();
      if (isCloudReady()) {
        initCloudRealtime();
        await syncFromCloud(true);
      }
    } catch (_) {
      updateCloudStatusUI();
    }
  }

  // ==================== 7. REVENUE DASHBOARD ====================
  function renderRevenueDashboard() {
    const picker = $("revenue-date-picker");
    if (!picker.value) picker.value = dateToYMD(new Date());
    const selectedDate = picker.value;

    const allDayOrders = db.Orders.filter((o) => dateToYMD(o.createdAt) === selectedDate);
    const completedDayOrders = allDayOrders.filter((o) => o.status !== "voided");

    const shiftsCfg = db.Settings.shifts;
    $("kpi-morning-label").textContent = `☀️ Buổi sáng (${shiftsCfg.morning.start} - ${shiftsCfg.morning.end})`;
    $("kpi-afternoon-label").textContent = `🌤️ Buổi chiều (${shiftsCfg.afternoon.start} - ${shiftsCfg.afternoon.end})`;
    $("kpi-evening-label").textContent = `🌙 Buổi tối (${shiftsCfg.evening.start} - ${shiftsCfg.evening.end})`;

    let dayTotal = 0;
    const shifts = {
      morning: { sum: 0, count: 0 },
      afternoon: { sum: 0, count: 0 },
      evening: { sum: 0, count: 0 },
      other: { sum: 0, count: 0 }
    };
    const paySums = { cash: 0, transfer: 0, card: 0 };

    completedDayOrders.forEach((o) => {
      dayTotal += o.total;
      const sh = getShiftFromDate(new Date(o.createdAt), db.Settings);
      shifts[sh].sum += o.total;
      shifts[sh].count += 1;

      const pay = db.Payments.find((p) => p.orderId === o.id);
      const m = pay ? pay.method : "cash";
      paySums[m] = (paySums[m] || 0) + o.total;
    });

    $("kpi-day-total").textContent = formatVND(dayTotal);
    $("kpi-day-orders").textContent = `${completedDayOrders.length} đơn hoàn thành`;
    $("kpi-shift-morning").textContent = formatVND(shifts.morning.sum);
    $("kpi-shift-morning-count").textContent = `${shifts.morning.count} đơn`;
    $("kpi-shift-afternoon").textContent = formatVND(shifts.afternoon.sum);
    $("kpi-shift-afternoon-count").textContent = `${shifts.afternoon.count} đơn`;
    $("kpi-shift-evening").textContent = formatVND(shifts.evening.sum);
    $("kpi-shift-evening-count").textContent = `${shifts.evening.count} đơn`;

    const otherNote = $("other-shift-note");
    if (shifts.other.count > 0) {
      otherNote.textContent = `Lưu ý: Có ${shifts.other.count} đơn ngoài 3 khung giờ chính (${formatVND(shifts.other.sum)}) đã được cộng vào Tổng doanh thu ngày.`;
      otherNote.classList.remove("hidden");
    } else {
      otherNote.classList.add("hidden");
    }

    $("pay-breakdown-grid").innerHTML = `
      <div class="pb-item"><span>💵 Tiền mặt</span><strong>${formatVND(paySums.cash)}</strong></div>
      <div class="pb-item"><span>🏦 Chuyển khoản</span><strong>${formatVND(paySums.transfer)}</strong></div>
      <div class="pb-item"><span>💳 Thẻ</span><strong>${formatVND(paySums.card)}</strong></div>
    `;

    const prodStats = {};
    completedDayOrders.forEach((o) => {
      db.Order_Details.filter((d) => d.orderId === o.id).forEach((d) => {
        if (!prodStats[d.productName]) prodStats[d.productName] = { qty: 0, rev: 0 };
        prodStats[d.productName].qty += d.quantity;
        prodStats[d.productName].rev += d.lineTotal;
      });
    });
    const topList = Object.entries(prodStats).sort((a, b) => b[1].qty - a[1].qty).slice(0, 5);
    $("top-products-list").innerHTML =
      topList.length === 0
        ? `<p class="muted">Chưa có dữ liệu món bán trong ngày.</p>`
        : topList
            .map(
              ([name, st], idx) => `
          <div class="tp-row">
            <span><strong>#${idx + 1}</strong> ${escapeHtml(name)}</span>
            <span>${st.qty} ly • <strong>${formatVND(st.rev)}</strong></span>
          </div>`
            )
            .join("");

    renderWeeklyChart();
    renderMonthlyChart();
    renderOrdersTable(allDayOrders);
    renderAuditLog();
  }

  function renderWeeklyChart() {
    const labels = [];
    const values = [];
    const now = new Date();
    let weekSum = 0;

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const ymd = dateToYMD(d);
      labels.push(`${d.getDate()}/${d.getMonth() + 1}`);
      const sum = db.Orders.filter((o) => o.status !== "voided" && dateToYMD(o.createdAt) === ymd)
        .reduce((s, o) => s + o.total, 0);
      values.push(sum);
      weekSum += sum;
    }

    $("week-total-label").textContent = `Tổng 7 ngày: ${formatVND(weekSum)}`;
    drawBarChart($("weekly-chart"), labels, values, "#3b1f16");
  }

  function renderMonthlyChart() {
    const year = new Date().getFullYear();
    const currentMonth = new Date().getMonth();
    const labels = [];
    const values = [];

    for (let m = 0; m < 12; m++) {
      labels.push(`T${m + 1}`);
      const sum = db.Orders.filter((o) => {
        if (o.status === "voided") return false;
        const d = new Date(o.createdAt);
        return d.getFullYear() === year && d.getMonth() === m;
      }).reduce((s, o) => s + o.total, 0);
      values.push(sum);
    }

    $("month-total-label").textContent = `Tổng tháng ${currentMonth + 1}/${year}: ${formatVND(values[currentMonth])}`;
    drawBarChart($("monthly-chart"), labels, values, "#c87438");
  }

  function drawBarChart(canvas, labels, values, barColor) {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement.clientWidth || 460;
    const height = 220;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";

    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padTop = 26;
    const padBottom = 30;
    const padLeft = 10;
    const padRight = 10;
    const chartH = height - padTop - padBottom;
    const chartW = width - padLeft - padRight;
    const maxVal = Math.max(...values, 10000);

    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, padTop + chartH);
    ctx.lineTo(width - padRight, padTop + chartH);
    ctx.stroke();

    const slotW = chartW / labels.length;
    const barW = Math.min(34, slotW * 0.56);

    labels.forEach((lbl, idx) => {
      const val = values[idx];
      const barH = Math.max(2, (val / maxVal) * chartH);
      const x = padLeft + idx * slotW + (slotW - barW) / 2;
      const y = padTop + chartH - barH;

      ctx.fillStyle = val > 0 ? barColor : "#e4e4e7";
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, barW, barH, [6, 6, 0, 0]) : ctx.rect(x, y, barW, barH);
      ctx.fill();

      if (val > 0) {
        ctx.fillStyle = "#09090b";
        ctx.font = "600 10px sans-serif";
        ctx.textAlign = "center";
        const shortVal = val >= 1000000 ? (val / 1000000).toFixed(1) + "tr" : Math.round(val / 1000) + "k";
        ctx.fillText(shortVal, x + barW / 2, y - 6);
      }

      ctx.fillStyle = "#71717a";
      ctx.font = "600 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(lbl, x + barW / 2, height - 10);
    });
  }

  function renderOrdersTable(dayOrders) {
    const tbody = $("orders-history-tbody");
    $("orders-table-count").textContent = `${dayOrders.length} đơn`;

    if (dayOrders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#71717a;padding:22px;">Chưa có đơn hàng nào trong ngày này.</td></tr>`;
      return;
    }

    const sorted = [...dayOrders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    tbody.innerHTML = sorted
      .map((o) => {
        const details = db.Order_Details.filter((d) => d.orderId === o.id);
        const payment = db.Payments.find((p) => p.orderId === o.id);
        const itemsText = details.map((d) => `${d.quantity}x ${d.productName} (${d.size})`).join(", ");
        const session = getSessionName(getShiftFromDate(new Date(o.createdAt), db.Settings));
        const typeStr = o.orderType === "takeaway" ? "Mang về" : "Tại quán";
        const tbl = o.tableNumber ? `${typeStr} (${o.tableNumber})` : typeStr;
        const isVoid = o.status === "voided";

        return `
          <tr>
            <td><strong>${escapeHtml(o.orderCode)}</strong></td>
            <td>${formatTime(o.createdAt)} • ${session}</td>
            <td>${escapeHtml(tbl)}</td>
            <td>${escapeHtml(itemsText)}</td>
            <td>${paymentMethodLabel(payment ? payment.method : "cash")}</td>
            <td><strong>${formatVND(o.total)}</strong></td>
            <td><span class="status-pill ${isVoid ? "off" : "ok"}">${isVoid ? "Đã hủy" : "Hoàn thành"}</span></td>
            <td>
              <button class="btn btn-outline btn-sm btn-reprint" data-id="${escapeHtml(o.id)}">🖨️ In lại</button>
              ${isVoid ? "" : `<button class="btn btn-secondary btn-sm btn-edit-order" data-id="${escapeHtml(o.id)}">✏️ Sửa</button>`}
              ${isVoid ? "" : `<button class="btn btn-danger-outline btn-sm btn-void-order" data-id="${escapeHtml(o.id)}">Hủy</button>`}
            </td>
          </tr>
        `;
      })
      .join("");

    qsa(".btn-reprint", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const order = db.Orders.find((o) => o.id === btn.dataset.id);
        const details = db.Order_Details.filter((d) => d.orderId === order.id);
        const payment = db.Payments.find((p) => p.orderId === order.id);
        renderReceiptModalContent(order, details, payment, false);
      });
    });

    qsa(".btn-edit-order", tbody).forEach((btn) => {
      btn.addEventListener("click", () => reopenOrderForEdit(btn.dataset.id));
    });

    qsa(".btn-void-order", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const order = db.Orders.find((o) => o.id === btn.dataset.id);
        if (!order) return;
        openEntityModal({
          title: `Hủy đơn ${order.orderCode} (Void)`,
          fields: [
            { name: "reason", label: "Lý do hủy đơn *", type: "text", required: true, placeholder: "Ví dụ: Khách đổi ý, bấm nhầm món..." }
          ],
          onSubmit: (vals) => {
            Orders.voidOrder(db, order.id, vals.reason, "Quản Trị Viên");
            if (isCloudReady() && isValidUuid(order.id)) {
              Cloud.voidOrder(order.id, vals.reason)
                .then((vRes) => {
                  if (vRes && vRes.ok) return syncFromCloud(true);
                })
                .catch(() => {});
            }
            renderRevenueDashboard();
            renderCartTableSelector();
            updateTableCountBadge();
            updatePrepBadges();
            showToast(`Đã hủy đơn ${order.orderCode} và ghi nhật ký`);
          }
        });
      });
    });
  }

  function renderAuditLog() {
    const tbody = $("audit-log-tbody");
    const logs = [...(db.Audit_Log || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 20);
    if (logs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#71717a;padding:16px;">Chưa có nhật ký hủy/sửa đơn nào.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs
      .map(
        (l) => `
      <tr>
        <td>${formatDateTime(l.createdAt)}</td>
        <td><strong>${escapeHtml(l.targetId)}</strong></td>
        <td>${escapeHtml(l.actor)}</td>
        <td>${escapeHtml(l.reason)}</td>
      </tr>`
      )
      .join("");
  }

  function exportDayOrdersCSV() {
    const dateVal = $("revenue-date-picker").value || dateToYMD(new Date());
    const dayOrders = db.Orders.filter((o) => dateToYMD(o.createdAt) === dateVal);
    if (dayOrders.length === 0) {
      showToast("Không có đơn hàng trong ngày để xuất!");
      return;
    }
    const rows = [["Ma Bill", "Thoi gian", "Buoi", "Loai don", "Chi tiet", "Thanh toan", "Trang thai", "Tong tien"]];
    dayOrders.forEach((o) => {
      const details = db.Order_Details.filter((d) => d.orderId === o.id);
      const payment = db.Payments.find((p) => p.orderId === o.id);
      const itemsText = details.map((d) => `${d.quantity}x ${d.productName} (${d.size})`).join("; ");
      const session = getSessionName(getShiftFromDate(new Date(o.createdAt), db.Settings));
      rows.push([
        o.orderCode,
        formatDateTime(o.createdAt),
        session,
        o.orderType === "takeaway" ? "Mang ve" : "Tai quan",
        `"${itemsText.replace(/"/g, '""')}"`,
        paymentMethodLabel(payment ? payment.method : "cash"),
        o.status === "voided" ? "Da huy" : "Hoan thanh",
        o.total
      ]);
    });
    const csv = "\uFEFF" + rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `doanh-thu-${dateVal}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ==================== 8. MENU & STORE ADMIN ====================
  function renderAdminProducts() {
    const tbody = $("admin-products-tbody");
    tbody.innerHTML = db.Products.map((p) => {
      const cat = db.Categories.find((c) => c.id === p.categoryId);
      const temps = p.tempOptions.map((t) => (t === "iced" ? "Lạnh" : "Nóng")).join(" / ");
      return `
        <tr>
          <td><img class="table-thumb" src="${sanitizeImgSrc(p.image)}" alt="${escapeHtml(p.name)}"></td>
          <td><strong>${escapeHtml(p.name)}</strong><br><small class="muted">${escapeHtml(p.description || "")}</small></td>
          <td>${cat ? escapeHtml(cat.name) : "—"}</td>
          <td>${temps}</td>
          <td><strong>${formatVND(p.basePrice)}</strong></td>
          <td>
            <button type="button" class="status-pill ${p.isAvailable ? "ok" : "off"} btn-toggle-prod" data-id="${escapeHtml(p.id)}">
              ${p.isAvailable ? "Đang bán" : "Tạm hết"}
            </button>
          </td>
          <td>
            <button class="btn btn-outline btn-sm btn-edit-prod" data-id="${escapeHtml(p.id)}">✏️ Sửa</button>
            <button class="btn btn-danger-outline btn-sm btn-del-prod" data-id="${escapeHtml(p.id)}">🗑️</button>
          </td>
        </tr>
      `;
    }).join("");

    qsa(".btn-toggle-prod", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const prod = db.Products.find((x) => x.id === btn.dataset.id);
        if (!prod) return;
        prod.isAvailable = !prod.isAvailable;
        persistDB();
        renderAdminProducts();
        renderProducts();
      });
    });

    qsa(".btn-edit-prod", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const prod = db.Products.find((x) => x.id === btn.dataset.id);
        if (prod) openProductFormModal(prod);
      });
    });

    qsa(".btn-del-prod", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!confirm("Bạn có chắc muốn xóa món này khỏi thực đơn?")) return;
        db.Products = db.Products.filter((x) => x.id !== btn.dataset.id);
        persistDB();
        renderAdminProducts();
        renderProducts();
        showToast("Đã xóa đồ uống");
      });
    });
  }

  function openProductFormModal(prod = null) {
    const catSelect = $("pf-category");
    catSelect.innerHTML = db.Categories.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("");

    if (prod) {
      $("pf-title").textContent = "Chỉnh sửa đồ uống";
      $("pf-id").value = prod.id;
      $("pf-name").value = prod.name;
      $("pf-category").value = prod.categoryId;
      $("pf-price").value = prod.basePrice;
      $("pf-desc").value = prod.description || "";
      $("pf-temp-iced").checked = prod.tempOptions.includes("iced");
      $("pf-temp-hot").checked = prod.tempOptions.includes("hot");
      $("pf-img-preview").src = sanitizeImgSrc(prod.image);
      $("pf-img-url").value = prod.image.startsWith("data:") ? "" : prod.image;
      $("pf-available").checked = prod.isAvailable;
    } else {
      $("pf-title").textContent = "Thêm đồ uống mới";
      $("pf-id").value = "";
      $("pf-name").value = "";
      $("pf-price").value = 35000;
      $("pf-desc").value = "";
      $("pf-temp-iced").checked = true;
      $("pf-temp-hot").checked = false;
      $("pf-img-preview").src = makeDrinkSvg("#8d6e63", "#542929", "#ffffff", "#a1887f", "#fff3e0", "NEW DRINK", true);
      $("pf-img-url").value = "";
      $("pf-available").checked = true;
    }

    $("product-form-modal").classList.remove("hidden");
  }

  function handleProductFormSubmit(e) {
    e.preventDefault();
    const id = $("pf-id").value;
    const name = $("pf-name").value.trim();
    const categoryId = $("pf-category").value;
    const basePrice = Math.max(1000, Math.round(Number($("pf-price").value) || 0));
    const description = $("pf-desc").value.trim();
    const tempOptions = [];
    if ($("pf-temp-iced").checked) tempOptions.push("iced");
    if ($("pf-temp-hot").checked) tempOptions.push("hot");
    if (tempOptions.length === 0) {
      alert("Vui lòng chọn ít nhất 1 loại nhiệt độ (Lạnh hoặc Nóng).");
      return;
    }
    const urlInput = $("pf-img-url").value.trim();
    const image = urlInput || $("pf-img-preview").src;
    const isAvailable = $("pf-available").checked;

    if (id) {
      const idx = db.Products.findIndex((p) => p.id === id);
      if (idx !== -1) {
        db.Products[idx] = { ...db.Products[idx], name, categoryId, basePrice, description, tempOptions, defaultTemp: tempOptions[0], image, isAvailable };
      }
      showToast("Đã cập nhật món " + name);
    } else {
      db.Products.push({ id: "prod_" + Date.now(), categoryId, name, description, basePrice, tempOptions, defaultTemp: tempOptions[0], isAvailable, image });
      showToast("Đã thêm món mới: " + name);
    }

    persistDB();
    $("product-form-modal").classList.add("hidden");
    renderAdminProducts();
    renderProducts();
  }

  function renderAdminToppings() {
    const tbody = $("admin-toppings-tbody");
    tbody.innerHTML = db.Toppings.map(
      (t) => `
      <tr>
        <td><strong>${escapeHtml(t.name)}</strong></td>
        <td>+${formatVND(t.price)}</td>
        <td><button type="button" class="status-pill ${t.isAvailable ? "ok" : "off"} btn-toggle-top" data-id="${escapeHtml(t.id)}">${t.isAvailable ? "Đang bật" : "Tạm hết"}</button></td>
        <td>
          <button class="btn btn-outline btn-sm btn-edit-top" data-id="${escapeHtml(t.id)}">✏️ Sửa</button>
          <button class="btn btn-danger-outline btn-sm btn-del-top" data-id="${escapeHtml(t.id)}">🗑️</button>
        </td>
      </tr>`
    ).join("");

    qsa(".btn-toggle-top", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const top = db.Toppings.find((x) => x.id === btn.dataset.id);
        if (!top) return;
        top.isAvailable = !top.isAvailable;
        persistDB();
        renderAdminToppings();
      });
    });

    qsa(".btn-edit-top", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const top = db.Toppings.find((x) => x.id === btn.dataset.id);
        openEntityModal({
          title: "Sửa Topping",
          fields: [
            { name: "name", label: "Tên topping *", type: "text", required: true, value: top.name },
            { name: "price", label: "Giá cộng thêm (VNĐ) *", type: "number", required: true, value: top.price }
          ],
          onSubmit: (vals) => {
            top.name = vals.name.trim();
            top.price = Math.max(0, Math.round(Number(vals.price) || 0));
            persistDB();
            renderAdminToppings();
            showToast("Đã cập nhật topping");
          }
        });
      });
    });

    qsa(".btn-del-top", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!confirm("Xóa topping này?")) return;
        db.Toppings = db.Toppings.filter((x) => x.id !== btn.dataset.id);
        persistDB();
        renderAdminToppings();
        showToast("Đã xóa topping");
      });
    });
  }

  function renderAdminCategories() {
    const tbody = $("admin-categories-tbody");
    tbody.innerHTML = db.Categories.map((c) => {
      const count = db.Products.filter((p) => p.categoryId === c.id).length;
      return `
      <tr>
        <td style="font-size:1.3rem">${escapeHtml(c.icon || "☕")}</td>
        <td><strong>${escapeHtml(c.name)}</strong></td>
        <td>${count} món</td>
        <td>
          <button class="btn btn-outline btn-sm btn-edit-cat" data-id="${escapeHtml(c.id)}">✏️ Sửa</button>
          <button class="btn btn-danger-outline btn-sm btn-del-cat" data-id="${escapeHtml(c.id)}">🗑️</button>
        </td>
      </tr>`;
    }).join("");

    qsa(".btn-edit-cat", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = db.Categories.find((x) => x.id === btn.dataset.id);
        openEntityModal({
          title: "Sửa danh mục",
          fields: [
            { name: "name", label: "Tên danh mục *", type: "text", required: true, value: cat.name },
            { name: "icon", label: "Icon (emoji)", type: "text", value: cat.icon || "☕" }
          ],
          onSubmit: (vals) => {
            cat.name = vals.name.trim();
            cat.icon = (vals.icon || "☕").trim();
            persistDB();
            renderAdminCategories();
            renderCategories();
            showToast("Đã cập nhật danh mục");
          }
        });
      });
    });

    qsa(".btn-del-cat", tbody).forEach((btn) => {
      btn.addEventListener("click", () => {
        const count = db.Products.filter((p) => p.categoryId === btn.dataset.id).length;
        if (count > 0) {
          alert(`Danh mục này đang chứa ${count} món nước. Vui lòng chuyển các món sang danh mục khác trước khi xóa.`);
          return;
        }
        if (!confirm("Xóa danh mục này?")) return;
        db.Categories = db.Categories.filter((x) => x.id !== btn.dataset.id);
        persistDB();
        renderAdminCategories();
        renderCategories();
        showToast("Đã xóa danh mục");
      });
    });
  }

  function renderAdminPricingAndPromos() {
    const sp = db.Settings.sizePrices || { S: 0, M: 5000, L: 10000 };
    $("size-s-extra").value = sp.S;
    $("size-m-extra").value = sp.M;
    $("size-l-extra").value = sp.L;

    const tbody = $("admin-promos-tbody");
    const promos = Object.entries(db.Settings.promoCodes || {});
    if (promos.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="muted" style="text-align:center;">Chưa có mã giảm giá nào.</td></tr>`;
    } else {
      tbody.innerHTML = promos
        .map(
          ([code, p]) => `
        <tr>
          <td><strong>${escapeHtml(code)}</strong></td>
          <td>${escapeHtml(p.label)}</td>
          <td><button type="button" class="status-pill ${p.active !== false ? "ok" : "off"} btn-toggle-promo" data-code="${escapeHtml(code)}">${p.active !== false ? "Đang bật" : "Đã tắt"}</button></td>
          <td><button class="btn btn-danger-outline btn-sm btn-del-promo" data-code="${escapeHtml(code)}">🗑️</button></td>
        </tr>`
        )
        .join("");

      qsa(".btn-toggle-promo", tbody).forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = db.Settings.promoCodes[btn.dataset.code];
          if (!p) return;
          p.active = p.active === false;
          persistDB();
          renderAdminPricingAndPromos();
        });
      });

      qsa(".btn-del-promo", tbody).forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!confirm(`Xóa mã giảm giá ${btn.dataset.code}?`)) return;
          delete db.Settings.promoCodes[btn.dataset.code];
          persistDB();
          renderAdminPricingAndPromos();
        });
      });
    }
  }

  function loadShopSettingsForm() {
    $("setting-shop-name").value = db.Settings.shopName || "";
    $("setting-shop-phone").value = db.Settings.shopPhone || "";
    $("setting-shop-subtitle").value = db.Settings.shopSubtitle || "";
    $("setting-shop-address").value = db.Settings.shopAddress || "";
    $("setting-shop-footer").value = db.Settings.shopFooter || "";

    const sh = db.Settings.shifts;
    $("shift-morning-start").value = sh.morning.start;
    $("shift-morning-end").value = sh.morning.end;
    $("shift-afternoon-start").value = sh.afternoon.start;
    $("shift-afternoon-end").value = sh.afternoon.end;
    $("shift-evening-start").value = sh.evening.start;
    $("shift-evening-end").value = sh.evening.end;
    loadCloudSettingsForm();
  }

  function showSaasConfirm({ title = "Xác nhận", message = "", icon = "⚠️", confirmText = "Xác nhận", danger = false, onConfirm }) {
    $("cm-title").textContent = title;
    $("cm-message").textContent = message;
    $("cm-icon").textContent = icon;
    const confirmBtn = $("cm-confirm");
    confirmBtn.textContent = confirmText;
    confirmBtn.className = danger ? "btn btn-danger-outline" : "btn btn-primary";

    const closeConfirm = () => $("confirm-modal").classList.add("hidden");
    $("cm-close").onclick = closeConfirm;
    $("cm-cancel").onclick = closeConfirm;
    confirmBtn.onclick = () => {
      closeConfirm();
      if (onConfirm) onConfirm();
    };
    $("confirm-modal").classList.remove("hidden");
  }

  function openEntityModal({ title, fields, onSubmit }) {
    $("em-title").textContent = title;
    const form = $("entity-form");
    const fieldsHtml = fields
      .map((f) => {
        if (f.type === "select") {
          const opts = f.options.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join("");
          return `<div class="form-group full"><label>${escapeHtml(f.label)}</label><select name="${escapeHtml(f.name)}">${opts}</select></div>`;
        }
        return `<div class="form-group full">
          <label>${escapeHtml(f.label)}</label>
          <input type="${f.type || "text"}" name="${escapeHtml(f.name)}" value="${escapeHtml(f.value ?? "")}" placeholder="${escapeHtml(f.placeholder || "")}" ${f.required ? "required" : ""}>
        </div>`;
      })
      .join("");

    form.innerHTML = `
      <div class="saas-modal-body">
        <div class="form-grid">${fieldsHtml}</div>
      </div>
      <div class="saas-modal-footer">
        <button type="button" class="btn btn-outline" id="em-cancel">Hủy</button>
        <button type="submit" class="btn btn-primary">Xác nhận</button>
      </div>`;

    $("em-cancel").addEventListener("click", () => $("entity-modal").classList.add("hidden"));
    form.onsubmit = (e) => {
      e.preventDefault();
      const vals = {};
      fields.forEach((f) => {
        vals[f.name] = form.elements[f.name].value;
      });
      $("entity-modal").classList.add("hidden");
      onSubmit(vals);
    };
    $("entity-modal").classList.remove("hidden");
    const firstInput = qs("input, select", form);
    if (firstInput) setTimeout(() => firstInput.focus(), 40);
  }

  function handleImageUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 320;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w > h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        $("pf-img-preview").src = canvas.toDataURL("image/jpeg", 0.78);
        $("pf-img-url").value = "";
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function handleBackupJSON() {
    const json = JSON.stringify(db, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sao-luu-pos-${dateToYMD(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Đã tải file sao lưu JSON!");
  }

  function handleRestoreJSON(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed.Products || !parsed.Orders || !parsed.Categories) {
          alert("File JSON không đúng định dạng dữ liệu POS!");
          return;
        }
        db = parsed;
        if (!persistDB()) return;
        updateHeaderInfo();
        renderCategories();
        renderProducts();
        renderAdminProducts();
        renderAdminToppings();
        renderAdminCategories();
        renderAdminPricingAndPromos();
        loadShopSettingsForm();
        renderCartTableSelector();
        updateTableCountBadge();
        updatePrepBadges();
        showToast("Khôi phục dữ liệu từ file JSON thành công!");
      } catch (err) {
        alert("Không thể đọc file JSON: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ==================== 9. EVENT BINDINGS ====================
  function bindEvents() {
    // Login Screen Events
    qsa(".login-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchLoginTab(tab.dataset.role));
    });

    $("login-staff-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("staff-name-input").value.trim();
      if (!name) return;
      state.staffName = name;
      state.isAdmin = false;
      enterAppShell();
      showToast(`Xin chào ${name}, chúc bạn ca làm việc hiệu quả!`);
    });

    $("login-setup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const p1 = $("login-setup-p1").value;
      const p2 = $("login-setup-p2").value;
      const errEl = $("login-setup-error");
      if (p1.length < 6) {
        errEl.textContent = "Mật khẩu phải có ít nhất 6 ký tự.";
        errEl.classList.remove("hidden");
        return;
      }
      if (p1 !== p2) {
        errEl.textContent = "Hai mật khẩu không khớp!";
        errEl.classList.remove("hidden");
        return;
      }
      const adminUser = db.Users.find((u) => u.role === "admin");
      adminUser.passwordHash = await hashPassword(p1);
      adminUser.needsPasswordSetup = false;
      persistDB();
      state.isAdmin = true;
      state.staffName = "Quản Trị Viên";
      enterAppShell();
      showToast("Đã thiết lập mật khẩu Admin thành công!");
    });

    $("login-admin-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const user = $("login-admin-user").value.trim().toLowerCase();
      const pwd = $("login-admin-pass").value;
      const errEl = $("login-admin-error");
      if (user !== "admin") {
        errEl.textContent = "Tên tài khoản quản trị không hợp lệ.";
        errEl.classList.remove("hidden");
        return;
      }
      const res = await verifyAdminPassword(pwd);
      if (res.ok) {
        state.isAdmin = true;
        state.staffName = "Quản Trị Viên";
        $("login-admin-pass").value = "";
        enterAppShell();
        showToast("Đăng nhập Quản Trị Viên thành công!");
      } else {
        errEl.textContent = res.msg;
        errEl.classList.remove("hidden");
      }
    });

    $("btn-logout-session").addEventListener("click", showLoginScreen);
    $("btn-mobile-logout").addEventListener("click", showLoginScreen);

    // Activity tracking for admin auto-lock
    ["click", "keydown", "touchstart"].forEach((evt) => {
      document.addEventListener(evt, () => {
        if (state.isAdmin) resetInactivityTimer();
      }, { passive: true });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") qsa(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    });
    qsa(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.add("hidden");
      });
    });

    window.addEventListener("storage", (e) => {
      if (e.key === DB_KEY) {
        db = load();
        updateHeaderInfo();
        renderCategories();
        renderProducts();
        renderCartTableSelector();
        updateTableCountBadge();
        updatePrepBadges();
        if (state.activeView === "prep-queue") renderPrepQueue();
        if (state.activeView === "revenue") renderRevenueDashboard();
        if (state.activeView === "menu-admin") {
          renderAdminProducts();
          renderAdminToppings();
          renderAdminCategories();
        }
        showToast("Dữ liệu vừa được cập nhật từ tab khác");
      }
    });

    // Navigation
    qsa(".nav-btn[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    qsa(".mobile-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view, btn.dataset.mobileTab || "menu"));
    });
    $("mobile-float-bill").addEventListener("click", () => switchView("pos", "cart"));

    // Recent Bills
    $("btn-recent-bills-nav").addEventListener("click", openRecentBillsModal);
    $("btn-recent-bills-cart").addEventListener("click", openRecentBillsModal);
    $("rb-close").addEventListener("click", () => $("recent-bills-modal").classList.add("hidden"));
    $("rb-done-btn").addEventListener("click", () => $("recent-bills-modal").classList.add("hidden"));

    // Auth Modal
    $("auth-close").addEventListener("click", closeAuthModal);
    $("auth-cancel-btn").addEventListener("click", closeAuthModal);
    $("auth-form").addEventListener("submit", handleAuthSubmit);
    $("auth-setup-form").addEventListener("submit", handleAuthSetupSubmit);
    $("btn-admin-logout").addEventListener("click", () => {
      lockAdmin(false);
      showToast("Đã khóa chế độ Quản Trị Viên");
    });

    // Search & Temp filters
    $("search-input").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderProducts();
    });
    qsa(".temp-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedTemp = btn.dataset.temp;
        qsa(".temp-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderProducts();
      });
    });
    $("btn-reset-filters").addEventListener("click", () => {
      state.selectedCategory = "all";
      state.selectedTemp = "all";
      state.searchQuery = "";
      $("search-input").value = "";
      qsa(".temp-pill").forEach((b) => b.classList.toggle("active", b.dataset.temp === "all"));
      renderCategories();
      renderProducts();
    });

    // Order Type & Cancel Edit
    qsa(".ot-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.orderType = btn.dataset.type;
        if (state.orderType !== "dine_in") state.selectedTableId = null;
        qsa(".ot-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderCartTableSelector();
      });
    });
    $("table-number-input").addEventListener("input", (e) => {
      if (state.selectedTableId) {
        const tbl = getTablesList().find((t) => t.id === state.selectedTableId);
        if (!tbl || tbl.name !== e.target.value.trim()) {
          state.selectedTableId = null;
          renderCartTableSelector();
        }
      }
    });
    $("btn-cancel-edit-order").addEventListener("click", () => {
      state.editingFromOrderCode = null;
      renderCart();
    });

    // Visual Table Map Modal
    $("btn-open-table-map").addEventListener("click", openTableMapModal);
    $("btn-open-table-map-cart").addEventListener("click", openTableMapModal);
    $("tm-close").addEventListener("click", () => $("table-map-modal").classList.add("hidden"));
    $("tm-done-btn").addEventListener("click", () => $("table-map-modal").classList.add("hidden"));

    // Barista Prep Queue Events
    qsa(".prep-filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.prepFilter = btn.dataset.prepFilter || "all";
        qsa(".prep-filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderPrepQueue();
      });
    });
    $("btn-toggle-served-tickets").addEventListener("click", () => {
      state.showServedTickets = !state.showServedTickets;
      $("btn-toggle-served-tickets").classList.toggle("btn-primary", state.showServedTickets);
      $("btn-toggle-served-tickets").classList.toggle("btn-outline", !state.showServedTickets);
      renderPrepQueue();
    });
    $("btn-refresh-prep-queue").addEventListener("click", () => {
      if (isCloudReady()) {
        syncFromCloud(false);
        return;
      }
      db = load();
      renderPrepQueue();
      showToast("Đã làm mới danh sách pha chế");
    });

    // Cloud Sync Events (Topbar pill, Manual Sync, Cloud Auth Modal & Admin settings)
    $("sync-status-pill").addEventListener("click", openCloudAuthModal);
    $("btn-cloud-manual-sync").addEventListener("click", () => syncFromCloud(false));

    $("cam-close").addEventListener("click", () => $("cloud-auth-modal").classList.add("hidden"));
    $("cam-cancel-btn").addEventListener("click", () => $("cloud-auth-modal").classList.add("hidden"));
    $("btn-cam-open-settings").addEventListener("click", () => {
      $("cloud-auth-modal").classList.add("hidden");
      switchView("menu-admin");
      if (state.isAdmin) {
        qsa(".subtab").forEach((b) => b.classList.toggle("active", b.dataset.subtab === "shop"));
        qsa(".subtab-pane").forEach((p) => p.classList.toggle("active", p.id === "subtab-shop"));
        setTimeout(() => {
          const card = $("cloud-sync-card");
          if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 120);
      }
    });
    $("btn-cam-sync-now").addEventListener("click", async () => {
      await syncFromCloud(false);
    });
    $("btn-cam-signout").addEventListener("click", async () => {
      await handleCloudSignOut();
      $("cloud-auth-modal").classList.add("hidden");
    });

    $("cloud-auth-modal-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!Cloud) return;
      const email = $("cam-email").value.trim();
      const password = $("cam-password").value;
      const errEl = $("cam-error-msg");
      const btn = $("btn-cam-signin");
      errEl.classList.add("hidden");
      btn.disabled = true;
      btn.textContent = "⏳ Đang đăng nhập...";

      try {
        const res = await Cloud.signIn(email, password);
        if (!res || !res.ok) {
          errEl.textContent = (res && res.message) || "Đăng nhập Cloud thất bại.";
          errEl.classList.remove("hidden");
          return;
        }
        $("cam-password").value = "";
        attachCloudAuthListener();
        updateCloudStatusUI();
        initCloudRealtime();
        $("cloud-auth-modal").classList.add("hidden");
        showToast(`🟢 Đã đăng nhập Cloud (${email})`);
        await syncFromCloud(true);
      } finally {
        btn.disabled = false;
        btn.textContent = "🔑 Đăng nhập Cloud";
      }
    });

    $("cloud-auth-form-admin").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!Cloud) return;
      const email = $("cloud-auth-email").value.trim();
      const password = $("cloud-auth-password").value;
      const msgEl = $("cloud-auth-msg");
      const btn = $("btn-cloud-signin-admin");
      msgEl.className = "cloud-test-result";
      msgEl.textContent = "⏳ Đang đăng nhập Supabase Auth...";
      msgEl.classList.remove("hidden");
      btn.disabled = true;

      try {
        const res = await Cloud.signIn(email, password);
        if (!res || !res.ok) {
          msgEl.className = "cloud-test-result err";
          msgEl.textContent = `❌ ${(res && res.message) || "Đăng nhập thất bại."}`;
          return;
        }
        $("cloud-auth-password").value = "";
        msgEl.className = "cloud-test-result ok";
        msgEl.textContent = `✅ Đã đăng nhập: ${email}`;
        attachCloudAuthListener();
        updateCloudStatusUI();
        initCloudRealtime();
        showToast("🟢 Đã bật đồng bộ 2 chiều Supabase Realtime!");
        await syncFromCloud(true);
      } finally {
        btn.disabled = false;
      }
    });

    $("btn-cloud-signout-admin").addEventListener("click", async () => {
      await handleCloudSignOut();
      const msgEl = $("cloud-auth-msg");
      if (msgEl) {
        msgEl.className = "cloud-test-result ok";
        msgEl.textContent = "Đã đăng xuất tài khoản Supabase Auth.";
        msgEl.classList.remove("hidden");
      }
    });

    $("btn-cloud-test").addEventListener("click", async () => {
      const resEl = $("cloud-test-result");
      if (!Cloud) return;
      const url = $("cloud-supabase-url").value.trim();
      const key = $("cloud-supabase-key").value.trim();
      resEl.className = "cloud-test-result";
      resEl.textContent = "⏳ Đang kiểm tra kết nối Supabase...";
      resEl.classList.remove("hidden");

      const result = await Cloud.testConnection(url, key);
      if (result.ok) {
        resEl.className = "cloud-test-result ok";
        resEl.textContent = `✅ Kết nối thành công! (${result.latencyMs || 0}ms) ${result.message || ""}`;
      } else {
        resEl.className = "cloud-test-result err";
        resEl.textContent = `❌ ${result.message || "Không thể kết nối tới Supabase."}`;
      }
    });

    $("btn-cloud-save").addEventListener("click", async () => {
      if (!Cloud) return;
      const url = $("cloud-supabase-url").value.trim();
      const key = $("cloud-supabase-key").value.trim();
      const res = Cloud.saveConfig(url, key);
      const resEl = $("cloud-test-result");
      if (!res.ok) {
        resEl.className = "cloud-test-result err";
        resEl.textContent = `❌ ${res.message || "URL hoặc Anon Key không hợp lệ."}`;
        resEl.classList.remove("hidden");
        return;
      }
      resEl.className = "cloud-test-result ok";
      resEl.textContent = "☁️ Đã lưu cấu hình! Hãy đăng nhập tài khoản Supabase Auth bên dưới để đồng bộ Realtime.";
      resEl.classList.remove("hidden");
      await bootstrapCloudSession();
      showToast("Đã lưu cấu hình Supabase Cloud!");
    });

    $("btn-cloud-local").addEventListener("click", () => {
      if (!Cloud) return;
      Cloud.clearConfig();
      $("cloud-supabase-url").value = "";
      $("cloud-supabase-key").value = "";
      const resEl = $("cloud-test-result");
      resEl.className = "cloud-test-result ok";
      resEl.textContent = "💾 Đã chuyển về chế độ cục bộ (LocalStorage).";
      resEl.classList.remove("hidden");
      if ($("cloud-auth-msg")) $("cloud-auth-msg").classList.add("hidden");
      updateCloudStatusUI();
      initCloudRealtime();
      showToast("Đã chuyển về chế độ cục bộ");
    });

    // Drink Modal Options
    $("dm-close").addEventListener("click", () => $("drink-modal").classList.add("hidden"));
    qsa("#dm-ice-options .opt-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.dmIce = btn.dataset.ice;
        qsa("#dm-ice-options .opt-pill").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    qsa("#dm-sugar-options .opt-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.dmSugar = btn.dataset.sugar;
        qsa("#dm-sugar-options .opt-pill").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    $("dm-qty-minus").addEventListener("click", () => {
      if (state.dmQty > 1) {
        state.dmQty--;
        $("dm-qty-val").textContent = state.dmQty;
        updateDrinkModalPrice();
      }
    });
    $("dm-qty-plus").addEventListener("click", () => {
      state.dmQty++;
      $("dm-qty-val").textContent = state.dmQty;
      updateDrinkModalPrice();
    });
    $("dm-add-to-cart").addEventListener("click", addDrinkModalToCart);

    // Cart Actions
    $("btn-clear-cart").addEventListener("click", () => {
      if (state.cart.length === 0) return;
      state.cart = [];
      state.promoCode = null;
      state.editingFromOrderCode = null;
      $("promo-input").value = "";
      renderCart();
    });
    $("btn-apply-promo").addEventListener("click", () => {
      const code = $("promo-input").value.trim().toUpperCase();
      if (!code) {
        state.promoCode = null;
        renderCart();
        return;
      }
      const promo = db.Settings.promoCodes[code];
      if (promo && promo.active !== false) {
        state.promoCode = code;
        renderCart();
        showToast("Đã áp dụng mã: " + promo.label);
      } else {
        showToast("Mã giảm giá không hợp lệ hoặc đã hết hạn");
      }
    });
    qsa(".pay-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.paymentMethod = btn.dataset.method;
        qsa(".pay-pill").forEach((b) => b.classList.toggle("active", b === btn));
        $("cash-calc-box").classList.toggle("hidden", state.paymentMethod !== "cash");
      });
    });

    $("cash-received-input").addEventListener("input", updateCashChangeDisplay);
    qsa(".qc-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const { total } = computeBillTotals();
        if (btn.dataset.exact) $("cash-received-input").value = total;
        else $("cash-received-input").value = (Number($("cash-received-input").value) || 0) + Number(btn.dataset.add);
        updateCashChangeDisplay();
      });
    });

    // 2-step Preview & Print (with or without printing)
    $("btn-preview-checkout").addEventListener("click", openPreviewBeforeCheckout);
    $("receipt-close").addEventListener("click", () => $("receipt-modal").classList.add("hidden"));
    $("rc-back-edit-btn").addEventListener("click", () => $("receipt-modal").classList.add("hidden"));
    $("rc-confirm-no-print-btn").addEventListener("click", () => confirmSaveOrder(false));
    $("rc-confirm-save-print-btn").addEventListener("click", () => confirmSaveOrder(true));
    $("rc-print-btn").addEventListener("click", () => window.print());
    $("rc-reopen-edit-btn").addEventListener("click", () => {
      if (state.currentReceiptOrderId) reopenOrderForEdit(state.currentReceiptOrderId);
    });

    // Revenue Date & Export
    $("revenue-date-picker").addEventListener("change", renderRevenueDashboard);
    $("btn-export-csv").addEventListener("click", exportDayOrdersCSV);

    // Admin Subtabs
    qsa(".subtab").forEach((btn) => {
      btn.addEventListener("click", () => {
        qsa(".subtab").forEach((b) => b.classList.toggle("active", b === btn));
        qsa(".subtab-pane").forEach((p) => p.classList.toggle("active", p.id === "subtab-" + btn.dataset.subtab));
      });
    });

    // Product Form Modal
    $("btn-add-product").addEventListener("click", () => openProductFormModal(null));
    $("pf-close").addEventListener("click", () => $("product-form-modal").classList.add("hidden"));
    $("pf-cancel").addEventListener("click", () => $("product-form-modal").classList.add("hidden"));
    $("product-form").addEventListener("submit", handleProductFormSubmit);
    $("pf-img-file").addEventListener("change", (e) => handleImageUpload(e.target.files[0]));
    $("pf-img-url").addEventListener("input", (e) => {
      if (e.target.value.trim()) $("pf-img-preview").src = e.target.value.trim();
    });

    $("em-close").addEventListener("click", () => $("entity-modal").classList.add("hidden"));

    $("btn-add-topping").addEventListener("click", () => {
      openEntityModal({
        title: "Thêm Topping mới",
        fields: [
          { name: "name", label: "Tên Topping *", type: "text", required: true, placeholder: "Ví dụ: Kem Cheese" },
          { name: "price", label: "Giá cộng thêm (VNĐ) *", type: "number", required: true, value: 10000 }
        ],
        onSubmit: (vals) => {
          db.Toppings.push({ id: "top_" + Date.now(), name: vals.name.trim(), price: Math.max(0, Math.round(Number(vals.price) || 0)), isAvailable: true });
          persistDB();
          renderAdminToppings();
          showToast("Đã thêm topping mới");
        }
      });
    });

    $("btn-add-category").addEventListener("click", () => {
      openEntityModal({
        title: "Thêm Danh mục mới",
        fields: [
          { name: "name", label: "Tên Danh mục *", type: "text", required: true, placeholder: "Ví dụ: Nước ép" },
          { name: "icon", label: "Icon (emoji)", type: "text", value: "🥤" }
        ],
        onSubmit: (vals) => {
          db.Categories.push({ id: "cat_" + Date.now(), name: vals.name.trim(), icon: (vals.icon || "🥤").trim(), sortOrder: db.Categories.length + 1 });
          persistDB();
          renderAdminCategories();
          renderCategories();
          showToast("Đã thêm danh mục mới");
        }
      });
    });

    $("size-prices-form").addEventListener("submit", (e) => {
      e.preventDefault();
      db.Settings.sizePrices = {
        S: Math.max(0, Math.round(Number($("size-s-extra").value) || 0)),
        M: Math.max(0, Math.round(Number($("size-m-extra").value) || 0)),
        L: Math.max(0, Math.round(Number($("size-l-extra").value) || 0))
      };
      persistDB();
      showToast("Đã lưu cấu hình giá Size!");
    });

    $("btn-add-promo").addEventListener("click", () => {
      openEntityModal({
        title: "Thêm Mã giảm giá",
        fields: [
          { name: "code", label: "Mã (viết liền không dấu) *", type: "text", required: true, placeholder: "VD: KHACHQUEN" },
          {
            name: "type",
            label: "Loại giảm",
            type: "select",
            options: [
              { value: "percent", label: "Giảm theo %" },
              { value: "fixed", label: "Giảm số tiền cố định (VNĐ)" }
            ]
          },
          { name: "value", label: "Giá trị (% hoặc VNĐ) *", type: "number", required: true, value: 10 }
        ],
        onSubmit: (vals) => {
          const code = vals.code.trim().toUpperCase();
          if (!code) return;
          const val = Math.max(1, Math.round(Number(vals.value) || 0));
          const label = vals.type === "percent" ? `Giảm ${val}%` : `Giảm ${formatVND(val)}`;
          db.Settings.promoCodes[code] = { type: vals.type, value: val, label, active: true };
          persistDB();
          renderAdminPricingAndPromos();
          showToast(`Đã thêm mã ${code}`);
        }
      });
    });

    $("btn-change-admin-pass").addEventListener("click", () => {
      openEntityModal({
        title: "Đổi mật khẩu Admin",
        fields: [
          { name: "current", label: "Mật khẩu hiện tại *", type: "password", required: true },
          { name: "next1", label: "Mật khẩu mới (tối thiểu 6 ký tự) *", type: "password", required: true },
          { name: "next2", label: "Nhập lại mật khẩu mới *", type: "password", required: true }
        ],
        onSubmit: async (vals) => {
          const adminUser = db.Users.find((u) => u.role === "admin");
          if ((await hashPassword(vals.current)) !== adminUser.passwordHash) {
            alert("Mật khẩu hiện tại không đúng!");
            return;
          }
          if (vals.next1.length < 6) {
            alert("Mật khẩu mới phải có ít nhất 6 ký tự.");
            return;
          }
          if (vals.next1 !== vals.next2) {
            alert("Hai mật khẩu mới không khớp!");
            return;
          }
          adminUser.passwordHash = await hashPassword(vals.next1);
          persistDB();
          showToast("Đã đổi mật khẩu Admin thành công!");
        }
      });
    });

    $("shop-settings-form").addEventListener("submit", (e) => {
      e.preventDefault();
      db.Settings.shopName = $("setting-shop-name").value.trim() || "An Nhiên Coffee";
      db.Settings.shopPhone = $("setting-shop-phone").value.trim();
      db.Settings.shopSubtitle = $("setting-shop-subtitle").value.trim();
      db.Settings.shopAddress = $("setting-shop-address").value.trim();
      db.Settings.shopFooter = $("setting-shop-footer").value.trim();
      db.Settings.shifts = {
        morning: { start: $("shift-morning-start").value, end: $("shift-morning-end").value },
        afternoon: { start: $("shift-afternoon-start").value, end: $("shift-afternoon-end").value },
        evening: { start: $("shift-evening-start").value, end: $("shift-evening-end").value }
      };
      persistDB();
      updateHeaderInfo();
      showToast("Đã lưu cài đặt quán & giờ buổi!");
    });

    $("btn-backup-json").addEventListener("click", handleBackupJSON);
    $("input-restore-json").addEventListener("change", (e) => handleRestoreJSON(e.target.files[0]));
    $("btn-seed-demo").addEventListener("click", () => {
      showSaasConfirm({
        title: "Nạp dữ liệu mẫu",
        icon: "🧪",
        message: "Thêm các đơn hàng mẫu vào hệ thống để xem thử biểu đồ doanh thu tuần và tháng?",
        confirmText: "Nạp dữ liệu mẫu",
        onConfirm: () => {
          seedDemoOrders(db);
          updateHeaderInfo();
          updateTableCountBadge();
          updatePrepBadges();
          showToast("Đã nạp dữ liệu mẫu!");
        }
      });
    });

    $("btn-clear-orders").addEventListener("click", () => {
      openAuthModal(() => {
        showSaasConfirm({
          title: "Xóa toàn bộ đơn hàng",
          icon: "🗑️",
          danger: true,
          message: "Hành động này sẽ xóa sạch lịch sử đơn hàng và nhật ký doanh thu. Thực đơn món vẫn được giữ nguyên.",
          confirmText: "Xóa đơn hàng",
          onConfirm: () => {
            db.Orders = [];
            db.Order_Details = [];
            db.Payments = [];
            db.Audit_Log = [];
            db.dailySeq = {};
            getTablesList().forEach((t) => {
              t.status = "empty";
              t.activeOrderId = null;
            });
            persistDB();
            updateHeaderInfo();
            renderCartTableSelector();
            updateTableCountBadge();
            updatePrepBadges();
            showToast("Đã xóa toàn bộ đơn hàng");
          }
        });
      });
    });

    $("btn-reset-all-data").addEventListener("click", () => {
      openAuthModal(() => {
        showSaasConfirm({
          title: "Khôi phục mặc định toàn bộ",
          icon: "🔄",
          danger: true,
          message: "Toàn bộ thực đơn, cài đặt, mật khẩu Admin và đơn hàng hiện tại sẽ bị xóa về trạng thái ban đầu!",
          confirmText: "Khôi phục mặc định",
          onConfirm: () => {
            db = resetAll();
            state.cart = [];
            state.selectedTableId = null;
            persistDB();
            renderCartTableSelector();
            updateTableCountBadge();
            updatePrepBadges();
            showLoginScreen();
            showToast("Đã khôi phục mặc định toàn bộ");
          }
        });
      });
    });

    window.addEventListener("resize", () => {
      if (state.activeView === "revenue") {
        renderWeeklyChart();
        renderMonthlyChart();
      }
    });
  }

  function init() {
    updateHeaderInfo();
    renderCategories();
    renderProducts();
    renderCart();
    renderCartTableSelector();
    updateTableCountBadge();
    updatePrepBadges();
    updateCloudStatusUI();
    bindEvents();
    bootstrapCloudSession();
    setInterval(updateHeaderInfo, 60000);

    if (restoreSession()) {
      enterAppShell();
    } else {
      showLoginScreen();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
