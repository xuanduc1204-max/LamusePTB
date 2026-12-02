/**
 * LamusePTB – cho app đọc lịch từ Google Trang tính (Google Sheets)
 *
 * Cách gắn (làm 1 lần):
 *  1. Mở file trang tính lịch thuê → Tiện ích mở rộng (Extensions) → Apps Script.
 *  2. Xoá hết code có sẵn, dán toàn bộ file này vào. Đổi SECRET thành chuỗi bí mật bất kỳ.
 *  3. Bấm Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment) → loại "Ứng dụng web" (Web app).
 *     - Thực thi dưới dạng (Execute as): Tôi (Me)
 *     - Người có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 *  4. Chép "URL ứng dụng web", thêm ?key=<SECRET> vào cuối, dán vào app: ⚙︎ Cài đặt → Đồng bộ Google Trang tính.
 *  Khi sửa script: Triển khai → Quản lý tùy chọn triển khai → ✏️ → Phiên bản: Mới → Triển khai (link giữ nguyên).
 *
 * Bảo mật: script CHỈ trả về các cột lịch (khách, ngày, gói, thời lượng, địa điểm, giờ chụp, NV takecare, backdrop)
 * và SỐ PHÚT phát sinh (tính từ cột Cọc/PS, PS). Không gửi tiền cọc/giảm giá hay chấm công. Không có đúng key thì không đọc được gì.
 */
const SECRET = 'DOI_MA_BI_MAT_NAY';   // đổi thành chuỗi bí mật của bạn
const SHEET_NAME = 'Lịch thuê';       // tên tab chứa lịch (không có thì dùng tab đầu tiên)

function doGet(e) {
  if (!e || !e.parameter || e.parameter.key !== SECRET) return json_({ ok: false, error: 'unauthorized' });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = (SHEET_NAME && ss.getSheetByName(SHEET_NAME)) || ss.getSheets()[0];
  const values = sh.getDataRange().getValues();
  const tz = ss.getSpreadsheetTimeZone();
  const hi = values.findIndex(r => r.some(c => /ten khach/.test(norm_(c))));
  if (hi < 0) return json_({ ok: false, error: 'Không thấy dòng tiêu đề có cột "TÊN KHÁCH HÀNG"' });
  const H = values[hi].map(norm_);
  const col = re => H.findIndex(h => re.test(h));
  const cols = re => H.map((h, i) => (re.test(h) ? i : -1)).filter(i => i >= 0);
  const C = {
    name: col(/ten khach/), date: col(/ngay/), type: col(/goi/), dur: col(/thoi luong/),
    loc: col(/dia diem/), time: col(/gio chup/), nv: cols(/^nv/),
    ps: cols(/(^|[^a-z])ps([^a-z]|$)|phat sinh/), backdrop: cols(/back|phong nen/),
  };
  const fmt = (v, pattern) => (v instanceof Date ? Utilities.formatDate(v, tz, pattern) : String(v == null ? '' : v).trim());
  const rows = [];
  for (let r = hi + 1; r < values.length; r++) {
    const v = values[r];
    const customer = String(v[C.name] || '').trim();
    const date = C.date >= 0 ? fmt(v[C.date], 'yyyy-MM-dd') : '';
    if (!customer || !date) continue;
    rows.push({
      row: r + 1, customer, date,
      type: C.type >= 0 ? fmt(v[C.type], '') : '',
      duration: C.dur >= 0 ? fmt(v[C.dur], '') : '',
      location: C.loc >= 0 ? fmt(v[C.loc], '') : '',
      time: C.time >= 0 ? fmt(v[C.time], 'HH:mm') : '',
      staff: C.nv.map(i => fmt(v[i], '')).filter(Boolean).join(' + '),
      psMin: psMin_(C.ps.map(i => fmt(v[i], ''))),
      backdrop: C.backdrop.map(i => fmt(v[i], '')).filter(Boolean).join(', '),
    });
  }
  return json_({ ok: true, sheet: sh.getName(), updated: new Date().toISOString(), rows });
}

// "Ps 30p / giảm 300k" → 30 · "phát sinh 1 tiếng" → 60 · "ps 1h30" → 90
function psMin_(texts) {
  let total = 0;
  texts.forEach(t => {
    const s = norm_(t);
    const re = /(?:ps|phat sinh)\s*(?:them\s*)?(\d+(?:[.,]\d+)?)\s*(p|phut|h|tieng|gio)?\s*(\d+)?/g;
    let m;
    while ((m = re.exec(s))) {
      const n = parseFloat(m[1].replace(',', '.'));
      let min;
      if (!m[2]) min = n <= 4 ? n * 60 : n;           // "ps 1" = 1 tiếng, "ps 30" = 30 phút
      else if (m[2][0] === 'p') min = n;
      else min = n * 60 + (m[3] ? Number(m[3]) : 0);
      if (min > 0 && min <= 480) total += min;
    }
  });
  return total;
}
function norm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
