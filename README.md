# An Nhiên Coffee — Web POS Order & Quản Trị Doanh Thu

Ứng dụng web gọi món (POS), in hóa đơn nhiệt (80mm) và quản trị doanh thu cho quán cà phê tầm trung. Chạy trực tiếp trên trình duyệt hoặc **GitHub Pages** không cần server/localhost.

## Tính năng chính
- **Order món trực quan**: Tìm kiếm, lọc Nóng/Lạnh, danh mục, chọn Size (S/M/L cấu hình được), lượng đá, mức đường, nhiều Topping (+ tiền), ghi chú pha chế, chọn Tại quán / Mang về & số bàn.
- **Tính tiền & In Bill**: Tính tiền khách đưa & tiền thối lại, hỗ trợ mã giảm giá, lưu đơn và in hóa đơn chuẩn khổ in nhiệt `80mm`.
- **Quản trị Doanh thu (Bảo mật Admin)**:
  - Thiết lập mật khẩu Admin riêng ở lần mở đầu tiên, khóa tạm 30 giây nếu nhập sai 5 lần, tự động khóa sau 10 phút không thao tác.
  - Thống kê theo ngày, theo buổi (Sáng / Chiều / Tối cấu hình được), theo hình thức thanh toán, Top món bán chạy, biểu đồ Tuần & Tháng.
  - Hủy đơn (Void) kèm lý do và ghi nhật ký (Audit Log) thay vì xóa cứng.
- **Giữ & Sao lưu dữ liệu**: Xuất/nhập file sao lưu `.json`, đồng bộ giữa các tab trình duyệt, cảnh báo khi đầy bộ nhớ.

## Đăng lên GitHub Pages (Công khai)
1. Tạo repository mới trên GitHub (chọn **Public**).
2. Tải toàn bộ thư mục (`index.html`, `css/`, `js/`, `README.md`) lên repository.
3. Vào **Settings → Pages → Build and deployment → Source**: chọn **Deploy from a branch** (`main` / `/ (root)`) rồi bấm **Save**.
4. Sau 1–2 phút, GitHub sẽ cấp đường link `https://<ten-github>.github.io/<ten-repo>/` để dùng trên điện thoại, máy tính bảng và máy tính.
