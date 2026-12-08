/**
 * CoffeeDB - Client-side Database Layer (localStorage + JSON Backup/Restore)
 * Implements the 7 core tables:
 * 1. Users
 * 2. Categories
 * 3. Products
 * 4. Toppings
 * 5. Orders
 * 6. Order_Details
 * 7. Payments
 * + Audit_Log & Settings
 */
(function (global) {
  const DB_KEY = "annhien_coffee_db_v2";

  function makeDrinkSvg(bg1, bg2, cupColor, liquidColor, foamColor, label, isIced) {
    const iceCubes = isIced
      ? `<rect x="82" y="72" width="14" height="14" rx="3" fill="#ffffff" fill-opacity="0.55" transform="rotate(-12 89 79)"/>
         <rect x="102" y="68" width="14" height="14" rx="3" fill="#ffffff" fill-opacity="0.55" transform="rotate(15 109 75)"/>`
      : `<path d="M84 48 Q80 38 86 30" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none" opacity="0.65"/>
         <path d="M100 45 Q96 35 102 27" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none" opacity="0.65"/>
         <path d="M116 48 Q112 38 118 30" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none" opacity="0.65"/>`;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect width="200" height="150" fill="url(#g)"/>
      <circle cx="100" cy="82" r="52" fill="#ffffff" fill-opacity="0.18"/>
      ${iceCubes}
      <path d="M68 62 L132 62 L123 122 C122 128 117 132 111 132 L89 132 C83 132 78 128 77 122 Z" fill="${cupColor}"/>
      <path d="M72 68 L128 68 L120 119 C119 124 115 127 110 127 L90 127 C85 127 81 124 80 119 Z" fill="${liquidColor}"/>
      <ellipse cx="100" cy="68" rx="28" ry="6" fill="${foamColor}"/>
      <path d="M130 74 C144 74 144 102 126 104" stroke="${cupColor}" stroke-width="7" fill="none" stroke-linecap="round"/>
      <text x="100" y="144" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#ffffff" opacity="0.88">${label}</text>
    </svg>`;
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }

  async function hashPassword(str) {
    try {
      if (global.crypto && global.crypto.subtle) {
        const data = new TextEncoder().encode("annhien_salt_2026:" + str);
        const hashBuf = await global.crypto.subtle.digest("SHA-256", data);
        return Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      }
    } catch (_) {
      // Fallback below
    }
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }

  function parseTimeToMins(hhmm) {
    const [h, m] = String(hhmm || "00:00").split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function getShiftFromDate(dateObj, settings) {
    const shifts = (settings && settings.shifts) || {
      morning: { start: "07:00", end: "12:00" },
      afternoon: { start: "13:00", end: "17:00" },
      evening: { start: "17:30", end: "22:30" }
    };
    const mins = dateObj.getHours() * 60 + dateObj.getMinutes();

    for (const key of ["morning", "afternoon", "evening"]) {
      const s = shifts[key];
      if (!s) continue;
      const startM = parseTimeToMins(s.start);
      const endM = parseTimeToMins(s.end);
      if (mins >= startM && mins <= endM) return key;
    }
    return "other";
  }

  function getSessionName(shiftKey) {
    const map = {
      morning: "Buổi sáng",
      afternoon: "Buổi chiều",
      evening: "Buổi tối",
      other: "Ngoài giờ ca"
    };
    return map[shiftKey] || "Ngoài giờ ca";
  }

  function formatVND(amount) {
    const n = Math.round(Number(amount) || 0);
    return n.toLocaleString("vi-VN") + "đ";
  }

  function dateToYMD(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  const DEFAULT_PRODUCT_IMAGES = {
    prod_1: "assets/images/ca-phe-sua-da.jpg",
    prod_2: "assets/images/ca-phe-den.jpg",
    prod_3: "assets/images/bac-xiu.jpg",
    prod_4: "assets/images/cappuccino.jpg",
    prod_5: "assets/images/mocha.jpg",
    prod_6: "assets/images/tra-dao.jpg",
    prod_7: "assets/images/tra-vai.jpg",
    prod_8: "assets/images/matcha-latte.jpg",
    prod_9: "assets/images/caramel-da-xay.jpg"
  };

  function createInitialData() {
    const categories = [
      { id: "cat_coffee", name: "Cà Phê", icon: "☕", sortOrder: 1 },
      { id: "cat_latte", name: "Latte & Mocha", icon: "🥛", sortOrder: 2 },
      { id: "cat_tea", name: "Trà Trái Cây", icon: "🍑", sortOrder: 3 },
      { id: "cat_milktea", name: "Trà Sữa & Matcha", icon: "🧋", sortOrder: 4 },
      { id: "cat_iceblend", name: "Đá Xay", icon: "🧊", sortOrder: 5 }
    ];

    const products = [
      {
        id: "prod_1",
        categoryId: "cat_coffee",
        name: "Cà Phê Sữa Đá",
        description: "Cà phê phin đậm đà kết hợp sữa đặc béo ngậy truyền thống.",
        basePrice: 29000,
        tempOptions: ["iced", "hot"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_1
      },
      {
        id: "prod_2",
        categoryId: "cat_coffee",
        name: "Cà Phê Đen",
        description: "Hương vị Robusta nguyên chất rang mộc, thơm nồng hậu ngọt.",
        basePrice: 25000,
        tempOptions: ["iced", "hot"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_2
      },
      {
        id: "prod_3",
        categoryId: "cat_coffee",
        name: "Bạc Xỉu",
        description: "Nhiều sữa tươi và sữa đặc, thoảng hương cà phê nhẹ nhàng.",
        basePrice: 32000,
        tempOptions: ["iced", "hot"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_3
      },
      {
        id: "prod_4",
        categoryId: "cat_latte",
        name: "Cappuccino",
        description: "Cân bằng hoàn hảo giữa Espresso, sữa nóng và lớp bọt mịn.",
        basePrice: 45000,
        tempOptions: ["hot", "iced"],
        defaultTemp: "hot",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_4
      },
      {
        id: "prod_5",
        categoryId: "cat_latte",
        name: "Mocha Socola",
        description: "Espresso quyện cùng sốt socola Bỉ và sữa tươi đánh bọt.",
        basePrice: 49000,
        tempOptions: ["hot", "iced"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_5
      },
      {
        id: "prod_6",
        categoryId: "cat_tea",
        name: "Trà Đào Cam Sả",
        description: "Trà đen ủ lạnh thanh mát cùng đào miếng giòn và hương sả.",
        basePrice: 42000,
        tempOptions: ["iced"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_6
      },
      {
        id: "prod_7",
        categoryId: "cat_tea",
        name: "Trà Vải Hoa Hồng",
        description: "Vị trà ô long thanh khiết hòa cùng vải thiều ngọt dịu.",
        basePrice: 42000,
        tempOptions: ["iced"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_7
      },
      {
        id: "prod_8",
        categoryId: "cat_milktea",
        name: "Matcha Latte",
        description: "Bột trà xanh Uji Nhật Bản thượng hạng cùng sữa tươi thanh béo.",
        basePrice: 45000,
        tempOptions: ["iced", "hot"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_8
      },
      {
        id: "prod_9",
        categoryId: "cat_iceblend",
        name: "Caramel Đá Xay",
        description: "Cà phê đá xay mát lạnh phủ kem tươi và sốt caramel.",
        basePrice: 52000,
        tempOptions: ["iced"],
        defaultTemp: "iced",
        isAvailable: true,
        image: DEFAULT_PRODUCT_IMAGES.prod_9
      }
    ];

    const toppings = [
      { id: "top_1", name: "Trân châu trắng", price: 8000, isAvailable: true },
      { id: "top_2", name: "Trân châu đường đen", price: 10000, isAvailable: true },
      { id: "top_3", name: "Kem Cheese (Macchiato)", price: 12000, isAvailable: true },
      { id: "top_4", name: "Thạch cà phê", price: 7000, isAvailable: true },
      { id: "top_5", name: "Thêm Shot Espresso", price: 12000, isAvailable: true },
      { id: "top_6", name: "Đào miếng thêm", price: 10000, isAvailable: true }
    ];

    const users = [
      {
        id: "user_admin",
        username: "admin",
        fullName: "Quản Trị Viên",
        role: "admin",
        passwordHash: "",
        needsPasswordSetup: true
      },
      {
        id: "user_staff",
        username: "thungan",
        fullName: "Thu Ngân",
        role: "staff",
        passwordHash: ""
      }
    ];

    const settings = {
      shopName: "An Nhiên Coffee",
      shopSubtitle: "Hệ Thống Order & Quản Trị Quán Cà Phê",
      shopAddress: "123 Nguyễn Huệ, Q.1, TP.HCM",
      shopPhone: "0909 123 456",
      shopFooter: "Cảm ơn quý khách & hẹn gặp lại!",
      sizePrices: { S: 0, M: 5000, L: 10000 },
      shifts: {
        morning: { start: "07:00", end: "12:00" },
        afternoon: { start: "13:00", end: "17:00" },
        evening: { start: "17:30", end: "22:30" }
      },
      promoCodes: {
        GIAM10: { type: "percent", value: 10, label: "Giảm 10%", active: true },
        FREE5K: { type: "fixed", value: 5000, label: "Giảm 5.000đ", active: true }
      }
    };

    return {
      Users: users,
      Categories: categories,
      Products: products,
      Toppings: toppings,
      Orders: [],
      Order_Details: [],
      Payments: [],
      Audit_Log: [],
      Settings: settings,
      dailySeq: {}
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (!raw) {
        const init = createInitialData();
        save(init);
        return init;
      }
      const parsed = JSON.parse(raw);
      if (!parsed.Audit_Log) parsed.Audit_Log = [];
      if (!parsed.dailySeq) parsed.dailySeq = {};
      if (!parsed.Settings.shopSubtitle) {
        parsed.Settings.shopSubtitle = "Hệ Thống Order & Quản Trị Quán Cà Phê";
      }
      if (!parsed.Settings.sizePrices) parsed.Settings.sizePrices = { S: 0, M: 5000, L: 10000 };
      if (!parsed.Settings.shifts) {
        parsed.Settings.shifts = {
          morning: { start: "07:00", end: "12:00" },
          afternoon: { start: "13:00", end: "17:00" },
          evening: { start: "17:30", end: "22:30" }
        };
      }
      // Auto-upgrade old SVG placeholder images to new studio photos while preserving custom uploads
      if (Array.isArray(parsed.Products)) {
        let upgraded = false;
        parsed.Products.forEach((p) => {
          if (DEFAULT_PRODUCT_IMAGES[p.id] && (!p.image || p.image.startsWith("data:image/svg+xml"))) {
            p.image = DEFAULT_PRODUCT_IMAGES[p.id];
            upgraded = true;
          }
        });
        if (upgraded) save(parsed);
      }
      return parsed;
    } catch (e) {
      const init = createInitialData();
      save(init);
      return init;
    }
  }

  function save(db) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
      return { ok: true };
    } catch (e) {
      const isQuota =
        e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014);
      return {
        ok: false,
        error: isQuota ? "QUOTA_EXCEEDED" : "SAVE_FAILED",
        message: isQuota
          ? "Bộ nhớ trình duyệt đã đầy (thường do ảnh upload quá nặng). Vui lòng sao lưu JSON và xóa bớt ảnh/đơn cũ."
          : "Không thể lưu dữ liệu vào trình duyệt."
      };
    }
  }

  function getNextOrderCode(db, dateObj) {
    const ymd = dateToYMD(dateObj);
    const compact = ymd.replace(/-/g, "");
    const next = (db.dailySeq[ymd] || 0) + 1;
    db.dailySeq[ymd] = next;
    return `HD-${compact}-${String(next).padStart(3, "0")}`;
  }

  const OrdersRepo = {
    create(db, payload) {
      const now = new Date();
      const orderId = "ord_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
      const orderCode = getNextOrderCode(db, now);

      const order = {
        id: orderId,
        orderCode,
        userId: payload.userId || "user_staff",
        staffName: payload.staffName || "Thu ngân",
        orderType: payload.orderType || "dine_in",
        tableNumber: payload.tableNumber || "",
        createdAt: now.toISOString(),
        subtotal: payload.subtotal,
        discount: payload.discount,
        total: payload.total,
        status: "completed",
        voidReason: ""
      };
      db.Orders.push(order);

      const details = payload.items.map((item, idx) => {
        const d = {
          id: `od_${Date.now()}_${idx}`,
          orderId,
          productId: item.productId,
          productName: item.productName,
          unitPrice: item.unitPrice,
          temp: item.temp,
          size: item.size,
          iceOption: item.iceOption,
          sugarOption: item.sugarOption,
          toppings: item.toppings,
          toppingsPrice: item.toppingsPrice,
          note: item.note || "",
          quantity: item.quantity,
          lineTotal: item.unitPrice * item.quantity
        };
        db.Order_Details.push(d);
        return d;
      });

      const payment = {
        id: "pay_" + Date.now(),
        orderId,
        method: payload.paymentMethod || "cash",
        amountPaid: payload.cashReceived > 0 ? payload.cashReceived : payload.total,
        changeAmount: payload.changeAmount || 0,
        paidAt: now.toISOString(),
        status: "paid"
      };
      db.Payments.push(payment);

      const res = save(db);
      return { res, order, details, payment };
    },

    voidOrder(db, orderId, reason, actorName) {
      const order = db.Orders.find((o) => o.id === orderId);
      if (!order || order.status === "voided") return { ok: false };
      order.status = "voided";
      order.voidReason = reason || "Hủy theo yêu cầu";
      db.Audit_Log.push({
        id: "log_" + Date.now(),
        action: "VOID_ORDER",
        targetId: order.orderCode,
        actor: actorName || "Quản Trị Viên",
        reason: order.voidReason,
        createdAt: new Date().toISOString()
      });
      return save(db);
    }
  };

  function seedDemoOrders(db) {
    const now = new Date();
    const prods = db.Products;
    if (!prods.length) return;

    function addDemo(dateObj, prod, qty, method) {
      const orderId = "ord_demo_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
      const orderCode = getNextOrderCode(db, dateObj);
      const total = prod.basePrice * qty;
      db.Orders.push({
        id: orderId,
        orderCode,
        userId: "user_staff",
        staffName: "Thu ngân",
        orderType: "dine_in",
        tableNumber: "B" + ((qty % 5) + 1),
        createdAt: dateObj.toISOString(),
        subtotal: total,
        discount: 0,
        total,
        status: "completed",
        isDemo: true
      });
      db.Order_Details.push({
        id: "od_demo_" + orderId,
        orderId,
        productId: prod.id,
        productName: prod.name,
        unitPrice: prod.basePrice,
        temp: prod.defaultTemp || "iced",
        size: "S",
        iceOption: prod.defaultTemp === "hot" ? "Nóng" : "Đá chung",
        sugarOption: "100%",
        toppings: [],
        toppingsPrice: 0,
        note: "",
        quantity: qty,
        lineTotal: total
      });
      db.Payments.push({
        id: "pay_demo_" + orderId,
        orderId,
        method,
        amountPaid: total,
        changeAmount: 0,
        paidAt: dateObj.toISOString(),
        status: "paid"
      });
    }

    addDemo(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 15, 0), prods[0], 2, "cash");
    addDemo(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, 20, 0), prods[3 % prods.length], 1, "transfer");

    for (let d = 1; d <= 6; d++) {
      addDemo(new Date(now.getFullYear(), now.getMonth(), now.getDate() - d, 10, 0, 0), prods[d % prods.length], 2 + (d % 3), "cash");
      addDemo(new Date(now.getFullYear(), now.getMonth(), now.getDate() - d, 19, 30, 0), prods[(d + 2) % prods.length], 3, "transfer");
    }

    for (let m = 0; m < now.getMonth(); m++) {
      addDemo(new Date(now.getFullYear(), m, 15, 14, 0, 0), prods[m % prods.length], 10 + m * 2, "cash");
    }

    return save(db);
  }

  function resetAll() {
    const fresh = createInitialData();
    save(fresh);
    return fresh;
  }

  global.CoffeeDB = {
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
    Orders: OrdersRepo
  };
})(window);
