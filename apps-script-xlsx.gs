/**
 * LamusePTB – đọc lịch thẳng từ file anh dùng hằng ngày (Excel .xlsx hoặc Google Trang tính trên Drive)
 *
 * Khác bản apps-script.gs: script này là dự án ĐỘC LẬP (không cần gắn vào trang tính),
 * đọc file theo FILE_ID. Nếu file là .xlsx thì mỗi lần đọc sẽ tạm chuyển sang Google Trang tính,
 * đọc xong xoá bản tạm. Kết quả được nhớ CACHE_MIN phút để app mở nhanh.
 * Không cần bật dịch vụ nâng cao: dùng DriveApp + Drive REST với token của chính script.
 * Triển khai: Ứng dụng web, Thực thi: Tôi, Truy cập: Bất kỳ ai. Link dán vào app kèm ?key=<SECRET>.
 * Thêm &fresh=1 vào link để bỏ qua bộ nhớ tạm (nút ↻ Làm mới trong app làm việc này).
 */
const SECRET = 'DOI_MA_BI_MAT_NAY';
const FILE_ID = '1btXKDfvUGIBuTHOI0-dX0kDeaoAw4GFK'; // LAMUSE PHOTOBOOTH - LỊCH THUÊ MỚI Tháng 11 .xlsx
const SHEET_NAME = 'Lịch thuê';
const TZ = 'Asia/Ho_Chi_Minh';
const CACHE_MIN = 3;

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.key !== SECRET) return json_({ ok: false, error: 'unauthorized' });
  const cache = CacheService.getScriptCache();
  if (!p.fresh) { const hit = cacheGet_(cache); if (hit) return text_(hit); }
  try {
    const out = JSON.stringify(build_());
    cachePut_(cache, out);
    return text_(out);
  } catch (err) {
    const hit = cacheGet_(cache, true);
    if (hit) return text_(hit);
    return json_({ ok: false, error: 'Không đọc được file lịch: ' + err.message });
  }
}

function build_() {
  const file = DriveApp.getFileById(FILE_ID);
  let ss, tmpId = null;
  if (file.getMimeType() === MimeType.GOOGLE_SHEETS) ss = SpreadsheetApp.openById(FILE_ID);
  else {
    tmpId = convert_(file); ss = SpreadsheetApp.openById(tmpId);
  }
  try {
    const sh = (SHEET_NAME && ss.getSheetByName(SHEET_NAME)) || ss.getSheets()[0];
    return Object.assign(parse_(sh.getDataRange().getValues()), {
      sheet: sh.getName(), file: file.getName(), fileUpdated: file.getLastUpdated().toISOString(), updated: new Date().toISOString(),
    });
  } finally {
    if (tmpId) UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + tmpId, {
      method: 'delete', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
    });
  }
}

// Tạo bản Google Trang tính tạm từ file .xlsx qua Drive REST (không cần bật dịch vụ nâng cao)
function convert_(file) {
  const boundary = 'lamuse' + Date.now();
  const meta = JSON.stringify({ name: '_tmp_lamuseptb_lich', mimeType: MimeType.GOOGLE_SHEETS });
  const blob = file.getBlob();
  const head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
    '\r\n--' + boundary + '\r\nContent-Type: ' + blob.getContentType() + '\r\n\r\n';
  const payload = Utilities.newBlob(head).getBytes().concat(blob.getBytes(), Utilities.newBlob('\r\n--' + boundary + '--').getBytes());
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error('Drive ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText()).id;
}

function parse_(values) {
  const hi = values.findIndex(r => r.some(c => /ten khach/.test(norm_(c))));
  if (hi < 0) throw new Error('Không thấy dòng tiêu đề có cột "TÊN KHÁCH HÀNG"');
  const H = values[hi].map(norm_);
  const col = re => H.findIndex(h => re.test(h));
  const cols = re => H.map((h, i) => (re.test(h) ? i : -1)).filter(i => i >= 0);
  const C = {
    name: col(/ten khach/), date: col(/ngay/), type: col(/goi/), dur: col(/thoi luong/),
    loc: col(/dia diem/), time: col(/gio chup/), nv: cols(/^nv/),
    ps: cols(/(^|[^a-z])ps([^a-z]|$)|phat sinh/), backdrop: cols(/back|phong nen/),
  };
  const fmt = (v, pattern) => (v instanceof Date ? Utilities.formatDate(v, TZ, pattern) : String(v == null ? '' : v).trim());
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
  return { ok: true, rows };
}

// Bộ nhớ tạm: chia nhỏ vì mỗi ô cache tối đa 100KB. Bản "stale" giữ 6 giờ để dùng khi Drive lỗi.
function cachePut_(c, s) {
  const parts = s.match(/[\s\S]{1,90000}/g) || [''];
  const o = { n: String(parts.length), at: String(Date.now()) };
  parts.forEach((p, i) => (o['p' + i] = p));
  c.putAll(o, 21600);
}
function cacheGet_(c, stale) {
  const h = c.getAll(['n', 'at']);
  if (!h.n || (!stale && Date.now() - Number(h.at) > CACHE_MIN * 60000)) return null;
  const keys = Array.from({ length: Number(h.n) }, (_, i) => 'p' + i);
  const got = c.getAll(keys);
  if (keys.some(k => got[k] == null)) return null;
  return keys.map(k => got[k]).join('');
}

// Chạy tay 1 lần để cấp quyền + làm nóng bộ nhớ tạm. Trình kích hoạt hằng giờ gọi hàm này.
function refresh() { cachePut_(CacheService.getScriptCache(), JSON.stringify(build_())); }
function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refresh').timeBased().everyHours(1).create();
  refresh();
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
      if (!m[2]) min = n <= 4 ? n * 60 : n;
      else if (m[2][0] === 'p') min = n;
      else min = n * 60 + (m[3] ? Number(m[3]) : 0);
      if (min > 0 && min <= 480) total += min;
    }
  });
  return total;
}
function norm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}
function json_(o) { return text_(JSON.stringify(o)); }
function text_(s) { return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON); }
