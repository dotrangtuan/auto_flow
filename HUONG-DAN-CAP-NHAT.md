# auto_flow 1.3.8 — Hỗ trợ giao thức Flow mới và tự động báo cập nhật

## Thay đổi lần này

- **Sửa lỗi treo ở lượt chạy đầu tiên trên Google Flow mới:** hỗ trợ đầy đủ luồng RPC 2 bước bất đồng bộ `Z9cAtf` (gửi prompt) → `iFxMud` (nhận kết quả ảnh) và domain ảnh `lh3.googleusercontent.com` (vẫn giữ tương thích ngược `ogiZ0b` / `flow-content.google`).
- **Chống báo lỗi reload nhầm:** bỏ qua sự kiện `Document` phát sinh từ iframe bên thứ 3 (như reCAPTCHA) trong quá trình tạo ảnh.
- **Tự động kiểm tra & thông báo cập nhật phần mềm:**
  - Tự động kiểm tra bản phát hành mới từ GitHub Releases (`dotrangtuan/auto_flow`) mỗi 6 giờ và khi khởi động Chrome.
  - Hiển thị banner thông báo cập nhật theo chuẩn phát triển phần mềm ngay trong bảng bên (phiên bản `hiện tại → mới nhất`, ngày phát hành, tóm tắt Release Notes, nút tải bản mới, xem chi tiết, hoặc bỏ qua bản đó).
  - Gắn nhãn `NEW` trên icon tiện ích và gửi 1 thông báo Windows khi có bản mới.
  - Bổ sung nút **Kiểm tra cập nhật** thủ công ở góc trên bảng bên.
- **Thêm script `cap-nhat.bat`** giúp cập nhật nhanh 1 click trên mọi máy Windows (hỗ trợ cả máy cài bằng `git clone` lẫn máy cài bằng file `.zip`).

## Cài cập nhật trên máy khác

### Cách 1: Nhanh nhất (1 click)
1. Dừng lượt đang chạy trên `auto_flow`.
2. Nhấp đúp file **`cap-nhat.bat`** trong thư mục tiện ích để tự tải và chép đè bản mới nhất từ GitHub.
3. Mở `chrome://extensions`, bấm nút **Reload (tải lại)** trên thẻ `auto_flow`, sau đó nhấn **F5** trên tab Flow.

### Cách 2: Thủ công từ file ZIP
1. Khi thấy thông báo có bản cập nhật mới trong `auto_flow`, bấm **Tải bản mới** (hoặc tải tại [GitHub Releases](https://github.com/dotrangtuan/auto_flow/releases)).
2. Giải nén file ZIP và chép đè toàn bộ nội dung vào thư mục cài `auto_flow` cũ (thư mục chứa `manifest.json`).
3. Mở `chrome://extensions`, bấm **Reload** trên `auto_flow` và nhấn **F5** trên tab Flow.
