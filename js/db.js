/**
 * CoffeeDB - Client-side Database Layer (localStorage + JSON Backup/Restore)
 * Menu chính thức: Gió Cao Nguyên Coffee & Tea (11 danh mục, 50 món)
 */
(function (global) {
  const DB_KEY = "annhien_coffee_db_v2";
  const MENU_VERSION = 6;
  const PREP_STATUSES = ["pending", "preparing", "ready", "served"];

  function buildDefaultTables() {
    const tables = [];
    for (let i = 1; i <= 12; i++) {
      tables.push({
        id: "tbl_" + i,
        name: "Bàn " + i,
        status: "empty",
        activeOrderId: null
      });
    }
    return tables;
  }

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

  function buildOfficialCategories() {
    return [
      { id: "cat_coffee", name: "Cà Phê", icon: "☕", sortOrder: 1 },
      { id: "cat_cacao", name: "Cacao", icon: "🍫", sortOrder: 2 },
      { id: "cat_yogurt", name: "Sữa Chua", icon: "🥣", sortOrder: 3 },
      { id: "cat_soda", name: "Soda", icon: "🫧", sortOrder: 4 },
      { id: "cat_milktea", name: "Trà Sữa", icon: "🧋", sortOrder: 5 },
      { id: "cat_fruittea", name: "Trà Trái Cây", icon: "🍑", sortOrder: 6 },
      { id: "cat_matcha", name: "Matcha", icon: "🍵", sortOrder: 7 },
      { id: "cat_juice", name: "Nước Ép", icon: "🍊", sortOrder: 8 },
      { id: "cat_softdrink", name: "Nước Ngọt", icon: "🥤", sortOrder: 9 },
      { id: "cat_hottea", name: "Trà Nóng", icon: "🫖", sortOrder: 10 },
      { id: "cat_snack", name: "Nhóp Nhép", icon: "🍿", sortOrder: 11 }
    ];
  }

  function buildOfficialProducts() {
    const IMG = {
      cfSua: "assets/images/ca-phe-sua-da.jpg",
      cfDen: "assets/images/ca-phe-den.jpg",
      bacXiu: "assets/images/bac-xiu.jpg",
      cappu: "assets/images/cappuccino.jpg",
      mocha: "assets/images/mocha.jpg",
      traDao: "assets/images/tra-dao.jpg",
      traVai: "assets/images/tra-vai.jpg",
      matcha: "assets/images/matcha-latte.jpg",
      caramel: "assets/images/caramel-da-xay.jpg",
      suaChua: "assets/images/sua-chua.jpg",
      soda: "assets/images/soda.jpg",
      traSua: "assets/images/tra-sua.jpg",
      nuocEp: "assets/images/nuoc-ep.jpg",
      traNong: "assets/images/tra-nong.jpg",
      nhopNhep: "assets/images/nhop-nhep.jpg"
    };

    const p = (id, categoryId, name, basePrice, description, tempOptions, image, isSnack = false) => ({
      id,
      categoryId,
      name,
      description,
      basePrice,
      tempOptions,
      defaultTemp: tempOptions[0] || "none",
      isSnack,
      isAvailable: true,
      image
    });

    return [
      // 1. CÀ PHÊ
      p("gcn_cf_1", "cat_coffee", "Cà Phê Đen / Sữa Pha Phin", 18000, "Cà phê phin truyền thống đậm vị cao nguyên.", ["iced", "hot"], IMG.cfDen),
      p("gcn_cf_2", "cat_coffee", "Cà Phê Đen / Sữa Pha Máy", 20000, "Espresso pha máy thơm nồng, lớp crema sánh mịn.", ["iced", "hot"], IMG.cfSua),
      p("gcn_cf_3", "cat_coffee", "Cà Phê Sữa Đá Sài Gòn", 22000, "Cà phê đậm đà hòa quyện sữa đặc béo ngọt chuẩn vị Sài Gòn.", ["iced"], IMG.cfSua),
      p("gcn_cf_4", "cat_coffee", "Bạc Xỉu Nóng / Đá", 25000, "Sữa tươi thơm béo cùng hương cà phê dịu nhẹ.", ["iced", "hot"], IMG.bacXiu),
      p("gcn_cf_5", "cat_coffee", "Cà Phê Kem Muối", 30000, "Cà phê đậm vị phủ lớp kem muối béo mặn hài hòa.", ["iced", "hot"], IMG.caramel),
      p("gcn_cf_6", "cat_coffee", "Cà Phê Kem Trứng", 30000, "Cà phê thơm nồng kết hợp lớp kem trứng đánh bông béo ngậy.", ["hot", "iced"], IMG.cappu),

      // 2. CACAO
      p("gcn_cc_1", "cat_cacao", "Cacao Nóng / Đá", 28000, "Bột cacao nguyên chất thơm đắng nhẹ, ngọt dịu.", ["iced", "hot"], IMG.mocha),
      p("gcn_cc_2", "cat_cacao", "Cacao Kem Trứng", 32000, "Cacao đậm đà phủ lớp kem trứng mềm mịn béo thơm.", ["hot", "iced"], IMG.mocha),

      // 3. SỮA CHUA
      p("gcn_sc_1", "cat_yogurt", "Sữa Chua Đá", 25000, "Sữa chua nhà làm mát lạnh, chua ngọt thanh dịu.", ["iced"], IMG.suaChua),
      p("gcn_sc_2", "cat_yogurt", "Sữa Chua Hạt Đắt", 35000, "Sữa chua mát lạnh ăn kèm hạt đác rim giòn sần sật.", ["iced"], IMG.suaChua),
      p("gcn_sc_3", "cat_yogurt", "Sữa Chua Xoài", 30000, "Sữa chua quyện mứt xoài chín thơm ngọt nhiệt đới.", ["iced"], IMG.suaChua),
      p("gcn_sc_4", "cat_yogurt", "Sữa Chua Dâu", 30000, "Sữa chua sánh mịn hòa cùng sốt dâu tây chua ngọt.", ["iced"], IMG.suaChua),
      p("gcn_sc_5", "cat_yogurt", "Sữa Chua Việt Quất", 32000, "Sữa chua kết hợp mứt việt quất thơm lừng đẹp da.", ["iced"], IMG.suaChua),
      p("gcn_sc_6", "cat_yogurt", "Sữa Chua Chanh Dây", 30000, "Sữa chua mát lạnh cùng chanh dây tươi chua thanh.", ["iced"], IMG.suaChua),

      // 4. SODA
      p("gcn_sd_1", "cat_soda", "Soda Blue", 30000, "Soda tươi sảng khoái cùng syrup Blue Curacao mát lạnh.", ["iced"], IMG.soda),
      p("gcn_sd_2", "cat_soda", "Soda Việt Quất", 30000, "Soda có ga bùng nổ vị việt quất thơm mát.", ["iced"], IMG.soda),
      p("gcn_sd_3", "cat_soda", "Soda Dâu", 30000, "Soda tươi kết hợp mứt dâu tây ngọt thanh giải nhiệt.", ["iced"], IMG.soda),

      // 5. TRÀ SỮA
      p("gcn_ts_1", "cat_milktea", "Trà Sữa Truyền Thống", 30000, "Trà đen ủ đậm vị quyện sữa thơm béo chuẩn quán.", ["iced"], IMG.traSua),
      p("gcn_ts_2", "cat_milktea", "Trà Sữa Kem Trứng", 35000, "Trà sữa truyền thống phủ lớp kem trứng béo ngậy.", ["iced"], IMG.traSua),
      p("gcn_ts_3", "cat_milktea", "Trà Sữa Kem Muối", 35000, "Trà sữa đậm trà kết hợp lớp kem muối mặn ngọt cực cuốn.", ["iced"], IMG.traSua),
      p("gcn_ts_4", "cat_milktea", "Trà Sữa Socola", 35000, "Trà sữa hòa quyện hương socola đậm đà ngọt dịu.", ["iced"], IMG.mocha),

      // 6. TRÀ TRÁI CÂY
      p("gcn_tt_1", "cat_fruittea", "Trà Đào", 35000, "Trà ủ lạnh thanh mát kết hợp đào miếng giòn ngọt.", ["iced"], IMG.traDao),
      p("gcn_tt_2", "cat_fruittea", "Trà Chanh", 25000, "Trà xanh thơm chát nhẹ cùng chanh tươi giải khát.", ["iced"], IMG.traDao),
      p("gcn_tt_3", "cat_fruittea", "Trà Ổi Hồng", 32000, "Trà thanh mát hòa quyện vị ổi hồng thơm ngọt tự nhiên.", ["iced"], IMG.traVai),
      p("gcn_tt_4", "cat_fruittea", "Trà Dâu", 32000, "Trà trái cây tươi mát kết hợp dâu tây chua ngọt.", ["iced"], IMG.traVai),
      p("gcn_tt_5", "cat_fruittea", "Trà Dưa Lưới", 32000, "Hương dưa lưới thơm ngọt dịu hòa cùng nền trà thanh.", ["iced"], IMG.traDao),
      p("gcn_tt_6", "cat_fruittea", "Trà Vải", 35000, "Trà thanh khiết cùng những trái vải thiều ngọt mọng.", ["iced"], IMG.traVai),
      p("gcn_tt_7", "cat_fruittea", "Trà Mãng Cầu", 32000, "Trà tươi kết hợp thịt mãng cầu xiêm chua ngọt hấp dẫn.", ["iced"], IMG.traDao),
      p("gcn_tt_8", "cat_fruittea", "Trà Đác Thơm", 35000, "Trà trái cây thanh mát kết hợp thơm (dứa) tươi và hạt đác rim giòn.", ["iced"], IMG.traDao),

      // 7. MATCHA
      p("gcn_mc_1", "cat_matcha", "Matcha Latte", 35000, "Bột matcha Nhật Bản nguyên chất cùng sữa tươi thanh béo.", ["iced", "hot"], IMG.matcha),
      p("gcn_mc_2", "cat_matcha", "Matcha Cold Whisk", 40000, "Matcha đánh lạnh trực tiếp với sữa, vị trà đậm mịn.", ["iced"], IMG.matcha),
      p("gcn_mc_3", "cat_matcha", "Matcha Kem Muối", 40000, "Matcha thơm chát nhẹ phủ lớp kem muối sánh mịn.", ["iced"], IMG.matcha),
      p("gcn_mc_4", "cat_matcha", "Matcha Kem Trứng", 40000, "Matcha cao cấp kết hợp lớp kem trứng béo thơm.", ["iced", "hot"], IMG.matcha),

      // 8. NƯỚC ÉP
      p("gcn_ep_1", "cat_juice", "Ép Thơm", 30000, "Nước ép thơm (dứa) tươi nguyên chất giàu vitamin.", ["iced"], IMG.nuocEp),
      p("gcn_ep_2", "cat_juice", "Ép Cam", 30000, "Cam tươi vắt nguyên chất ngọt thanh tăng đề kháng.", ["iced"], IMG.nuocEp),
      p("gcn_ep_3", "cat_juice", "Ép Táo", 30000, "Nước ép táo tươi mát dịu, thơm ngon tự nhiên.", ["iced"], IMG.nuocEp),
      p("gcn_ep_4", "cat_juice", "Ép Cà Rốt", 30000, "Nước ép cà rốt tươi nguyên chất tốt cho sức khỏe.", ["iced"], IMG.nuocEp),
      p("gcn_ep_5", "cat_juice", "Ép Ổi", 30000, "Nước ép ổi tươi thơm lừng, vị ngọt thanh.", ["iced"], IMG.nuocEp),
      p("gcn_ep_6", "cat_juice", "Ép Dưa Hấu", 30000, "Nước ép dưa hấu đỏ tươi mát giải nhiệt tức thì.", ["iced"], IMG.nuocEp),
      p("gcn_ep_7", "cat_juice", "Ép Mix Các Loại", 30000, "Kết hợp các loại trái cây tươi theo yêu cầu của khách.", ["iced"], IMG.nuocEp),

      // 9. NƯỚC NGỌT
      p("gcn_ng_1", "cat_softdrink", "Bò Húc", 24000, "Nước tăng lực Red Bull ướp lạnh sảng khoái.", ["iced"], IMG.soda),
      p("gcn_ng_2", "cat_softdrink", "Sting", 18000, "Nước tăng lực Sting dâu ướp lạnh.", ["iced"], IMG.soda),
      p("gcn_ng_3", "cat_softdrink", "Pepsi", 18000, "Pepsi lon ướp lạnh sảng khoái.", ["iced"], IMG.soda),

      // 10. TRÀ NÓNG
      p("gcn_tn_1", "cat_hottea", "Trà Gừng", 28000, "Trà gừng nóng ấm bụng, thơm cay dịu nhẹ.", ["hot"], IMG.traNong),
      p("gcn_tn_2", "cat_hottea", "Trà Lipton Thảo Mộc", 30000, "Trà Lipton nóng kết hợp thảo mộc thanh nhẹ thư giãn.", ["hot"], IMG.traNong),
      p("gcn_tn_3", "cat_hottea", "Trà La Hán Quả", 30000, "Trà la hán quả ngọt thanh tự nhiên, mát cổ họng.", ["hot"], IMG.traNong),
      p("gcn_tn_4", "cat_hottea", "Trà Hoa Cúc Mật Ong", 30000, "Trà hoa cúc dịu hương hòa quyện mật ong nguyên chất.", ["hot"], IMG.traNong),

      // 11. NHÓP NHÉP (Đồ ăn vặt)
      p("gcn_sn_1", "cat_snack", "Hạt Dưa", 15000, "Hạt dưa rang giòn thơm béo nhâm nhi cùng cà phê.", [], IMG.nhopNhep, true),
      p("gcn_sn_2", "cat_snack", "Hạt Hướng Dương", 15000, "Hạt hướng dương rang thơm giòn rụm.", [], IMG.nhopNhep, true),
      p("gcn_sn_3", "cat_snack", "Oishi", 10000, "Snack Oishi giòn tan ăn vặt vui miệng.", [], IMG.nhopNhep, true),
      p("gcn_sn_4", "cat_snack", "Bánh Tráng", 10000, "Bánh tráng trộn / ăn vặt đậm đà.", [], IMG.nhopNhep, true)
    ];
  }

  function createInitialData() {
    const toppings = [
      { id: "top_1", name: "Trân châu trắng", price: 8000, isAvailable: true },
      { id: "top_2", name: "Trân châu đường đen", price: 10000, isAvailable: true },
      { id: "top_3", name: "Kem Muối", price: 10000, isAvailable: true },
      { id: "top_4", name: "Kem Trứng", price: 10000, isAvailable: true },
      { id: "top_5", name: "Hạt Đắt thêm", price: 10000, isAvailable: true },
      { id: "top_6", name: "Đào / Vải miếng thêm", price: 10000, isAvailable: true }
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
      shopName: "Gió Cao Nguyên Coffee",
      shopSubtitle: "Coffee & Tea — Hệ Thống Order & Quản Trị",
      shopAddress: "Võ Nguyên Giáp, TP.Buôn Ma Thuột, Đắk Lắk",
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
      menuVersion: MENU_VERSION,
      Users: users,
      Categories: buildOfficialCategories(),
      Products: buildOfficialProducts(),
      Toppings: toppings,
      Tables: buildDefaultTables(),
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
      let needsSave = false;
      if (!parsed.Audit_Log) {
        parsed.Audit_Log = [];
        needsSave = true;
      }
      if (!parsed.dailySeq) {
        parsed.dailySeq = {};
        needsSave = true;
      }
      if (!Array.isArray(parsed.Tables) || parsed.Tables.length === 0) {
        parsed.Tables = buildDefaultTables();
        needsSave = true;
      }
      if (!parsed.Settings.sizePrices) {
        parsed.Settings.sizePrices = { S: 0, M: 5000, L: 10000 };
        needsSave = true;
      }
      if (!parsed.Settings.shifts) {
        parsed.Settings.shifts = {
          morning: { start: "07:00", end: "12:00" },
          afternoon: { start: "13:00", end: "17:00" },
          evening: { start: "17:30", end: "22:30" }
        };
        needsSave = true;
      }

      // Auto-upgrade to official Gió Cao Nguyên menu (preserves Admin password & Orders!)
      if ((parsed.menuVersion || 0) < 3) {
        parsed.Categories = buildOfficialCategories();
        parsed.Products = buildOfficialProducts();
        parsed.Settings.shopName = "Gió Cao Nguyên";
        parsed.Settings.shopSubtitle = "Coffee & Tea — Hệ Thống Order & Quản Trị";
        needsSave = true;
      }
      if ((parsed.menuVersion || 0) < 4) {
        const hasTraDacThom = parsed.Products.some((x) => x.id === "gcn_tt_8");
        if (!hasTraDacThom) {
          parsed.Products.push({
            id: "gcn_tt_8",
            categoryId: "cat_fruittea",
            name: "Trà Đác Thơm",
            description: "Trà trái cây thanh mát kết hợp thơm (dứa) tươi và hạt đác rim giòn.",
            basePrice: 35000,
            tempOptions: ["iced"],
            defaultTemp: "iced",
            isSnack: false,
            isAvailable: true,
            image: "assets/images/tra-dao.jpg"
          });
        }
        needsSave = true;
      }
      if ((parsed.menuVersion || 0) < 5) {
        parsed.Settings.shopName = "Gió Cao Nguyên Coffee";
        parsed.Settings.shopAddress = "Võ Nguyên Giáp, TP.Buôn Ma Thuột, Đắk Lắk";
        needsSave = true;
      }
      if ((parsed.menuVersion || 0) < MENU_VERSION) {
        if (Array.isArray(parsed.Orders)) {
          parsed.Orders.forEach((o) => {
            if (!o.prepStatus) o.prepStatus = "served";
            if (typeof o.tableId === "undefined") o.tableId = null;
          });
        }
        parsed.menuVersion = MENU_VERSION;
        needsSave = true;
      }

      if (needsSave) {
        save(parsed);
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

  const TablesRepo = {
    getAll(db) {
      if (!Array.isArray(db.Tables)) db.Tables = buildDefaultTables();
      return db.Tables;
    },

    findById(db, tableId) {
      if (!tableId || !Array.isArray(db.Tables)) return null;
      return db.Tables.find((t) => t.id === tableId) || null;
    },

    setStatus(db, tableId, status, activeOrderId) {
      if (!Array.isArray(db.Tables)) db.Tables = buildDefaultTables();
      const table = db.Tables.find((t) => t.id === tableId);
      if (!table) return { ok: false, error: "TABLE_NOT_FOUND" };
      const normalized = status === "occupied" ? "occupied" : "empty";
      table.status = normalized;
      table.activeOrderId = normalized === "occupied" ? (activeOrderId || null) : null;
      const res = save(db);
      return Object.assign({}, res, { table });
    },

    releaseTable(db, tableId) {
      return this.setStatus(db, tableId, "empty", null);
    },

    addTable(db, name) {
      if (!Array.isArray(db.Tables)) db.Tables = buildDefaultTables();
      const cleanName = String(name || "").trim() || ("Bàn " + (db.Tables.length + 1));
      const table = {
        id: "tbl_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        name: cleanName,
        status: "empty",
        activeOrderId: null
      };
      db.Tables.push(table);
      const res = save(db);
      return Object.assign({}, res, { table });
    },

    deleteTable(db, tableId) {
      if (!Array.isArray(db.Tables)) return { ok: false, error: "TABLE_NOT_FOUND" };
      const idx = db.Tables.findIndex((t) => t.id === tableId);
      if (idx === -1) return { ok: false, error: "TABLE_NOT_FOUND" };
      db.Tables.splice(idx, 1);
      const res = save(db);
      return Object.assign({}, res, { deletedId: tableId });
    }
  };

  function isItemSnack(db, item) {
    if (!item) return false;
    if (typeof item.isSnack === "boolean") return item.isSnack;
    const prod = Array.isArray(db.Products)
      ? db.Products.find((p) => p.id === item.productId)
      : null;
    return !!(prod && prod.isSnack);
  }

  const OrdersRepo = {
    create(db, payload) {
      const now = new Date();
      const orderId = "ord_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
      const orderCode = getNextOrderCode(db, now);
      const items = Array.isArray(payload.items) ? payload.items : [];

      const allSnacks = items.length > 0 && items.every((it) => isItemSnack(db, it));
      const defaultPrepStatus = allSnacks ? "served" : "pending";
      const prepStatus =
        payload.prepStatus && PREP_STATUSES.includes(payload.prepStatus)
          ? payload.prepStatus
          : defaultPrepStatus;

      const tableId = payload.tableId || null;
      let tableNumber = payload.tableNumber || "";
      if (tableId && Array.isArray(db.Tables)) {
        const tbl = db.Tables.find((t) => t.id === tableId);
        if (tbl) {
          tbl.status = "occupied";
          tbl.activeOrderId = orderId;
          if (!tableNumber) tableNumber = tbl.name;
        }
      }

      const order = {
        id: orderId,
        orderCode,
        userId: payload.userId || "user_staff",
        staffName: payload.staffName || "Thu ngân",
        orderType: payload.orderType || "dine_in",
        tableId,
        tableNumber,
        createdAt: now.toISOString(),
        subtotal: payload.subtotal,
        discount: payload.discount,
        total: payload.total,
        status: "completed",
        prepStatus,
        voidReason: ""
      };
      db.Orders.push(order);

      const details = items.map((item, idx) => {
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

    updatePrepStatus(db, orderId, nextStatus) {
      if (!PREP_STATUSES.includes(nextStatus)) {
        return { ok: false, error: "INVALID_PREP_STATUS" };
      }
      const order = db.Orders.find((o) => o.id === orderId);
      if (!order || order.status === "voided") {
        return { ok: false, error: "ORDER_NOT_FOUND" };
      }
      order.prepStatus = nextStatus;
      order.prepUpdatedAt = new Date().toISOString();
      const res = save(db);
      return Object.assign({}, res, { order });
    },

    voidOrder(db, orderId, reason, actorName) {
      const order = db.Orders.find((o) => o.id === orderId);
      if (!order || order.status === "voided") return { ok: false };
      order.status = "voided";
      order.voidReason = reason || "Hủy theo yêu cầu";

      if (Array.isArray(db.Tables)) {
        db.Tables.forEach((t) => {
          if (t.activeOrderId === orderId) {
            t.status = "empty";
            t.activeOrderId = null;
          }
        });
      }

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
        tableId: null,
        tableNumber: "B" + ((qty % 5) + 1),
        createdAt: dateObj.toISOString(),
        subtotal: total,
        discount: 0,
        total,
        status: "completed",
        prepStatus: dateToYMD(dateObj) === dateToYMD(now) ? "pending" : "served",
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
    addDemo(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, 20, 0), prods[4 % prods.length], 1, "transfer");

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
    MENU_VERSION,
    PREP_STATUSES,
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
    Orders: OrdersRepo,
    Tables: TablesRepo
  };
})(window);
