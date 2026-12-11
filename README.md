# LS.gov • Quản lý ngành EMS — Web AI Xem Video & Hình Ảnh

Ứng dụng web tích hợp **AI Vision (Google Gemini)** giúp xem video và hình ảnh chụp màn hình hệ thống **Quản lý ngành • EMS**, tự động viết ra chi tiết nội dung có trong ảnh/video và bóc tách đầy đủ số liệu theo **Họ tên** để đồng bộ vào các trang quản lý.

## Cấu trúc Web & Các trang

- **Trang chủ (`/`)** — **Trạm AI Xem Video & Hình Ảnh**
  - Tải lên 1 hoặc nhiều hình ảnh (JPG, PNG, WebP) hoặc video quay màn hình cuộn danh sách (MP4, WebM, MOV).
  - Hỗ trợ 2 chế độ đọc video: **Quét khung hình HD** (cắt khung hình sắc nét theo giây & tự gộp không trùng tên) và **Xem trực tiếp nguyên Video**.
  - AI viết mô tả chi tiết những gì xuất hiện trong video/hình ảnh, cho phép chỉnh sửa bảng dữ liệu trước khi lưu và đồng bộ.
- **Trang phụ 1 (`/hieu-suat`)** — **Hiệu suất ngành EMS**
  - Tổng quan theo kỳ (`Hôm nay`, `Tuần này`, `Tháng này`): `Ca cứu`, `Ca băng`, `Viện phí`, `Giờ trực`, `Ngân sách tuần`.
  - Bảng xếp hạng **Nhân viên ưu tú (Top 3)** và bảng chi tiết đầy đủ cột: `Họ tên`, `Giờ có lương`, `Ca cứu`, `Ca băng`, `Viện phí`, `Cuộc 911`, `Điểm`.
- **Trang phụ 2 — Lượt ra**:
  - **`/ca-cuu`** — Danh sách đầy đủ lượt **Ca cứu** theo từng tên, tỷ lệ %, cuộc 911, viện phí, sao chép báo cáo Discord & xuất CSV.
  - **`/bang-gac`** — Danh sách đầy đủ lượt **Băng gạc (Ca băng)** theo từng tên, tỷ lệ %, tỷ trọng băng/tổng ca, sao chép báo cáo Discord & xuất CSV.

## Cấu trúc thư mục

```text
d:\AppSupport\
├── client/                  # Giao diện React + Vite + TypeScript + Tailwind CSS
│   └── src/
│       ├── components/      # Layout, ApiKeyModal, TimeframeTabs, StaffModal
│       ├── context/         # EmsDataContext (trạng thái toàn cục)
│       ├── pages/           # HomePage, HieuSuatPage, CaCuuPage, BangGacPage
│       ├── services/        # api.ts, videoFrameExtractor.ts
│       ├── types/           # ems.ts
│       └── utils/           # format.ts (tiền tệ, CSV, báo cáo Discord)
├── server/                  # Máy chủ Node.js + Express + Google Gemini SDK
│   └── src/
│       ├── data/            # store.js & db.json (lưu trữ dữ liệu)
│       ├── routes/          # api.js (API phân tích ảnh/video & quản lý nhân sự)
│       ├── services/        # geminiService.js (AI đọc ảnh/video & gộp tên)
│       └── index.js
└── package.json
```

## Cách chạy nhanh

1. Cài đặt (nếu chưa cài):
   ```bash
   npm run install:all
   ```
2. Chạy cả Backend & Frontend cùng lúc:
   ```bash
   npm run dev
   ```
3. Mở trình duyệt tại `http://localhost:5173`.
4. Bấm nút **Nhập AI Key** ở góc trên bên phải để dán **Gemini API Key** (lấy miễn phí tại https://aistudio.google.com/apikey) — hoặc bấm **Chạy thử AI Demo** để trải nghiệm ngay với dữ liệu mẫu từ ảnh EMS.
