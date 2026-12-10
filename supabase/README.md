# Hướng dẫn kết nối Supabase Cloud — Gió Cao Nguyên Coffee & Tea POS

Tài liệu này hướng dẫn từng bước để đưa hệ thống POS **Gió Cao Nguyên Coffee & Tea** lên cơ sở dữ liệu tập trung **PostgreSQL / Supabase** (miễn phí trên gói Free Tier), hỗ trợ đồng bộ đơn hàng, sơ đồ bàn và màn hình Pha Chế (Barista) thời gian thực trên nhiều máy.

---

## Bước 1: Tạo dự án Supabase miễn phí

1. Truy cập [https://supabase.com](https://supabase.com) và đăng nhập (có thể dùng tài khoản GitHub hoặc Email).
2. Nhấn **New Project** -> chọn Organization của bạn.
3. Điền thông tin dự án:
   - **Name**: `gio-cao-nguyen-pos`
   - **Database Password**: đặt mật khẩu mạnh và lưu lại ở nơi an toàn.
   - **Region**: chọn **Southeast Asia (Singapore)** để tốc độ kết nối tại Việt Nam nhanh nhất.
4. Nhấn **Create new project** và chờ khoảng 1–2 phút để Supabase khởi tạo PostgreSQL.

---

## Bước 2: Khởi tạo cấu trúc bảng, bảo mật RLS và RPC (`schema.sql`)

1. Trong menu bên trái Supabase Dashboard, chọn **SQL Editor** -> nhấn **New query**.
2. Mở file `supabase/schema.sql` trong dự án này, sao chép toàn bộ nội dung và dán vào SQL Editor.
3. Nhấn **Run** (hoặc `Ctrl + Enter`).
4. Kết quả báo **Success** là đã tạo xong:
   - **11 bảng chuẩn hóa**: `profiles`, `categories`, `products`, `toppings`, `cafe_tables`, `orders`, `order_items`, `order_item_toppings`, `payments`, `audit_logs`, `shop_settings`.
   - **Row Level Security (RLS)** bật trên toàn bộ 11 bảng (mặc định từ chối mọi truy cập trái phép).
   - **3 hàm RPC nguyên tử (atomic)**: `create_pos_order`, `void_pos_order`, `update_prep_status`.
   - **Supabase Realtime** cho `orders`, `products`, `categories`, `toppings`, `cafe_tables`.

---

## Bước 3: Nạp dữ liệu thực đơn chính thức (`seed.sql`)

1. Mở một tab truy vấn mới trong **SQL Editor** (**New query**).
2. Mở file `supabase/seed.sql`, sao chép toàn bộ nội dung và dán vào SQL Editor.
3. Nhấn **Run**.
4. Dữ liệu được nạp tự động (an toàn khi chạy lại nhờ `ON CONFLICT DO NOTHING`):
   - **11 danh mục** đồ uống & đồ ăn vặt.
   - **51 món** chính thức của Gió Cao Nguyên Coffee (bao gồm *Trà Đác Thơm 35.000đ*).
   - **6 loại topping**.
   - **12 bàn** mặc định (`Bàn 1` đến `Bàn 12`).
   - **Cài đặt quán** (*Gió Cao Nguyên Coffee — Võ Nguyên Giáp, TP.Buôn Ma Thuột, Đắk Lắk*).

---

## Bước 4: Tạo tài khoản Quản Trị Viên (Admin) đầu tiên

1. Vào **Authentication** -> **Users** -> nhấn **Add user** -> **Create new user**.
2. Nhập Email (ví dụ: `admin@giocaonguyen.vn`) và mật khẩu mạnh, tích chọn **Auto Confirm User**, rồi nhấn **Create user**.
3. Khi tạo xong, trigger tự động sẽ tạo một dòng trong bảng `public.profiles` với quyền mặc định là `cashier`. Để nâng quyền lên **Admin**, mở **SQL Editor** và chạy lệnh sau (thay đúng email bạn vừa tạo):

```sql
UPDATE public.profiles
SET role = 'admin',
    full_name = 'Quản Trị Viên'
WHERE id = (
  SELECT id FROM auth.users WHERE email = 'admin@giocaonguyen.vn'
);
```

> Bạn có thể lặp lại thao tác trên để tạo thêm tài khoản cho **Quản lý (`manager`)**, **Thu ngân (`cashier`)**, hoặc **Pha chế (`barista`)**.

---

## Bước 5: Lấy Project URL & Anon Key và dán vào ứng dụng POS

1. Trong Supabase Dashboard, vào **Project Settings** (biểu tượng bánh răng) -> **API** (hoặc **Data API / API Keys**).
2. Sao chép 2 thông tin sau:
   - **Project URL** (dạng `https://xxxxxxxxxxxx.supabase.co`)
   - **anon / public key** (khóa công khai, tuyệt đối **KHÔNG** dùng `service_role` key!)
3. Mở ứng dụng **Gió Cao Nguyên Coffee POS** trên trình duyệt:
   - Đăng nhập **Quản Trị** -> vào tab **Cài đặt & Sao lưu JSON**.
   - Tại khung **☁️ Kết nối Supabase (Đồng bộ nhiều thiết bị)**, dán **Project URL** và **Anon Key**.
   - Nhấn **Kiểm tra kết nối**, sau đó nhấn **Lưu & Bật Cloud**.
   - Thanh trạng thái trên cùng sẽ chuyển sang **☁️ Supabase Cloud**.

*(Tùy chọn cho triển khai cố định trên hosting nội bộ: bạn cũng có thể cấu hình thông qua giao diện Admin trên từng thiết bị; không commit khóa thật vào kho mã nguồn Git.)*

---

## Lưu ý bảo mật quan trọng

- **Chỉ sử dụng `anon` key ở phía trình duyệt.** Mọi quyền đọc/ghi dữ liệu đều được kiểm soát nghiêm ngặt bằng **Row Level Security (RLS)** và các hàm **RPC** trên máy chủ PostgreSQL.
- **Không bao giờ** dán `service_role` key vào `js/config.js` hoặc bất kỳ tệp frontend nào.
- Khi chưa cấu hình Supabase, ứng dụng POS vẫn hoạt động bình thường ở **💾 Chế độ cục bộ (`localStorage`)** mà không phát sinh lỗi.
