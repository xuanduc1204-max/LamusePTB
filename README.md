# LamusePTB 📸

App quản lý vận hành cho **Lamuse Photobooth**, mã nguồn mở. Đây là **web app cài được (PWA)**: nhân viên mở link
trên điện thoại rồi bấm "Thêm vào màn hình chính" là có app. Không cần CH Play, App Store hay ứng dụng nào khác,
và vẫn dùng được khi mất mạng.

## Tính năng

| Mục | Nội dung |
|---|---|
| 📅 **Lịch job** | Lịch tháng và danh sách job sắp tới. Mỗi job có: ngày, địa điểm (mở Google Maps), giờ xuất phát, giờ di chuyển + setup, giờ chụp, thời gian gói khách book, nhân viên đi làm (tên + SĐT, bấm là gọi). App cảnh báo khi một nhân viên bị xếp 2 job cùng ngày. Nút **Gửi nhóm** soạn sẵn tin nhắn job để dán vào Zalo. |
| 📝 **Lịch thuê** | Ghi lịch khách book: khách, SĐT, ngày, giờ chụp, loại tiệc, gói (lấy từ bảng giá), địa điểm, giá, phát sinh, giảm giá, cọc, còn lại, trạng thái. App cảnh báo trùng ngày. **Nhập trực tiếp file Excel lịch thuê** hiện có. Từ một lịch thuê, bấm 1 nút là tạo job. |
| ⏱ **Chấm công** | Nhân viên chấm công ngay sau mỗi job. **Setup máy** được cộng cố định **+1 tiếng**. **Di chuyển** = thời gian **Google Maps** lúc đi + lúc về (có nút 🧭 Chỉ đường). Hai phần này tính **25.000đ/giờ**. **Giờ làm** = giờ chụp ghi trên lịch + **phát sinh** (30 phút / 1 tiếng / 1 tiếng 30 / 2 tiếng), tính **50.000đ/giờ**. App nhắc những lịch đã chạy mà chưa chấm công. |
| 🎨 **Backdrop & phát sinh** | Cho thuê backdrop 5 màu: Be, Nâu be, Xanh cốm, Đỏ, Xanh navy. Giá mặc định 500k/màu/buổi, tự cộng vào tổng tiền và cảnh báo khi một màu đã cho thuê ở lịch khác cùng ngày. Phát sinh giờ chụp chọn nhanh. Trong trang tính, thêm cột **BACKDROP** (ví dụ "Be, Đỏ") thì app tự đọc. Phát sinh được tự đọc từ cột Cọc/PS và PS (ví dụ "Ps 30p"). |
| 🗺 **Google Maps** | Nhập địa chỉ hoặc dán link Google Maps vào lịch, job hay chấm công: app tự gắn link bản đồ tiếng Việt, nút **🧭 Chỉ đường** và bản đồ xem trước. |
| 📖 **Hướng dẫn** | Nút **?** trên thanh đầu, hoặc link ở màn đăng nhập: hướng dẫn nhân viên xem lịch và chấm công. |
| 💰 **Lương & kế toán** | Bảng lương theo kỳ (tháng, nửa tháng hoặc tự chọn ngày). Có thưởng, phạt, tạm ứng. Đánh dấu đã trả hoặc trả một phần. Phiếu lương gửi được qua Zalo hoặc in/lưu PDF. Xuất bảng lương ra Excel (CSV). Tổng hợp kế toán: doanh thu, đã thu, còn phải thu, chi phí lương, lợi nhuận gộp, kèm ghi chú cảnh báo. |
| 👥 **Nhân viên** | Danh sách nhân viên với SĐT, gọi hoặc nhắn Zalo nhanh, lương tháng này và job sắp tới của từng người. |
| ⚙︎ **Cài đặt** | Thông tin doanh nghiệp, đơn giá lương, bảng giá dịch vụ (đã nhập sẵn Photobooth, Móc khóa, Video Guestbooth, Background), sao lưu và khôi phục dữ liệu. |

## Đưa app lên mạng miễn phí (GitHub Pages), khoảng 5 phút

1. Tạo tài khoản trên https://github.com (miễn phí).
2. Bấm **New repository**, đặt tên `LamusePTB`, chọn **Public**, bấm **Create**.
3. Bấm **uploading an existing file**, kéo **toàn bộ nội dung thư mục `LamusePTB`** vào (gồm `index.html`, `app.js`,
   `cloud.js`, `firebase-config.js`, `firestore.rules`, `styles.css`, `sw.js`, `manifest.webmanifest` và 3 file icon `.png`), rồi bấm **Commit changes**.
4. Vào **Settings → Pages → Branch: `main` / `(root)` → Save**.
5. Sau khoảng 1 phút, app chạy ở địa chỉ: `https://<tên-github>.github.io/LamusePTB/`. Gửi link này cho nhân viên.

> ⚠️ **Không upload file Excel lịch thuê hay file sao lưu `.json`** lên GitHub, vì chúng chứa thông tin khách hàng.
> Mã nguồn để công khai được, còn dữ liệu chỉ nằm trên điện thoại.

Cũng có thể dùng Netlify hoặc Cloudflare Pages: kéo thả thư mục `LamusePTB` vào là xong.

## Cài lên điện thoại

- **Android (Chrome):** mở link → menu ⋮ → **Thêm vào màn hình chính** hoặc **Cài đặt ứng dụng**.
- **iPhone (Safari):** mở link → nút Chia sẻ ⬆ → **Thêm vào MH chính**.

## Bật máy chủ trực tuyến + cấp phép đăng nhập (Firebase, miễn phí)

App có 2 chế độ:

- **Offline:** khi `firebase-config.js` để trống. Dữ liệu chỉ nằm trên từng máy.
- **Trực tuyến:** khi đã điền `firebase-config.js`. Mọi máy dùng chung dữ liệu theo thời gian thực. **Ai vào app cũng phải đăng nhập và được chủ duyệt.**

### Phân quyền

| | Chủ / Quản lý | Nhân viên (đã duyệt) | Chưa duyệt / bị khoá |
|---|---|---|---|
| Lịch job, danh sách nhân viên | Xem + sửa | Chỉ xem | ✖ |
| Lịch thuê, doanh thu, kế toán | ✔ | ✖ | ✖ |
| Chấm công | Tất cả mọi người | Chỉ của mình, sửa được khi chưa trả lương | ✖ |
| Lương | Tất cả + trả lương | Chỉ phiếu lương của mình | ✖ |
| Duyệt / khoá tài khoản | ✔ | ✖ | ✖ |

Phân quyền được kiểm tra **trên máy chủ** (`firestore.rules`). Người có link app nhưng chưa được duyệt cũng không đọc được dữ liệu.

### Cài đặt máy chủ, khoảng 10 phút, làm 1 lần

1. Vào https://console.firebase.google.com và đăng nhập bằng Gmail của chủ cửa hàng. Bấm **Create a project** (Tạo dự án), đặt tên `LamusePTB`. Google Analytics không cần, tắt đi.
2. **Build → Authentication → Get started.** Ở tab *Sign-in method*, bật **Email/Password** và **Google**.
3. **Build → Firestore Database → Create database.** Chọn vị trí `asia-southeast1 (Singapore)` và chế độ **production**.
4. Trong **Firestore → Rules**, xoá hết nội dung có sẵn, dán toàn bộ file `firestore.rules` vào. Đổi `email_cua_chu@gmail.com` thành **email của bạn** (viết chữ thường), rồi bấm **Publish**.
5. Vào **⚙︎ Project settings → General → Your apps**, bấm biểu tượng **`</>`** (Web), đặt tên `LamusePTB` rồi bấm Register. Firebase sẽ hiện một đoạn `firebaseConfig = {...}`. Chép các giá trị trong đó vào `firebase-config.js`.
6. Cũng trong `firebase-config.js`, điền email của bạn vào `LAMUSE_OWNER_EMAILS`.
7. Vào **Authentication → Settings → Authorized domains**, thêm tên miền của app, ví dụ `ten-github.github.io`.
8. Upload lại code lên GitHub (xem phần trên).

### Sử dụng

- **Chủ cửa hàng:** mở app, bấm **Tiếp tục với Google** bằng email chủ. Bạn có toàn quyền ngay. Lần đầu đăng nhập, app tự tạo bảng giá và danh sách 9 nhân viên trên máy chủ.
- **Nhân viên:** mở link, bấm **Đăng ký** và nhập họ tên, SĐT, email, mật khẩu. Màn hình sẽ báo *"Đang chờ duyệt"*.
- **Duyệt:** chủ thấy thông báo 🔔 ở màn Lịch job, hoặc vào **⚙︎ Cài đặt → Cấp phép truy cập**. Bấm **Duyệt**, chọn quyền và **gắn với hồ sơ nhân viên**. App của nhân viên sẽ tự mở.
- **Khoá:** muốn chặn ai, vào ⚙︎ → Cấp phép truy cập → Sửa → **Khoá**.
- **Dữ liệu cũ:** nếu đã có dữ liệu ở chế độ offline, vào ⚙︎ → **Đưa file sao lưu lên máy chủ**. Cũng có thể nhập lại file Excel lịch thuê.

Gói miễn phí của Firebase (Spark) cho 50.000 lượt đọc mỗi ngày, quá đủ cho một cửa hàng khoảng 10 người.
Khi tạm mất mạng, app vẫn mở và ghi được. Dữ liệu sẽ tự gửi lên khi có mạng trở lại.

## Đồng bộ Google Trang tính (ghi lịch vào Sheets → app tự cập nhật)

Chủ chỉ cần ghi lịch vào file Google Trang tính như bình thường. App của chủ và nhân viên tự đọc lịch từ file này khi mở app, khi quay lại app và cứ mỗi 3 phút. **Chủ và nhân viên thấy cùng một lịch.**

- App đọc các cột: `TÊN KHÁCH HÀNG`, `NGÀY THUÊ`, `GÓI THUÊ`, `THỜI LƯỢNG`, `ĐỊA ĐIỂM`, `GIỜ CHỤP`, `NV takecare`. Tên trong cột NV được ghép với hồ sơ nhân viên, ví dụ `Bình+Hưng`.
- Cột **Cọc/PS** và cột chấm công **không** được gửi tới app.
- Nhân viên có tên trong lịch bấm **⏱ Chấm công** ngay trên lịch đó. Giờ chụp được điền sẵn.

**Gắn vào file (làm 1 lần):**
1. Mở file trang tính, chọn **Tiện ích mở rộng → Apps Script**.
2. Xoá code có sẵn, dán nội dung file `apps-script.gs`, rồi đổi `SECRET` thành một chuỗi bí mật.
3. Bấm **Triển khai → Tùy chọn triển khai mới → Ứng dụng web**. Chọn *Thực thi dưới dạng: Tôi* và *Quyền truy cập: Bất kỳ ai*, rồi cấp quyền khi được hỏi.
4. Chép URL vừa tạo, thêm `?key=<SECRET>` vào cuối, rồi dán vào app ở **⚙︎ Cài đặt → Đồng bộ lịch từ Google Trang tính → Lưu & kiểm tra**.

Không có đúng `key` thì không ai đọc được lịch. Nếu nghi bị lộ link, đổi `SECRET` trong script rồi cập nhật lại link trong app.

## Dữ liệu lưu ở đâu? (chế độ offline)

Dữ liệu lưu **trên chính điện thoại** (bộ nhớ trình duyệt). Để chuyển dữ liệu sang máy khác: vào **Cài đặt → Sao lưu** để tạo file `.json`, gửi file đi, rồi máy kia vào **Khôi phục / nhập file** và chọn **Gộp**.

## Nhập file Excel lịch thuê cũ

Vào **Lịch thuê → 📥 Nhập từ file Excel lịch thuê** rồi chọn file `.xlsx`. Với Google Sheets, chọn *Tệp → Tải xuống → .xlsx* trước.
App tự nhận các cột `TÊN KHÁCH HÀNG`, `NGÀY THUÊ`, `GÓI THUÊ`, `THỜI LƯỢNG`, `ĐỊA ĐIỂM`, `GIỜ CHỤP`, `Cọc / PS`, `NV takecare`.
Dòng nào đã nhập rồi sẽ được bỏ qua, nên nhập lại nhiều lần cũng không bị trùng.
Giá được **ước tính theo bảng giá Photobooth** theo số giờ, nên cần sửa lại các lịch có giảm giá hoặc phát sinh.

## Cập nhật app

Sửa code xong, đổi `VERSION` trong `sw.js` (ví dụ `lamuseptb-v1.0.1`) rồi upload lại. Điện thoại sẽ nhận bản mới ở lần mở tiếp theo.

## Công nghệ

HTML + CSS + JavaScript thuần, không dùng thư viện ngoài và không cần build. Mở `index.html` qua một web server bất kỳ là chạy.

```
python -m http.server 8080   # rồi mở http://localhost:8080
```

## Giấy phép

MIT. Xem file `LICENSE`.
