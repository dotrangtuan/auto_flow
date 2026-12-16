# auto_flow 1.3.11 — Tùy chọn số bắt đầu khi đánh số ảnh

## Thay đổi lần này

- **Đánh số ảnh từ số bất kỳ hoặc ngẫu nhiên:** trong mục **02 Lưu ảnh**, thêm ô **Bắt đầu đánh số từ** (mặc định `1`) và nút **Ngẫu nhiên** (tự chọn số 100–999) để đánh số file ảnh tải về từ con số mong muốn; tự động lưu lại cấu hình.
- **Giữ đầy đủ tính năng từ các bản trước:** tải ảnh gốc chất lượng cao (`=s0`), đổi màu giao diện + hiệu ứng Giáng sinh, luồng RPC `Z9cAtf` → `iFxMud`, tự động kiểm tra cập nhật GitHub Releases và script `cap-nhat.bat`.
- **Giữ đầy đủ tính năng từ v1.3.8:** hỗ trợ luồng RPC 2 bước `Z9cAtf` → `iFxMud`, bỏ qua iframe bên thứ 3 (reCAPTCHA), tự động kiểm tra cập nhật qua GitHub Releases và script `cap-nhat.bat`.

## Cài cập nhật trên máy khác

### Cách 1: Nhanh nhất (1 click)
1. Dừng lượt đang chạy trên `auto_flow`.
2. Nhấp đúp file **`cap-nhat.bat`** trong thư mục tiện ích để tự tải và chép đè bản mới nhất từ GitHub.
3. Mở `chrome://extensions`, bấm nút **Reload (tải lại)** trên thẻ `auto_flow`, sau đó nhấn **F5** trên tab Flow.

### Cách 2: Thủ công từ file ZIP
1. Khi thấy thông báo có bản cập nhật mới trong `auto_flow`, bấm **Tải bản mới** (hoặc tải tại [GitHub Releases](https://github.com/dotrangtuan/auto_flow/releases)).
2. Giải nén file ZIP và chép đè toàn bộ nội dung vào thư mục cài `auto_flow` cũ (thư mục chứa `manifest.json`).
3. Mở `chrome://extensions`, bấm **Reload** trên `auto_flow` và nhấn **F5** trên tab Flow.
