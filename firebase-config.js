/* ===== CẤU HÌNH MÁY CHỦ (Firebase) =====
 * Để trống apiKey → app chạy chế độ OFFLINE (dữ liệu chỉ trên từng máy).
 * Điền thông tin Firebase → app chạy TRỰC TUYẾN, ai vào cũng phải đăng nhập và được chủ duyệt.
 * Các thông tin này là công khai, không phải mật khẩu – bảo mật nằm ở firestore.rules.
 * Hướng dẫn lấy thông tin: xem README.md, mục "Bật máy chủ trực tuyến".
 */
window.LAMUSE_FIREBASE = {
  apiKey: 'AIzaSyCmszOZDI8dXFjCjpxFZIXpRRZ-qUBkyz0',
  authDomain: 'lamuseptb.firebaseapp.com',
  projectId: 'lamuseptb',
  storageBucket: 'lamuseptb.firebasestorage.app',
  messagingSenderId: '1021704012740',
  appId: '1:1021704012740:web:0bac20dbe85ae346c29a91',
};

/* Email của CHỦ cửa hàng (tự động có toàn quyền, không cần ai duyệt).
 * Phải giống hệt email trong firestore.rules. Có thể ghi nhiều email. */
window.LAMUSE_OWNER_EMAILS = [
  'xuanduc1204@gmail.com',
];
