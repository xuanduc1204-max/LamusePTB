/* LamusePTB – app quản lý job Photobooth (PWA, chạy offline, không cần cài app khác)
 * Mã nguồn mở – MIT License
 */
'use strict';

/* ============ Tiện ích ============ */
const STORE_KEY = 'lamuseptb.v1';
// Chế độ trực tuyến: bật khi firebase-config.js có apiKey
const CLOUD = !!(window.LAMUSE_FIREBASE && window.LAMUSE_FIREBASE.apiKey);
// Phiên đăng nhập (chế độ offline: luôn là chủ/quản lý)
// Chế độ trực tuyến: chưa đăng nhập thì coi như nhân viên (không thấy số tiền) cho tới khi cloud.js xác nhận quyền
const session = { role: CLOUD ? 'staff' : 'admin', staffId: '', email: '', name: '', uid: '', owner: !CLOUD, canViewPay: false, canHQ: false };
const isAdmin = () => session.role === 'admin';
// 🏢 Quản lý tổng bộ: chỉ chủ cửa hàng + quản lý được chủ cấp quyền "canHQ"
const isHQ = () => !!session.owner || (isAdmin() && !!session.canHQ);
// Xem lương / số tiền: chủ, quản lý, hoặc nhân viên được chủ bật quyền "Xem lương"
const canPay = () => isAdmin() || !!session.canViewPay;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseYmd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const fmtDate = s => { if (!s) return ''; const d = parseYmd(s); return `${WD[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const fmtDM = s => { if (!s) return ''; const d = parseYmd(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
const money = n => Math.round(Number(n) || 0).toLocaleString('vi-VN') + 'đ';
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const moneyIn = v => Number(String(v ?? '').replace(/[^\d-]/g, '')) || 0;
const moneyFmt = v => { const n = moneyIn(v); return n ? n.toLocaleString('vi-VN') : ''; };
const toMin = t => { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return isFinite(h) ? h * 60 + (m || 0) : null; };
const round2 = n => Math.round(n * 100) / 100;
const hoursBetween = (a, b) => { const x = toMin(a), y = toMin(b); if (x == null || y == null) return 0; let d = y - x; if (d < 0) d += 1440; return round2(d / 60); };
const addHours = (t, h) => { const x = toMin(t); if (x == null) return ''; const m = ((Math.round(x + num(h) * 60) % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const fmtH = h => String(round2(num(h))).replace('.', ',') + 'h';
const byDate = (a, b) => (a.date + (a.shootStart || a.shootTime || '')).localeCompare(b.date + (b.shootStart || b.shootTime || ''));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
const monthStart = (d = new Date()) => ymd(new Date(d.getFullYear(), d.getMonth(), 1));
const monthEnd = (d = new Date()) => ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
const telLink = p => p ? `<a class="link" href="tel:${esc(p.replace(/\s/g, ''))}">${esc(p)}</a>` : '<span class="muted">chưa có SĐT</span>';
/* ---- Google Maps (tiếng Việt). Địa chỉ có thể là chữ hoặc link Google Maps dán vào ---- */
const isUrl = s => /^https?:\/\//i.test(String(s || '').trim());
const mapsSearchUrl = loc => isUrl(loc) ? String(loc).trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc)}&hl=vi`;
const mapsDirUrl = loc => isUrl(loc) ? String(loc).trim() : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(loc)}&travelmode=driving&hl=vi`;
const mapsEmbed = loc => (!loc || isUrl(loc)) ? '' :
  `<iframe class="map-embed" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${encodeURIComponent(loc)}&hl=vi&gl=vn&z=15&output=embed"></iframe>`;
const mapLink = loc => loc
  ? `<a class="link" target="_blank" rel="noopener" href="${esc(mapsSearchUrl(loc))}">${isUrl(loc) ? 'Xem bản đồ' : esc(loc)}</a> · <a class="link" target="_blank" rel="noopener" href="${esc(mapsDirUrl(loc))}">🧭 Chỉ đường</a>`
  : '';
/* ---- Phát sinh giờ chụp & backdrop ---- */
const OVERTIME_OPTS = [[0, 'Không'], [0.5, '30 phút'], [1, '1 tiếng'], [1.5, '1 tiếng 30'], [2, '2 tiếng']];
const otLabel = h => (OVERTIME_OPTS.find(o => o[0] === num(h)) || [0, fmtH(h)])[1];
const BACKDROPS = [
  { k: 'be', n: 'Be', c: '#e9dcc0' }, { k: 'naube', n: 'Nâu be', c: '#a8865f' }, { k: 'xanhcom', n: 'Xanh cốm', c: '#a6c77a' },
  { k: 'do', n: 'Đỏ', c: '#b3261e' }, { k: 'navy', n: 'Xanh navy', c: '#1f2d4d' },
];
const bdByKey = k => BACKDROPS.find(b => b.k === k);
const bdChips = keys => (keys || []).map(bdByKey).filter(Boolean)
  .map(b => `<span class="bd-chip"><i style="background:${b.c}"></i>${esc(b.n)}</span>`).join(' ');
// Đọc màu backdrop từ chữ (trang tính): "be, đỏ", "Nâu be + navy"…
function bdFromText(text) {
  let s = ' ' + norm(text).replace(/[^a-z0-9]+/g, ' ') + ' ';
  const out = [];
  for (const [k, re] of [['naube', / nau be /], ['xanhcom', / (xanh )?com /], ['navy', / (xanh )?navy /], ['do', / do /], ['be', / be /]]) {
    if (re.test(s)) { out.push(k); s = s.replace(re, ' '); }
  }
  return out;
}
const overtimeSelect = (name, val) => `<div class="seg ot-seg" data-name="${name}">${OVERTIME_OPTS.map(([v, l]) =>
  `<button type="button" data-v="${v}" class="${num(val) === v ? 'on' : ''}">${l}</button>`).join('')}</div><input type="hidden" name="${name}" value="${num(val)}">`;
const backdropChecks = (name, selected = []) => `<div class="checks bd-checks">${BACKDROPS.map(b =>
  `<label><input type="checkbox" name="${name}" value="${b.k}" ${selected.includes(b.k) ? 'checked' : ''}><i class="bd-dot" style="background:${b.c}"></i>${esc(b.n)}</label>`).join('')}</div>`;
function bindSeg(body) {
  $$('.ot-seg', body).forEach(seg => {
    const inp = $(`input[name="${seg.dataset.name}"]`, body);
    $$('button', seg).forEach(b => b.onclick = () => {
      $$('button', seg).forEach(x => x.classList.toggle('on', x === b)); inp.value = b.dataset.v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}
// Ô địa chỉ có bản đồ xem trước + nút mở Google Maps
function bindMapPreview(input, box) {
  let t;
  const upd = () => {
    const v = input.value.trim();
    box.innerHTML = v ? `<div class="small mt">${mapLink(v)}</div>${mapsEmbed(v)}` : '<div class="hint">Nhập địa chỉ hoặc dán link Google Maps – app tự gắn bản đồ & chỉ đường.</div>';
  };
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(upd, 700); });
  upd();
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2400);
}
function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function shareText(text, title = 'LamusePTB') {
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Đã sao chép – dán vào Zalo/Messenger'); }
  catch { prompt('Sao chép nội dung:', text); }
}

/* ============ Dữ liệu ============ */
const SERVICES = ['Photobooth', 'Móc khóa', 'Video Guestbooth', 'Phụ kiện / thêm'];
const DEFAULT_PACKAGES = [
  { service: 'Photobooth', name: 'Gói 1 tiếng', hours: 1, price: 2000000, desc: '2 NV take, phụ kiện, hệ thống ánh sáng' },
  { service: 'Photobooth', name: 'Gói 2 tiếng', hours: 2, price: 3000000, desc: '2 NV take, phụ kiện, ánh sáng, sổ lưu giữ kỉ niệm' },
  { service: 'Photobooth', name: 'Gói 3 tiếng', hours: 3, price: 4500000, desc: '2 NV take, phụ kiện, ánh sáng, sổ lưu giữ kỉ niệm' },
  { service: 'Photobooth', name: 'Gói 4 tiếng', hours: 4, price: 5800000, desc: '2 NV take, phụ kiện, ánh sáng, sổ lưu giữ kỉ niệm' },
  { service: 'Photobooth', name: 'Gói 1 ngày (8 tiếng)', hours: 8, price: 10000000, desc: '2 NV take, phụ kiện, ánh sáng, sổ kỉ niệm, background' },
  { service: 'Móc khóa', name: 'Basic – 80 móc', hours: 2, price: 1500000, desc: '2 tiếng, 80 móc khóa' },
  { service: 'Móc khóa', name: 'Basic – 150 móc', hours: 2, price: 2000000, desc: '2 tiếng, 150 móc khóa' },
  { service: 'Móc khóa', name: 'Creative – 80 móc + charm', hours: 2, price: 2800000, desc: '2 tiếng, 80 móc + 1 charm' },
  { service: 'Móc khóa', name: 'Creative – 150 móc + charm', hours: 2, price: 4500000, desc: '2 tiếng, 150 móc + 1 charm' },
  { service: 'Móc khóa', name: 'Premium – 80 móc + dây da', hours: 2, price: 2800000, desc: '2 tiếng, 80 móc + dây da' },
  { service: 'Móc khóa', name: 'Premium – 150 móc + dây da', hours: 2, price: 4500000, desc: '2 tiếng, 150 móc + dây da' },
  { service: 'Video Guestbooth', name: 'Video 2 tiếng', hours: 2, price: 2500000, desc: '+500k edit video trực tiếp' },
  { service: 'Video Guestbooth', name: 'Video 3 tiếng', hours: 3, price: 3300000, desc: '+500k edit video trực tiếp' },
  { service: 'Video Guestbooth', name: 'Video 4 tiếng', hours: 4, price: 4000000, desc: '+500k edit video trực tiếp' },
  { service: 'Phụ kiện / thêm', name: 'Thuê background (1 buổi)', hours: 0, price: 500000, desc: '500k / 1 background / 1 buổi' },
  { service: 'Phụ kiện / thêm', name: 'Edit video trực tiếp', hours: 0, price: 500000, desc: 'Thêm cho gói Video Guestbooth' },
];
const DEFAULT_STAFF = ['Tài', 'Hưng', 'Bình', 'Bẹp', 'Quỳnh', 'Quân', 'Trường', 'Nhi', 'Phanvy'];
const EVENT_TYPES = ['Cưới', 'Sinh nhật', 'Sự kiện', 'Thôi nôi', 'Kỷ yếu', 'Khác'];
const BK_STATUS = {
  hold: { t: 'Giữ lịch', c: 'warn' },
  deposit: { t: 'Đã cọc', c: 'info' },
  done: { t: 'Hoàn thành', c: 'ok' },
  cancel: { t: 'Huỷ', c: 'bad' },
};
const ADJ_TYPES = { bonus: 'Thưởng / phụ cấp', deduct: 'Phạt / trừ', advance: 'Tạm ứng' };

function defaults() {
  return {
    version: 1,
    settings: { bizName: 'Lamuse Photobooth', phone: '', address: '', travelRate: 25000, workRate: 50000, defaultTravel: 1, setupHours: 1, backdropPrice: 500000 },
    packages: DEFAULT_PACKAGES.map(p => ({ id: uid(), ...p })),
    staff: DEFAULT_STAFF.map(n => ({ id: uid(), name: n, phone: '', note: '', active: true })),
    bookings: [], jobs: [], timesheets: [], adjustments: [], payments: [], schedule: [], checks: [], photos: [], booth: [],
    hq_cfg: [], hq_rev: [], hq_items: [], hq_buy: [],
  };
}
function emptyDb() {
  return { version: 1, settings: { ...defaults().settings }, packages: [], staff: [], bookings: [], jobs: [], timesheets: [], adjustments: [], payments: [], schedule: [], checks: [], photos: [], booth: [], hq_cfg: [], hq_rev: [], hq_items: [], hq_buy: [] };
}
/* ---- Máy chạy job & danh mục kiểm kê checkin/checkout ---- */
const MACHINES = ['La', 'Mu', 'Se'];
const CHECK_ITEMS = [
  ['den', 'Đèn + chân'], ['cau', 'Cầu/choá đèn'], ['tram', 'Trâm cài'], ['hashtag', 'Hashtag'], ['kinh', 'Kính'],
  ['but', 'Bút màu'], ['so', 'Sổ'], ['ocam', 'Ổ cắm chuyền'], ['giay', 'Giấy + mực đem dự phòng (nếu có)'],
];
// Bản "lịch thuê rút gọn" cho nhân viên xem: KHÔNG có giá, cọc, SĐT khách, ghi chú
function buildSchedule() {
  return db.bookings.filter(b => b.status !== 'cancel').map(b => ({
    id: b.id, date: b.date, shootTime: b.shootTime || '', hours: b.hours || 0, location: b.location || '',
    eventType: b.eventType || '', packageName: b.packageName || '', customer: b.customer || '', status: b.status,
    overtime: num(b.overtime), backdrops: b.backdrops || [],
  }));
}
// Nguồn lịch thuê hiển thị trên lịch: chủ/quản lý dùng bản đầy đủ, nhân viên dùng bản rút gọn
const bkSource = () => (isAdmin() ? db.bookings : (db.schedule || [])).filter(b => b.status !== 'cancel');
function load() {
  if (CLOUD) return emptyDb(); // dữ liệu sẽ được tải từ máy chủ
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaults();
    const d = JSON.parse(raw); const def = defaults();
    for (const k of Object.keys(def)) if (d[k] == null) d[k] = def[k];
    d.settings = { ...def.settings, ...d.settings };
    return d;
  } catch (e) { console.error(e); return defaults(); }
}
let db = load();
function save() {
  if (CLOUD) {
    if (isAdmin()) {
      db.schedule = buildSchedule();
      // v1.9.0 từng lưu link gallery ngay trong job (nhân viên đọc được) → chuyển sang "booth" chỉ quản lý
      db.jobs.forEach(j => { if ('boothId' in j) { if (j.boothId && !boothOf(j.sheetKey || j.id)) setBooth(j.sheetKey || j.id, j.boothId); delete j.boothId; } });
    }
    window.LPTB_cloud?.save(db); return;
  }
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
  catch (e) { alert('Không lưu được dữ liệu: ' + e.message); }
}
const staffById = id => db.staff.find(s => s.id === id);
const staffName = id => staffById(id)?.name || '(đã xoá)';
const pkgById = id => db.packages.find(p => p.id === id);
const bookingTotal = b => moneyIn(b.price) + moneyIn(b.extra) + moneyIn(b.backdropFee) - moneyIn(b.discount);
const tsPay = t => num(t.travelHours) * db.settings.travelRate + num(t.workHours) * db.settings.workRate;
const adjSign = a => (a.type === 'bonus' ? 1 : -1) * moneyIn(a.amount);

/* ============ Trạng thái giao diện ============ */
const ui = {
  calMonth: today().slice(0, 7), selDay: today(), jobsMode: 'cal',
  bkFilter: 'upcoming', bkSearch: '',
  tsFrom: monthStart(), tsTo: monthEnd(), tsStaff: '',
  payFrom: monthStart(), payTo: monthEnd(),
};

/* ============ Sheet (cửa sổ dưới) ============ */
function openSheet(title, html, onMount) {
  $('#sheetTitle').textContent = title;
  $('#sheetBody').innerHTML = html;
  $('#sheet').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  $('#sheetBody').scrollTop = 0;
  onMount && onMount($('#sheetBody'));
  $$('input[data-money]', $('#sheetBody')).forEach(bindMoney);
}
function closeSheet() {
  $('#sheet').classList.add('hidden'); document.body.style.overflow = '';
  document.body.classList.remove('printing-sheet');
}
function bindMoney(inp) {
  inp.value = moneyFmt(inp.value);
  inp.addEventListener('input', () => {
    const pos = inp.value.length - inp.selectionStart;
    inp.value = moneyFmt(inp.value);
    const p = Math.max(0, inp.value.length - pos); inp.setSelectionRange(p, p);
  });
}
const formData = f => { const fd = new FormData(f); const o = Object.fromEntries(fd); o._all = k => fd.getAll(k); return o; };

/* ============ Router ============ */
const TITLES = { jobs: 'Lịch chạy job', bookings: 'Lịch thuê photobooth', timesheet: 'Chấm công', payroll: 'Tính lương & kế toán', staff: 'Nhân viên', settings: 'Cài đặt', help: 'Hướng dẫn sử dụng' };
function route() {
  let tab = (location.hash || '#jobs').slice(1).split('?')[0];
  if (!isAdmin() && tab === 'bookings') tab = 'jobs';
  if (!canPay() && tab === 'payroll') tab = 'jobs';
  if (!isHQ() && tab === 'hq') tab = 'jobs';
  if (!VIEWS[tab]) tab = 'jobs';
  const fn = VIEWS[tab];
  $$('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  $('#pageTitle').textContent = TITLES[tab] || TITLES.jobs;
  $('#view').innerHTML = fn();
  VIEW_MOUNT[tab]?.();
}
function rerender() { route(); }
window.addEventListener('hashchange', () => { if (document.body.classList.contains('gate')) return; route(); window.scrollTo(0, 0); });

/* ============ VIEW: Lịch job ============ */
function jobStaffLine(j) {
  return (j.staffIds || []).map(id => { const s = staffById(id); return s ? `${esc(s.name)} (${telLink(s.phone)})` : ''; }).filter(Boolean).join(', ') || '<span class="chip warn">Chưa xếp NV</span>';
}
function jobHasTs(j) { return db.timesheets.some(t => t.jobId === j.id); }
function jobCard(j) {
  const d = parseYmd(j.date);
  const bk = j.bookingId ? db.bookings.find(b => b.id === j.bookingId) : null;
  return `<div class="card">
    <div class="list-item">
      <div class="date-badge"><div class="w">${WD[d.getDay()]}</div><div class="d">${pad(d.getDate())}</div><div class="m">Th${d.getMonth() + 1}</div></div>
      <div class="grow">
        <div class="row between"><h3>${esc(j.customer || 'Job')}</h3>${jobHasTs(j) ? '<span class="chip ok">Đã chấm công</span>' : (j.date <= today() ? '<span class="chip warn">Chưa chấm công</span>' : ((j.staffIds || []).includes(session.staffId) && !isAdmin() ? '<span class="chip ok">Lịch của bạn</span>' : ''))}</div>
        ${meetLine(j.meetTime, j.customerPhone)}
        <div class="small">📍 ${mapLink(j.location) || '<span class="muted">chưa có địa điểm</span>'}</div>
        <div class="small">📸 Chụp: <b>${esc(j.shootStart || '--:--')} – ${esc(j.shootEnd || '--:--')}</b> · Gói ${fmtH(j.packageHours)}${num(j.overtime) ? ` · <span class="chip warn">+ PS ${otLabel(j.overtime)}</span>` : ''}</div>
        ${(j.backdrops || []).length ? `<div class="small">🎨 Backdrop: ${bdChips(j.backdrops)}</div>` : ''}
        <div class="small">🚗 Xuất phát: <b>${esc(j.departTime || '--:--')}</b> · Di chuyển + setup ${fmtH(j.travelHours)}</div>
        ${machineLine(j.machines)}
        ${boothLine(boothOf(j.id), j.customer)}
        <div class="small">👥 ${(j.staffIds || []).length ? staffWithPhone(j.staffIds) : '<span class="chip warn">Chưa xếp NV</span>'}</div>
        ${bk ? `<div class="small muted">🧾 ${esc(bk.packageName || '')} · ${esc(bk.eventType || '')}</div>` : ''}
        ${j.note ? `<div class="small muted">📝 ${esc(j.note)}</div>` : ''}
        ${checkStatusLine(j.id, isAdmin() || (j.staffIds || []).includes(session.staffId))}
        <div class="btns mt">
          ${isAdmin() ? `<button class="btn sm light" data-act="editJob" data-id="${j.id}">Sửa</button>` : ''}
          ${isAdmin() || (j.staffIds || []).includes(session.staffId) ? `<button class="btn sm light" data-act="tsFromJob" data-id="${j.id}">⏱ Chấm công</button>` : ''}
          <button class="btn sm light" data-act="shareJob" data-id="${j.id}">↗ Gửi nhóm</button>
        </div>
      </div>
    </div>
  </div>`;
}
function bookingMini(b) {
  return `<div class="card" style="border-left:4px solid #d39b3a">
    <div class="row between"><h3>${esc(b.customer)}</h3><span class="chip ${BK_STATUS[b.status]?.c}">${BK_STATUS[b.status]?.t}</span></div>
    <div class="small">🧾 ${esc(b.packageName || '')} · ${esc(b.eventType || '')} · ${esc(b.shootTime || '')}${num(b.overtime) ? ` · <span class="chip warn">+ PS ${otLabel(b.overtime)}</span>` : ''}</div>
    ${(b.backdrops || []).length ? `<div class="small">🎨 Backdrop: ${bdChips(b.backdrops)}</div>` : ''}
    <div class="small">📍 ${mapLink(b.location)}</div>
    ${isAdmin() ? `<div class="btns mt"><button class="btn sm" data-act="jobFromBooking" data-id="${b.id}">+ Tạo job từ lịch thuê</button></div>`
      : '<div class="small muted mt">⏳ Lịch khách đã book – chưa xếp nhân viên</div>'}
  </div>`;
}
function bookingMiniDated(b) {
  const d = parseYmd(b.date);
  return `<div class="list-item"><div class="date-badge"><div class="w">${WD[d.getDay()]}</div><div class="d">${pad(d.getDate())}</div><div class="m">Th${d.getMonth() + 1}</div></div><div class="grow">${bookingMini(b)}</div></div>`;
}
/* ============ Lịch từ Google Trang tính (nguồn lịch chung cho chủ + nhân viên) ============ */
const SHEET_CACHE = 'lamuseptb.sheet';
const sheet = { rows: [], at: 0, error: '', loading: false, url: '' };
try { const c = JSON.parse(localStorage.getItem(SHEET_CACHE) || 'null'); if (c) Object.assign(sheet, { rows: c.rows || [], at: c.at || 0, url: c.url || '' }); } catch { }
const sheetUrl = () => String(db.settings.sheetUrl || '').trim();
const nameKey = s => norm(s).replace(/[^a-z0-9]/g, '');
function parseSheetDate(v) {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return parseExcelDate(s !== '' && isFinite(+s) ? +s : s);
}
function staffIdsFromNames(text) {
  return [...new Set(String(text || '').split(/[+,&\/]| và /i).map(nameKey).filter(Boolean)
    .map(n => db.staff.find(s => nameKey(s.name) === n)?.id).filter(Boolean))];
}
let _seCache = null, _seKey = '';
function sheetEntries() {
  if (!sheetUrl()) return [];
  const key = sheet.at + '|' + db.staff.length;
  if (_seCache && _seKey === key) return _seCache;
  // Trang tính ghi lịch theo thứ tự thời gian. Ô ngày gõ "3/1" (không có năm) bị Google tự hiểu là năm hiện tại,
  // nên lịch sang năm mới rơi về năm cũ. Dòng nào lùi > 60 ngày so với các dòng phía trên thì cộng thêm năm.
  let maxD = '';
  const fixYear = d => {
    let y = +d.slice(0, 4), out = d;
    const back = (a, b) => (new Date(b) - new Date(a)) / 864e5;
    while (maxD && back(out, maxD) > 60 && y < +maxD.slice(0, 4) + 1) { y++; out = y + d.slice(4); }
    if (!maxD || out > maxD) maxD = out;
    return out;
  };
  _seCache = [...sheet.rows].sort((a, b) => (a.row || 0) - (b.row || 0)).map(r => {
    const raw = parseSheetDate(r.date); if (!raw) return null;
    const date = fixYear(raw);
    const tm = parseVnTime(r.time);
    const dur = norm(r.duration); let hours = 0;
    if (/ngay/.test(dur)) hours = 8; else { const m = dur.match(/(\d+(?:[.,]\d+)?)/); if (m) hours = num(m[1]); }
    if (!hours && tm.start && tm.end) hours = hoursBetween(tm.start, tm.end);
    const names = String(r.staff || '').split(/[+,&\/]| và /i).map(s => s.trim()).filter(Boolean);
    return {
      // id giữ theo ngày gốc trong trang tính để không mất phần xếp NV đã lưu
      id: 'sh_' + nameKey(`${raw}${r.customer}${r.location}${tm.start}`).slice(0, 90), row: r.row, date, yearFixed: raw !== date,
      customer: String(r.customer || '').replace(/[\s-]+$/, ''), eventType: r.type || '', location: r.location || '',
      hours, shootTime: tm.start || '', shootEnd: tm.end || (tm.start && hours ? addHours(tm.start, hours) : ''),
      staffNames: names, staffIds: staffIdsFromNames(r.staff),
      overtime: round2(num(r.psMin) / 60), backdrops: bdFromText(r.backdrop || ''),
    };
  }).filter(Boolean);
  _seKey = key; return _seCache;
}
// Một lịch trong app trùng với dòng trang tính (cùng ngày + tên khách) → chỉ hiện 1 lần
function inSheet(SE, date, customer) {
  const c = nameKey(customer); if (!c || !SE.length) return false;
  return SE.some(e => { const k = nameKey(e.customer); return e.date === date && k && (c.includes(k) || k.includes(c)); });
}
async function syncSheet(force) {
  const url = sheetUrl();
  if (!url || sheet.loading) return;
  if (!force && url === sheet.url && Date.now() - sheet.at < 60000) return;
  sheet.loading = true;
  try {
    const res = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now() + (force ? '&fresh=1' : ''));
    const data = await res.json();
    if (!data.ok) throw new Error(data.error === 'unauthorized' ? 'Sai mã bí mật (key) trong link trang tính' : (data.error || 'Trang tính trả về lỗi'));
    Object.assign(sheet, { rows: data.rows || [], at: Date.now(), error: '', url });
    localStorage.setItem(SHEET_CACHE, JSON.stringify({ rows: sheet.rows, at: sheet.at, url }));
  } catch (e) { sheet.error = navigator.onLine ? (e.message || String(e)) : 'Đang mất mạng – hiển thị lịch đã lưu'; }
  sheet.loading = false;
  if (!document.body.classList.contains('gate') && !$('#sheet:not(.hidden)')) { const tab = (location.hash || '#jobs').slice(1); if (['jobs', '', 'timesheet', 'settings'].includes(tab)) route(); }
}
setInterval(() => syncSheet(), 3 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSheet(); });
function sheetStatusLine() {
  if (!sheetUrl()) return '';
  const t = sheet.at ? new Date(sheet.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '--:--';
  return `<div class="row between small mb" style="padding:0 2px">
    <span class="${sheet.error ? '' : 'muted'}" style="${sheet.error ? 'color:var(--bad)' : ''}">📗 ${sheet.loading ? 'Đang cập nhật lịch từ trang tính…' : sheet.error ? esc(sheet.error) : `Lịch từ trang tính · cập nhật ${t}`}</span>
    <button class="btn sm ghost" data-act="syncSheet">↻ Làm mới</button></div>`;
}
/* ---- Quản lý xếp NV / giờ có mặt / SĐT khách cho lịch trang tính (lưu thành job gắn sheetKey) ---- */
const MAX_STAFF = 3;
const assignOf = e => db.jobs.find(j => j.sheetKey === e.id);
// NV hiệu lực: quản lý xếp trong app > cột NV takecare trong trang tính
const entryStaff = e => { const a = assignOf(e); return a && (a.staffIds || []).length ? a.staffIds : e.staffIds; };
// Nhân viên được chấm công lịch có tên mình, hoặc lịch chưa xếp NV (chủ duyệt lại khi trả lương)
const canClockSheet = e => isAdmin() || (!!session.staffId && (entryStaff(e).includes(session.staffId)
  || (!e.staffNames.length && !(assignOf(e)?.staffIds || []).length)));
const staffWithPhone = ids => ids.map(id => { const s = staffById(id); return s ? `<span class="staff-tag">${esc(s.name)}${s.phone ? ` ${telLink(s.phone)}` : ''}</span>` : ''; }).filter(Boolean).join(' ');
const meetLine = (meet, phone) => (meet || phone) ? `<div class="meet-line">${meet ? `<span>🕒 Có mặt xuất phát: <b>${esc(meet)}</b></span>` : ''}${phone ? `<span>📞 Khách: ${telLink(phone)}</span>` : ''}</div>` : '';
function sheetCard(e) {
  const d = parseYmd(e.date);
  const a = assignOf(e);
  const done = db.timesheets.some(t => t.sheetKey === e.id && (isAdmin() || t.staffId === session.staffId));
  const canTs = canClockSheet(e);
  const ids = entryStaff(e);
  const staffLine = (a && (a.staffIds || []).length) ? staffWithPhone(a.staffIds)
    : ids.length ? staffWithPhone(ids) + (e.staffNames.length > ids.length ? ` <span class="muted">· ${esc(e.staffNames.join(' + '))}</span>` : '')
    : (e.staffNames.length ? esc(e.staffNames.join(' + ')) : '<span class="chip warn">Chưa xếp NV</span>');
  const mine = !isAdmin() && ids.includes(session.staffId);
  return `<div class="card" style="border-left:4px solid var(--ok)${mine ? ';box-shadow:0 0 0 2px var(--ok) inset' : ''}">
    <div class="list-item">
      <div class="date-badge"><div class="w">${WD[d.getDay()]}</div><div class="d">${pad(d.getDate())}</div><div class="m">Th${d.getMonth() + 1}</div></div>
      <div class="grow">
        <div class="row between"><h3>${esc(e.eventType ? e.eventType + ' ' : '')}${esc(e.customer)}</h3>${done ? '<span class="chip ok">Đã chấm công</span>' : (e.date <= today() && canTs ? '<span class="chip warn">Chưa chấm công</span>' : (mine ? '<span class="chip ok">Lịch của bạn</span>' : ''))}</div>
        ${meetLine(a?.meetTime, a?.customerPhone)}
        <div class="small">📍 ${mapLink(e.location) || '<span class="muted">chưa có địa điểm</span>'}</div>
        <div class="small">📸 Chụp: <b>${esc(e.shootTime || '--:--')} – ${esc(e.shootEnd || '--:--')}</b>${e.hours ? ' · Gói ' + fmtH(e.hours) : ''}${e.overtime ? ` · <span class="chip warn">+ PS ${otLabel(e.overtime)}</span>` : ''}</div>
        ${e.backdrops.length ? `<div class="small">🎨 Backdrop: ${bdChips(e.backdrops)}</div>` : ''}
        ${machineLine(a?.machines)}
        ${boothLine(boothOf(e.id), `${e.eventType ? e.eventType + ' ' : ''}${e.customer}`)}
        <div class="small">👥 ${staffLine}</div>
        ${a?.note ? `<div class="small muted">📝 ${esc(a.note)}</div>` : ''}
        ${checkStatusLine(e.id, canTs)}
        <div class="btns mt">
          ${isAdmin() ? `<button class="btn sm" data-act="assignSheet" data-id="${e.id}">👥 Xếp NV · giờ có mặt</button>` : ''}
          ${canTs ? `<button class="btn sm light" data-act="tsFromSheet" data-id="${e.id}">⏱ Chấm công</button>` : ''}
          <button class="btn sm light" data-act="shareSheet" data-id="${e.id}">↗ Gửi nhóm</button>
        </div>
      </div>
    </div>
  </div>`;
}
function sheetText(e) {
  const a = assignOf(e);
  const staff = entryStaff(e).map(id => { const s = staffById(id); return s ? `${s.name}${s.phone ? ' – ' + s.phone : ''}` : ''; }).filter(Boolean);
  return `📸 LỊCH ${db.settings.bizName.toUpperCase()}
🗓 ${fmtDate(e.date)}
👰 ${e.eventType ? e.eventType + ' ' : ''}${e.customer}${a?.customerPhone ? `\n📞 SĐT khách: ${a.customerPhone}` : ''}${a?.meetTime ? `\n🕒 CÓ MẶT XUẤT PHÁT: ${a.meetTime}` : ''}
📍 ${e.location}
⏰ Giờ chụp: ${e.shootTime || '--:--'} – ${e.shootEnd || '--:--'}${e.hours ? ` (gói ${fmtH(e.hours)})` : ''}${e.overtime ? ` + phát sinh ${otLabel(e.overtime)}` : ''}${e.backdrops.length ? `\n🎨 Backdrop: ${e.backdrops.map(k => bdByKey(k).n).join(', ')}` : ''}
🧭 Chỉ đường: ${e.location ? mapsDirUrl(e.location) : ''}${(a?.machines || []).length ? `\n🖨 Máy: ${a.machines.join(', ')}` : ''}
👥 Nhân viên: ${(staff.length ? staff : e.staffNames).join(', ') || '(chưa xếp)'}${boothOf(e.id) ? `\n📸 Gallery ảnh: ${boothUrl(boothOf(e.id))}` : ''}${a?.note ? `\n📝 ${a.note}` : ''}`;
}
// Giới hạn tối đa 3 NV khi tick chọn
function bindStaffLimit(body) {
  const upd = ev => {
    const boxes = $$('input[name=staffIds]', body), on = boxes.filter(b => b.checked);
    if (on.length > MAX_STAFF && ev?.target) { ev.target.checked = false; toast(`Mỗi job tối đa ${MAX_STAFF} nhân viên`); }
    const n = boxes.filter(b => b.checked).length, c = $('#staffCount', body);
    if (c) c.textContent = `Đã chọn ${n}/${MAX_STAFF}`;
  };
  ($('#f', body) || body).addEventListener('change', ev => { if (ev.target.name === 'staffIds') upd(ev); });
  upd();
}
/* ---- Máy La / Mu / Se ---- */
function machineChecks(selected = [], date = '', exceptJobId = '') {
  const used = {};
  db.jobs.filter(j => j.date === date && j.id !== exceptJobId).forEach(j => (j.machines || []).forEach(m => (used[m] = j.customer || 'job khác')));
  return `<div class="checks machine-checks">${MACHINES.map(m => `<label><input type="checkbox" name="machines" value="${m}" ${selected.includes(m) ? 'checked' : ''}>
    <span><b>Máy ${m}</b>${used[m] ? `<br><span class="chip warn" title="${esc(used[m])}">đã chạy job khác</span>` : ''}</span></label>`).join('')}</div>`;
}
const machineLine = ms => (ms || []).length ? `<div class="small">🖨 Máy: ${ms.map(m => `<span class="machine-tag">${esc(m)}</span>`).join(' ')}</div>` : '';

/* ---- BoothCMS (photoeventvn.com): gắn gallery ảnh sự kiện vào job ---- */
const BOOTH_HOME = 'https://photoeventvn.com/';
const BOOTH_EVENT = 'https://photoeventvn.com/#/event/';
// Nhận link gallery "…/#/event/4994" hoặc chỉ số "4994" → trả về số sự kiện
function boothIdFrom(v) {
  const s = String(v || '').trim(); if (!s) return '';
  const m = s.match(/event\/(\d+)/i) || s.match(/^#?(\d{1,9})$/);
  return m ? m[1] : null; // null = nhập sai định dạng
}
const boothUrl = id => id ? BOOTH_EVENT + id : '';
// Link gallery lưu riêng ở bộ sưu tập "booth" – CHỈ quản lý đọc/ghi (nhân viên không tải về, luật Firestore chặn)
const boothOf = key => isAdmin() && key ? ((db.booth || []).find(b => b.jobKey === key)?.eventId || '') : '';
function setBooth(key, eventId) {
  db.booth = db.booth || [];
  const i = db.booth.findIndex(b => b.jobKey === key);
  if (!eventId) { if (i >= 0) db.booth.splice(i, 1); }
  else if (i >= 0) db.booth[i].eventId = eventId;
  else db.booth.push({ id: uid(), jobKey: key, eventId });
}
const boothField = id => `<label>📸 Gallery ảnh BoothCMS (dán link hoặc số sự kiện)</label>
  <input name="boothEvent" inputmode="url" value="${esc(boothUrl(id))}" placeholder="https://photoeventvn.com/#/event/4994">
  <div class="hint">BoothCMS → Quản lý sự kiện → <b>Tạo QR Code</b> → Copy "Link Gallery" rồi dán vào đây.</div>`;
const boothLine = (id, title) => id ? `<div class="small booth-line">📸 <a href="${esc(boothUrl(id))}" target="_blank" rel="noopener">Xem ảnh sự kiện</a>
  <button type="button" class="btn sm ghost" data-act="shareBooth" data-id="${esc(id)}" data-title="${esc(title || '')}">📤 Gửi khách</button></div>` : '';
function readBooth(f) {
  const id = boothIdFrom(f.boothEvent?.value);
  if (id === null) { toast('Link BoothCMS không đúng – cần dạng …/#/event/1234'); f.boothEvent.focus(); return null; }
  return id;
}

/* ============ Checkin đầu ca / Checkout cuối ca (kiểm kê đồ + ảnh) ============ */
const checkOf = (jobKey, type) => (db.checks || []).find(c => c.jobKey === jobKey && c.type === type);
const CHECK_NAME = { in: 'Checkin đầu ca', out: 'Checkout cuối ca' };
// So sánh checkout với checkin → danh sách món thiếu
function checkDiff(jobKey) {
  const ci = checkOf(jobKey, 'in'), co = checkOf(jobKey, 'out');
  if (!ci || !co) return [];
  return CHECK_ITEMS.map(([k, n]) => ({ k, n, d: num(co.items?.[k]) - num(ci.items?.[k]) })).filter(x => x.d < 0);
}
function checkStatusLine(jobKey, canDo) {
  const ci = checkOf(jobKey, 'in'), co = checkOf(jobKey, 'out'), miss = checkDiff(jobKey);
  const t = c => new Date(c.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const part = (c, type) => c
    ? `<button class="chk ${type === 'out' && miss.length ? 'bad' : 'ok'}" data-act="openCheck" data-key="${esc(jobKey)}" data-type="${type}">✅ ${type === 'in' ? 'Checkin' : 'Checkout'} ${t(c)} · ${esc(c.byName || '')} · 📷${c.photoCount || 0}</button>`
    : (canDo ? `<button class="chk todo" data-act="openCheck" data-key="${esc(jobKey)}" data-type="${type}">📦 ${type === 'in' ? 'Checkin đầu ca' : 'Checkout cuối ca'}</button>`
      : `<span class="chk none">⏳ Chưa ${type === 'in' ? 'checkin' : 'checkout'}</span>`);
  return `<div class="chk-row">${part(ci, 'in')}${part(co, 'out')}</div>
    ${miss.length ? `<div class="small" style="color:var(--bad)">⚠️ Thiếu khi checkout: ${miss.map(x => `${esc(x.n)} ${-x.d}`).join(', ')}</div>` : ''}`;
}
function checkText(c, title) {
  const d = parseYmd(c.date);
  return `${CHECK_NAME[c.type]} ngày ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}${title ? `\n(${title})` : ''}
${CHECK_ITEMS.map(([k, n]) => `${n}: ${c.items?.[k] ?? ''}`).join('\n')}${c.note ? `\nGhi chú: ${c.note}` : ''}
Người kiểm: ${c.byName || ''} · ${c.photoCount || 0} ảnh trong app`;
}
// Ảnh: nén ~1000px JPEG để lưu nhẹ trên máy chủ
async function compressImage(file, max = 1100, q = 0.62) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  return c.toDataURL('image/jpeg', q);
}
// Kho ảnh: máy chủ (trực tuyến) hoặc bộ nhớ máy (offline)
const photoStore = {
  list: async key => window.LPTB_cloud?.photos ? window.LPTB_cloud.photos.list(key) : (db.photos || []).filter(p => p.jobKey === key),
  add: async p => { if (window.LPTB_cloud?.photos) return window.LPTB_cloud.photos.add(p); (db.photos = db.photos || []).push(p); save(); },
  del: async id => { if (window.LPTB_cloud?.photos) return window.LPTB_cloud.photos.del(id); db.photos = (db.photos || []).filter(p => p.id !== id); save(); },
};
function checkForm(jobKey, type, info = {}) {
  const ex = checkOf(jobKey, type), ci = type === 'out' ? checkOf(jobKey, 'in') : null;
  const items = ex?.items || (ci ? { ...ci.items } : {});
  const canEdit = isAdmin() || !!session.staffId;
  let pending = []; // ảnh mới chưa tải lên: {id, data}
  let removed = [];
  openSheet(`📦 ${CHECK_NAME[type]}`, `<form class="form" id="f">
    <div class="small"><b>${esc(info.title || '')}</b>${info.date ? ` · 🗓 ${fmtDate(info.date)}` : ''}</div>
    ${type === 'out' && !ci ? '<div class="hint" style="color:var(--warn)">⚠️ Job này chưa có checkin đầu ca.</div>' : ''}
    ${type === 'out' && ci ? '<div class="hint">Số lượng điền sẵn theo lúc checkin – sửa lại theo số thực tế mang về. Ô đỏ = bị thiếu.</div>' : '<div class="hint">Điền số lượng từng món mang đi. Món không mang để 0.</div>'}
    <div class="check-list">${CHECK_ITEMS.map(([k, n]) => `<div class="check-item" data-k="${k}">
      <span class="grow">${esc(n)}${ci ? `<span class="tiny muted"> · checkin: ${esc(ci.items?.[k] ?? 0)}</span>` : ''}</span>
      <button type="button" class="btn sm light step" data-d="-1">−</button>
      <input type="number" min="0" inputmode="numeric" name="it_${k}" value="${esc(items[k] ?? '')}" placeholder="0" ${canEdit ? '' : 'readonly'}>
      <button type="button" class="btn sm light step" data-d="1">+</button></div>`).join('')}</div>
    <label>📷 Hình ảnh ${type === 'in' ? 'checkin' : 'checkout'} * (chụp toàn bộ đồ)</label>
    <div class="photo-grid" id="photos"><div class="small muted">Đang tải ảnh…</div></div>
    ${canEdit ? `<div class="btns mt">
      <label class="btn sm">📷 Chụp ảnh<input type="file" accept="image/*" capture="environment" multiple hidden id="cam"></label>
      <label class="btn sm light">🖼 Chọn từ máy<input type="file" accept="image/*" multiple hidden id="gal"></label></div>` : ''}
    <label>Ghi chú</label><textarea name="note" placeholder="VD: 1 bóng đèn bị hỏng">${esc(ex?.note || '')}</textarea>
    <div class="calc" id="calc"></div>
    <div class="form-actions">
      ${ex ? `<button type="button" class="btn light" data-act="shareCheck" data-key="${esc(jobKey)}" data-type="${type}">↗ Gửi nhóm</button>` : ''}
      ${canEdit ? `<button class="btn" type="submit" id="saveChk">Lưu ${type === 'in' ? 'checkin' : 'checkout'}</button>` : ''}
    </div></form>`, async body => {
    const f = $('#f', body), grid = $('#photos', body);
    let saved = [];
    const draw = () => {
      const all = [...saved.filter(p => !removed.includes(p.id)), ...pending];
      grid.innerHTML = all.length ? all.map(p => `<div class="ph"><img src="${p.data}" alt="" data-zoom>${canEdit ? `<button type="button" class="ph-del" data-pid="${p.id}">✕</button>` : ''}</div>`).join('')
        : '<div class="small muted">Chưa có ảnh.</div>';
    };
    const calc = () => {
      const rows = $$('.check-item', body);
      let miss = [];
      rows.forEach(r => {
        const k = r.dataset.k, v = num($('input', r).value);
        const bad = ci && v < num(ci.items?.[k]);
        r.classList.toggle('bad', !!bad);
        if (bad) miss.push(`${CHECK_ITEMS.find(x => x[0] === k)[1]} ${num(ci.items?.[k]) - v}`);
      });
      $('#calc', body).innerHTML = ci ? (miss.length ? `<span style="color:var(--bad)">⚠️ Thiếu so với checkin: ${esc(miss.join(', '))}</span>` : '✅ Đủ đồ so với lúc checkin') : `Tổng ${rows.reduce((s, r) => s + num($('input', r).value), 0)} món`;
    };
    f.addEventListener('click', ev => {
      const st = ev.target.closest('.step'); if (st && canEdit) { const inp = $('input', st.parentElement); inp.value = Math.max(0, num(inp.value) + num(st.dataset.d)); calc(); }
      const del = ev.target.closest('.ph-del'); if (del) { const id = del.dataset.pid; if (pending.some(p => p.id === id)) pending = pending.filter(p => p.id !== id); else removed.push(id); draw(); }
      const z = ev.target.closest('[data-zoom]');
      if (z) { const ov = document.createElement('div'); ov.className = 'ph-zoom'; ov.innerHTML = `<img src="${z.src}" alt="">`; ov.onclick = () => ov.remove(); document.body.appendChild(ov); }
    });
    const addFiles = async files => {
      for (const file of files) { try { pending.push({ id: uid(), data: await compressImage(file) }); } catch { toast('Không đọc được ảnh'); } }
      draw();
    };
    $('#cam', body)?.addEventListener('change', ev => addFiles([...ev.target.files]));
    $('#gal', body)?.addEventListener('change', ev => addFiles([...ev.target.files]));
    f.addEventListener('input', calc); calc();
    try { saved = (await photoStore.list(jobKey)).filter(p => p.type === type); } catch (e) { toast('Không tải được ảnh: ' + e.message); }
    draw();
    f.onsubmit = async ev => {
      ev.preventDefault();
      const keep = saved.filter(p => !removed.includes(p.id)).length;
      if (keep + pending.length === 0) return alert('Cần chụp ít nhất 1 ảnh đồ đạc để ' + (type === 'in' ? 'checkin' : 'checkout') + '.');
      const o = formData(f), btn = $('#saveChk', body);
      btn.disabled = true; btn.textContent = 'Đang tải ảnh…';
      try {
        for (const p of pending) await photoStore.add({ id: p.id, jobKey, type, data: p.data, uid: session.uid || '', staffId: session.staffId || '', at: Date.now() });
        for (const id of removed) await photoStore.del(id);
      } catch (e) { btn.disabled = false; btn.textContent = 'Lưu'; return alert('Lỗi tải ảnh: ' + e.message); }
      const data = {
        jobKey, type, date: info.date || today(), title: info.title || '', staffId: session.staffId || '', byName: session.staffId ? staffName(session.staffId) : (session.name || 'Quản lý'),
        items: Object.fromEntries(CHECK_ITEMS.map(([k]) => [k, num(o['it_' + k])])), note: o.note.trim(), photoCount: keep + pending.length, at: Date.now(),
      };
      db.checks = db.checks || [];
      if (ex) Object.assign(db.checks.find(c => c.id === ex.id), data); else db.checks.push({ id: uid(), ...data });
      save(); closeSheet(); rerender();
      const miss = checkDiff(jobKey);
      toast(type === 'out' && miss.length ? `Đã checkout – THIẾU: ${miss.map(x => x.n + ' ' + -x.d).join(', ')}` : `Đã lưu ${CHECK_NAME[type].toLowerCase()}`);
    };
  });
}
function assignForm(entryId) {
  const e = sheetEntries().find(x => x.id === entryId); if (!e) return toast('Không tìm thấy lịch – bấm Làm mới');
  const a = assignOf(e) || {};
  const sel = (a.staffIds || []).length ? a.staffIds : e.staffIds.slice(0, MAX_STAFF);
  openSheet('👥 Xếp nhân viên đi job', `<form class="form" id="f">
    <div class="card" style="margin:10px 0 0"><b>${esc(e.eventType ? e.eventType + ' ' : '')}${esc(e.customer)}</b>
      <div class="small">🗓 ${fmtDate(e.date)} · 📸 ${esc(e.shootTime || '--:--')} – ${esc(e.shootEnd || '--:--')}</div>
      <div class="small">📍 ${mapLink(e.location) || '—'}</div></div>
    <div class="two">
      <div><label>🕒 Giờ có mặt để xuất phát</label><input type="time" name="meetTime" value="${esc(a.meetTime || '')}"></div>
      <div><label>📞 SĐT khách</label><input type="tel" name="customerPhone" inputmode="tel" value="${esc(a.customerPhone || '')}" placeholder="09xx xxx xxx"></div>
    </div>
    <div class="row between"><label>👥 Nhân viên đi job (tối đa ${MAX_STAFF})</label><span class="chip" id="staffCount"></span></div>
    ${staffChecks(sel, e.date, a.id || '')}
    ${e.staffNames.length ? `<div class="hint">Trang tính đang ghi: ${esc(e.staffNames.join(' + '))}</div>` : ''}
    <label>🖨 Máy chạy job</label>${machineChecks(a.machines || [], e.date, a.id || '')}
    ${boothField(boothOf(e.id))}
    <label>📝 Ghi chú cho nhân viên (đồ mang theo, liên hệ...)</label><textarea name="note">${esc(a.note || '')}</textarea>
    <div class="form-actions">
      ${a.id ? `<button type="button" class="btn danger" data-act="unassignSheet" data-id="${a.id}">Bỏ xếp</button>` : ''}
      <button class="btn" type="submit">Lưu & báo NV</button>
    </div></form>`, body => {
    const f = $('#f', body);
    bindStaffLimit(body);
    f.onsubmit = ev => {
      ev.preventDefault(); const o = formData(f);
      const boothId = readBooth(f); if (boothId === null) return;
      setBooth(e.id, boothId);
      const data = {
        sheetKey: e.id, fromSheet: true, date: e.date, customer: `${e.eventType ? e.eventType + ' ' : ''}${e.customer}`, location: e.location,
        shootStart: e.shootTime, shootEnd: e.shootEnd, packageHours: e.hours, overtime: e.overtime, backdrops: e.backdrops,
        staffIds: o._all('staffIds').slice(0, MAX_STAFF), meetTime: o.meetTime, customerPhone: o.customerPhone.trim(), note: o.note.trim(),
        machines: o._all('machines'),
      };
      if (a.id) Object.assign(db.jobs.find(j => j.id === a.id), data);
      else db.jobs.push({ id: uid(), createdAt: Date.now(), travelHours: db.settings.defaultTravel, departTime: '', bookingId: '', ...data });
      save(); closeSheet(); rerender(); toast('Đã xếp nhân viên – nhân viên sẽ thấy trên lịch');
    };
  });
}
function tsFromSheet(id) {
  const e = sheetEntries().find(x => x.id === id); if (!e) return toast('Không tìm thấy lịch này – bấm Làm mới');
  if (!isAdmin()) { const mine = db.timesheets.find(t => t.sheetKey === e.id && t.staffId === session.staffId); if (mine) return tsForm(mine.id); }
  const nextStaff = isAdmin() ? entryStaff(e).find(s => !db.timesheets.some(t => t.sheetKey === e.id && t.staffId === s)) : session.staffId;
  tsForm(null, {
    ...(nextStaff ? { staffId: nextStaff } : {}), date: e.date, jobId: '', sheetKey: e.id, location: e.location, fromSchedule: true,
    workStart: e.shootTime, workEnd: e.shootEnd, baseHours: hoursBetween(e.shootTime, e.shootEnd) || e.hours, overtime: e.overtime,
    note: `${e.eventType ? e.eventType + ' ' : ''}${e.customer}${e.location && !isUrl(e.location) ? ' – ' + e.location : ''}`,
  });
}
// Toàn bộ lịch hiển thị (giống nhau cho chủ & nhân viên): trang tính + job trong app + lịch thuê chưa có job
function calendarItems() {
  const SE = sheetEntries();
  return [
    ...SE.map(e => ({ type: 's', date: e.date, k: e.date + (e.shootTime || ''), mine: entryStaff(e).includes(session.staffId), html: () => sheetCard(e) })),
    ...db.jobs.filter(j => !j.sheetKey && !inSheet(SE, j.date, j.customer)).map(j => ({ type: 'j', date: j.date, k: j.date + (j.shootStart || ''), mine: (j.staffIds || []).includes(session.staffId), html: () => jobCard(j) })),
    ...bkSource().filter(b => !db.jobs.some(j => j.bookingId === b.id) && !inSheet(SE, b.date, b.customer))
      .map(b => ({ type: 'b', date: b.date, k: b.date + (b.shootTime || ''), html: () => bookingMiniDated(b) })),
  ].sort((a, b) => a.k.localeCompare(b.k));
}

const VIEWS = {};
const VIEW_MOUNT = {};

VIEWS.jobs = () => {
  const seg = `<div class="seg mb"><button data-act="jobsMode" data-v="cal" class="${ui.jobsMode === 'cal' ? 'on' : ''}">Lịch tháng</button><button data-act="jobsMode" data-v="list" class="${ui.jobsMode === 'list' ? 'on' : ''}">Danh sách sắp tới</button></div>`;
  const mineBtn = !isAdmin() && session.staffId ? `<div class="btns mb"><button class="btn sm ${ui.mineOnly ? '' : 'light'}" data-act="mineOnly">${ui.mineOnly ? '✓ ' : ''}👤 Chỉ lịch của tôi</button></div>` : '';
  const ALL = calendarItems().filter(x => !ui.mineOnly || isAdmin() || x.mine);
  if (ui.jobsMode === 'list') {
    const items = ALL.filter(x => x.date >= today());
    return pendingUsersCard() + sheetStatusLine() + seg + mineBtn + (items.length ? items.map(x => x.html()).join('') : emptyBox('📅', 'Chưa có lịch sắp tới', isAdmin() ? 'Ghi lịch vào trang tính hoặc bấm + để lên lịch job' : 'Lịch sẽ hiện ở đây khi chủ cửa hàng ghi lịch')) + (isAdmin() ? fab('newJob') : '');
  }
  const [y, m] = ui.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startOffset = (first.getDay() + 6) % 7; // Thứ 2 đầu tuần
  const start = new Date(y, m - 1, 1 - startOffset);
  const byDay = {};
  ALL.forEach(x => { (byDay[x.date] = byDay[x.date] || { s: 0, j: 0, b: 0 })[x.type]++; });
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = ymd(d); const c = byDay[k] || { s: 0, j: 0, b: 0 };
    // Mỗi job = 1 chấm (7 job trong ngày → 7 chấm). Quá 12 job thì hiện số.
    const total = c.s + c.j + c.b;
    const dots = total > 12 ? `<span class="dot-num">${total} job</span>`
      : '<span class="dot s"></span>'.repeat(c.s) + '<span class="dot"></span>'.repeat(c.j) + '<span class="dot b"></span>'.repeat(c.b);
    cells += `<div class="cal-day ${d.getMonth() !== m - 1 ? 'other' : ''} ${k === today() ? 'today' : ''} ${k === ui.selDay ? 'sel' : ''}" data-act="selDay" data-d="${k}" title="${total ? total + ' job' : ''}">${d.getDate()}<div class="cal-dots ${total > 6 ? 'many' : ''}">${dots}</div></div>`;
    if (i >= 34 && d.getMonth() !== m - 1 && (i + 1) % 7 === 0) break;
  }
  const dayItems = ALL.filter(x => x.date === ui.selDay);
  const monthName = first.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });
  return pendingUsersCard() + sheetStatusLine() + seg + mineBtn + `<div class="card">
      <div class="cal-head">
        <button class="btn sm ghost" data-act="calNav" data-v="-1">‹</button>
        <h2>${esc(monthName)}</h2>
        <button class="btn sm ghost" data-act="calNav" data-v="1">›</button>
      </div>
      <div class="cal-grid">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(x => `<div class="cal-dow">${x}</div>`).join('')}${cells}</div>
      <div class="legend" style="flex-wrap:wrap">${sheetUrl() ? '<span><span class="dot s"></span>Lịch trang tính</span>' : ''}<span><span class="dot"></span>Job trong app</span><span><span class="dot b"></span>Lịch thuê chưa có job</span></div>
    </div>
    <div class="section-title"><h2>${fmtDate(ui.selDay)}${dayItems.length ? ` <span class="chip">${dayItems.length} job</span>` : ''}</h2>${isAdmin() ? '<button class="btn sm" data-act="newJob">+ Job</button>' : ''}</div>
    ${dayItems.map(x => x.html()).join('')}
    ${!dayItems.length ? emptyBox('☕', 'Ngày trống lịch', '') : ''}
    ${isAdmin() ? fab('newJob') : ''}`;
};
function pendingUsersCard() {
  if (!CLOUD || !isAdmin()) return '';
  const p = (window.LPTB_cloud?.users || []).filter(u => u.status === 'pending');
  if (!p.length) return '';
  return `<div class="card" style="border-color:#ffe0b2;background:#fffaf2">
    <div class="row between"><b>🔔 ${p.length} người đang chờ bạn duyệt</b><a class="btn sm" href="#settings">Duyệt</a></div>
    <div class="small muted">${p.map(u => esc(u.name || u.email)).join(', ')}</div></div>`;
}
const fab = act => `<button class="fab" data-act="${act}" aria-label="Thêm">+</button>`;
const emptyBox = (icon, t, s) => `<div class="empty"><div class="big">${icon}</div><div class="bold">${esc(t)}</div><div class="small">${esc(s)}</div></div>`;

function staffChecks(selected = [], date = '', exceptJobId = '') {
  const busy = new Set(db.jobs.filter(j => j.date === date && j.id !== exceptJobId).flatMap(j => j.staffIds || []));
  const list = db.staff.filter(s => s.active || selected.includes(s.id));
  return `<div class="checks">${list.map(s => `<label><input type="checkbox" name="staffIds" value="${s.id}" ${selected.includes(s.id) ? 'checked' : ''}>
    <span>${esc(s.name)}${busy.has(s.id) ? ' <span class="chip warn">có job</span>' : ''}<br><span class="tiny muted">${esc(s.phone || '')}</span></span></label>`).join('')}</div>`;
}
function jobForm(id, preset = {}) {
  const j = id ? { ...db.jobs.find(x => x.id === id) } : {
    date: ui.selDay || today(), customer: '', location: '', departTime: '', travelHours: db.settings.defaultTravel,
    shootStart: '', packageHours: 2, shootEnd: '', staffIds: [], note: '', bookingId: '', overtime: 0, backdrops: [], meetTime: '', customerPhone: '', ...preset,
  };
  const bks = db.bookings.filter(b => b.status !== 'cancel' && (b.date >= today() || b.id === j.bookingId)).sort(byDate);
  const html = `<form class="form" id="f">
    <label>Lấy thông tin từ lịch thuê (tuỳ chọn)</label>
    <select name="bookingId"><option value="">— Không liên kết —</option>${bks.map(b => `<option value="${b.id}" ${b.id === j.bookingId ? 'selected' : ''}>${fmtDM(b.date)} · ${esc(b.customer)} · ${esc(b.packageName || '')}</option>`).join('')}</select>
    <div class="two">
      <div><label>Ngày *</label><input type="date" name="date" required value="${esc(j.date)}"></div>
      <div><label>Khách / tên job</label><input name="customer" value="${esc(j.customer)}" placeholder="VD: Cưới Hoài Phương"></div>
    </div>
    <div class="two">
      <div><label>🕒 Giờ NV có mặt xuất phát</label><input type="time" name="meetTime" value="${esc(j.meetTime || '')}"></div>
      <div><label>📞 SĐT khách</label><input type="tel" name="customerPhone" inputmode="tel" value="${esc(j.customerPhone || '')}" placeholder="09xx xxx xxx"></div>
    </div>
    <label>Địa điểm * (địa chỉ hoặc link Google Maps)</label><input name="location" required value="${esc(j.location)}" placeholder="VD: Sảnh Giao tế T2, Vinh">
    <div id="mapBox"></div>
    <div class="two">
      <div><label>Giờ xuất phát (di chuyển)</label><input type="time" name="departTime" value="${esc(j.departTime)}"></div>
      <div><label>Di chuyển + setup dự kiến (giờ)</label><input type="number" step="0.25" min="0" inputmode="decimal" name="travelHours" value="${esc(j.travelHours)}"></div>
    </div>
    <div class="three">
      <div><label>Giờ chụp</label><input type="time" name="shootStart" value="${esc(j.shootStart)}"></div>
      <div><label>Gói khách book (giờ)</label><input type="number" step="0.5" min="0" inputmode="decimal" name="packageHours" value="${esc(j.packageHours)}"></div>
      <div><label>Kết thúc</label><input type="time" name="shootEnd" value="${esc(j.shootEnd)}"></div>
    </div>
    <label>➕ Phát sinh giờ chụp</label>${overtimeSelect('overtime', j.overtime)}
    <label>🎨 Backdrop mang theo</label>${backdropChecks('backdrops', j.backdrops || [])}
    <label>🖨 Máy chạy job</label>${machineChecks(j.machines || [], j.date, id || '')}
    ${boothField(boothOf(id))}
    <div class="row between"><label>👥 Nhân viên đi làm (tối đa ${MAX_STAFF})</label><span class="chip" id="staffCount"></span></div><div id="staffBox">${staffChecks(j.staffIds, j.date, id)}</div>
    <label>Ghi chú (đồ mang theo, liên hệ...)</label><textarea name="note">${esc(j.note)}</textarea>
    <div class="calc" id="calc"></div>
    <div class="form-actions">
      ${id ? `<button type="button" class="btn danger" data-act="delJob" data-id="${id}">Xoá</button>` : ''}
      <button class="btn" type="submit">Lưu job</button>
    </div>
  </form>`;
  openSheet(id ? 'Sửa job' : 'Lên lịch job mới', html, body => {
    const f = $('#f', body);
    bindSeg(body); bindMapPreview(f.location, $('#mapBox', body)); bindStaffLimit(body);
    const calc = () => {
      const o = formData(f); const n = o._all('staffIds').length;
      const work = (hoursBetween(o.shootStart, o.shootEnd) || num(o.packageHours)) + num(o.overtime);
      const per = num(o.travelHours) * db.settings.travelRate + work * db.settings.workRate;
      $('#calc', body).innerHTML = `Dự kiến lương / người: <b>${fmtH(o.travelHours)}</b> × ${money(db.settings.travelRate)} + <b>${fmtH(work)}</b> × ${money(db.settings.workRate)} = <b>${money(per)}</b><br>Tổng ${n} NV: <b class="money">${money(per * n)}</b>`;
    };
    const setEnd = () => { if (f.shootStart.value) f.shootEnd.value = addHours(f.shootStart.value, f.packageHours.value); calc(); };
    f.shootStart.addEventListener('change', setEnd);
    f.packageHours.addEventListener('input', setEnd);
    f.date.addEventListener('change', () => { const sel = formData(f)._all('staffIds'); $('#staffBox', body).innerHTML = staffChecks(sel, f.date.value, id); });
    f.bookingId.addEventListener('change', () => {
      const b = db.bookings.find(x => x.id === f.bookingId.value); if (!b) return;
      f.date.value = b.date; f.customer.value = `${b.eventType ? b.eventType + ' ' : ''}${b.customer}`; f.location.value = b.location || '';
      f.location.dispatchEvent(new Event('input'));
      f.shootStart.value = b.shootTime || ''; f.packageHours.value = b.hours || 0; setEnd();
      $$('input[name=backdrops]', body).forEach(c => (c.checked = (b.backdrops || []).includes(c.value)));
      const ot = num(b.overtime); f.overtime.value = ot; $$('.ot-seg button', body).forEach(x => x.classList.toggle('on', num(x.dataset.v) === ot));
      $('#staffBox', body).innerHTML = staffChecks(formData(f)._all('staffIds'), b.date, id);
    });
    f.addEventListener('input', calc); f.addEventListener('change', calc); calc();
    f.onsubmit = e => {
      e.preventDefault();
      const o = formData(f);
      const boothId = readBooth(f); if (boothId === null) return;
      const data = {
        date: o.date, customer: o.customer.trim(), location: o.location.trim(), departTime: o.departTime,
        travelHours: num(o.travelHours), shootStart: o.shootStart, packageHours: num(o.packageHours),
        shootEnd: o.shootEnd || addHours(o.shootStart, o.packageHours), staffIds: o._all('staffIds').slice(0, MAX_STAFF), note: o.note.trim(), bookingId: o.bookingId,
        overtime: num(o.overtime), backdrops: o._all('backdrops'), meetTime: o.meetTime, customerPhone: o.customerPhone.trim(), machines: o._all('machines'),
      };
      const jobId = id || uid();
      if (id) Object.assign(db.jobs.find(x => x.id === id), data);
      else db.jobs.push({ id: jobId, createdAt: Date.now(), ...data });
      setBooth(jobId, boothId);
      if (data.bookingId) { const b = db.bookings.find(x => x.id === data.bookingId); if (b && b.status === 'hold') b.status = 'deposit'; }
      save(); closeSheet(); ui.selDay = data.date; ui.calMonth = data.date.slice(0, 7); rerender(); toast('Đã lưu job');
    };
  });
}
function jobText(j) {
  const staff = (j.staffIds || []).map(id => { const s = staffById(id); return s ? `${s.name}${s.phone ? ' – ' + s.phone : ''}` : ''; }).filter(Boolean);
  return `📸 JOB ${db.settings.bizName.toUpperCase()}
🗓 ${fmtDate(j.date)}
👰 ${j.customer || ''}${j.customerPhone ? `\n📞 SĐT khách: ${j.customerPhone}` : ''}${j.meetTime ? `\n🕒 CÓ MẶT XUẤT PHÁT: ${j.meetTime}` : ''}
📍 ${j.location || ''}
🚗 Xuất phát: ${j.departTime || '--:--'} (di chuyển + setup ${fmtH(j.travelHours)})
⏰ Giờ chụp: ${j.shootStart || '--:--'} – ${j.shootEnd || '--:--'} (gói ${fmtH(j.packageHours)})${num(j.overtime) ? ` + phát sinh ${otLabel(j.overtime)}` : ''}${(j.backdrops || []).length ? `\n🎨 Backdrop: ${j.backdrops.map(k => bdByKey(k)?.n).filter(Boolean).join(', ')}` : ''}
🧭 Chỉ đường: ${j.location ? mapsDirUrl(j.location) : ''}${(j.machines || []).length ? `\n🖨 Máy: ${j.machines.join(', ')}` : ''}
👥 Nhân viên:
${staff.map(s => '  • ' + s).join('\n') || '  (chưa xếp)'}${boothOf(j.id) ? '\n📸 Gallery ảnh: ' + boothUrl(boothOf(j.id)) : ''}${j.note ? '\n📝 ' + j.note : ''}`;
}

/* ============ VIEW: Lịch thuê ============ */
VIEWS.bookings = () => {
  const q = norm(ui.bkSearch);
  let list = db.bookings.slice();
  if (ui.bkFilter === 'upcoming') list = list.filter(b => b.date >= today() && b.status !== 'cancel');
  if (ui.bkFilter === 'past') list = list.filter(b => b.date < today());
  if (ui.bkFilter === 'debt') list = list.filter(b => b.status !== 'cancel' && bookingTotal(b) - moneyIn(b.deposit) - moneyIn(b.paid) > 0 && b.date < today());
  if (q) list = list.filter(b => norm([b.customer, b.phone, b.location, b.packageName, b.note].join(' ')).includes(q));
  list.sort(byDate); if (ui.bkFilter !== 'upcoming') list.reverse();
  const upcoming = db.bookings.filter(b => b.date >= today() && b.status !== 'cancel');
  const segBtn = (v, t) => `<button data-act="bkFilter" data-v="${v}" class="${ui.bkFilter === v ? 'on' : ''}">${t}</button>`;
  return `<div class="stats">
      <div class="stat"><div class="k">Lịch sắp tới</div><div class="v">${upcoming.length}</div></div>
      <div class="stat"><div class="k">Doanh thu sắp tới</div><div class="v money">${money(upcoming.reduce((s, b) => s + bookingTotal(b), 0))}</div></div>
    </div>
    <div class="seg mb">${segBtn('upcoming', 'Sắp tới')}${segBtn('past', 'Đã qua')}${segBtn('debt', 'Còn nợ')}${segBtn('all', 'Tất cả')}</div>
    <input class="search" id="bkSearch" placeholder="🔍 Tìm khách, SĐT, địa điểm..." value="${esc(ui.bkSearch)}">
    <div class="btns mb"><button class="btn sm light" data-act="importXlsx">📥 Nhập từ file Excel lịch thuê</button></div>
    <div id="bkList">${list.length ? list.map(bookingCard).join('') : emptyBox('📝', 'Chưa có lịch thuê', 'Bấm + để thêm lịch khách book')}</div>
    ${fab('newBooking')}`;
};
VIEW_MOUNT.bookings = () => {
  const inp = $('#bkSearch');
  inp?.addEventListener('input', () => { ui.bkSearch = inp.value; const pos = inp.selectionStart; rerender(); const n = $('#bkSearch'); n.focus(); n.setSelectionRange(pos, pos); });
};
function bookingCard(b) {
  const d = parseYmd(b.date); const total = bookingTotal(b); const remain = total - moneyIn(b.deposit) - moneyIn(b.paid);
  const job = db.jobs.find(j => j.bookingId === b.id);
  return `<div class="card">
    <div class="list-item">
      <div class="date-badge"><div class="w">${WD[d.getDay()]}</div><div class="d">${pad(d.getDate())}</div><div class="m">${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}</div></div>
      <div class="grow">
        <div class="row between"><h3>${esc(b.customer)}</h3><span class="chip ${BK_STATUS[b.status]?.c}">${BK_STATUS[b.status]?.t}</span></div>
        <div class="small">${b.phone ? '📞 ' + telLink(b.phone) + ' · ' : ''}🎉 ${esc(b.eventType || '')}</div>
        <div class="small">🧾 ${esc(b.packageName || '—')}${b.hours ? ' · ' + fmtH(b.hours) : ''}${b.shootTime ? ' · ⏰ ' + esc(b.shootTime) : ''}${num(b.overtime) ? ` · <span class="chip warn">+ PS ${otLabel(b.overtime)}</span>` : ''}</div>
        ${(b.backdrops || []).length ? `<div class="small">🎨 Thuê backdrop: ${bdChips(b.backdrops)}</div>` : ''}
        <div class="small">📍 ${mapLink(b.location) || '<span class="muted">—</span>'}</div>
        <div class="small">💵 Tổng <b class="money">${money(total)}</b> · Cọc ${money(b.deposit)} · ${remain > 0 ? `<span style="color:var(--bad)">Còn ${money(remain)}</span>` : '<span style="color:var(--ok)">Đã đủ</span>'}</div>
        ${b.note ? `<div class="small muted">📝 ${esc(b.note)}</div>` : ''}
        <div class="btns mt">
          <button class="btn sm light" data-act="editBooking" data-id="${b.id}">Sửa</button>
          ${job ? `<button class="btn sm light" data-act="gotoJob" data-id="${job.id}">📅 Xem job</button>` : (b.status !== 'cancel' ? `<button class="btn sm" data-act="jobFromBooking" data-id="${b.id}">+ Tạo job</button>` : '')}
          <button class="btn sm light" data-act="shareBooking" data-id="${b.id}">↗ Gửi khách</button>
        </div>
      </div>
    </div>
  </div>`;
}
function pkgOptions(sel) {
  return SERVICES.map(sv => {
    const ps = db.packages.filter(p => p.service === sv); if (!ps.length) return '';
    return `<optgroup label="${esc(sv)}">${ps.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)} – ${money(p.price)}</option>`).join('')}</optgroup>`;
  }).join('') + db.packages.filter(p => !SERVICES.includes(p.service)).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}
function bookingForm(id) {
  const b = id ? { ...db.bookings.find(x => x.id === id) } : {
    customer: '', phone: '', date: ui.selDay >= today() ? ui.selDay : today(), shootTime: '', eventType: 'Cưới', packageId: '', packageName: '',
    hours: 2, location: '', price: 0, extra: 0, discount: 0, deposit: 0, paid: 0, status: 'hold', note: '', overtime: 0, backdrops: [],
  };
  const bdPrice = moneyIn(db.settings.backdropPrice) || 500000;
  const html = `<form class="form" id="f">
    <div class="two">
      <div><label>Tên khách *</label><input name="customer" required value="${esc(b.customer)}"></div>
      <div><label>SĐT / Zalo</label><input name="phone" type="tel" inputmode="tel" value="${esc(b.phone)}"></div>
    </div>
    <div class="two">
      <div><label>Ngày thuê *</label><input type="date" name="date" required value="${esc(b.date)}"></div>
      <div><label>Giờ chụp</label><input type="time" name="shootTime" value="${esc(b.shootTime)}"></div>
    </div>
    <div id="conflict" class="hint"></div>
    <div class="two">
      <div><label>Loại tiệc</label><select name="eventType">${EVENT_TYPES.map(t => `<option ${t === b.eventType ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label>Thời lượng (giờ)</label><input type="number" step="0.5" min="0" inputmode="decimal" name="hours" value="${esc(b.hours)}"></div>
    </div>
    <label>Dịch vụ / gói</label>
    <select name="packageId"><option value="">— Chọn gói —</option>${pkgOptions(b.packageId)}</select>
    <input name="packageName" class="mt" placeholder="Tên gói hiển thị" value="${esc(b.packageName)}">
    <label>Địa điểm (địa chỉ hoặc link Google Maps)</label><input name="location" value="${esc(b.location)}">
    <div id="mapBox"></div>
    <label>➕ Khách phát sinh thêm giờ chụp</label>${overtimeSelect('overtime', b.overtime)}
    <label>🎨 Thuê backdrop – ${money(bdPrice)}/màu/buổi</label>${backdropChecks('backdrops', b.backdrops || [])}
    <div id="bdWarn" class="hint"></div>
    <div class="two">
      <div><label>Giá gói (đ)</label><input name="price" inputmode="numeric" data-money value="${esc(b.price)}"></div>
      <div><label>Tiền phát sinh giờ / thêm (đ)</label><input name="extra" inputmode="numeric" data-money value="${esc(b.extra)}"></div>
    </div>
    <div class="two">
      <div><label>Giảm giá (đ)</label><input name="discount" inputmode="numeric" data-money value="${esc(b.discount)}"></div>
      <div><label>Đã cọc (đ)</label><input name="deposit" inputmode="numeric" data-money value="${esc(b.deposit)}"></div>
    </div>
    <div class="two">
      <div><label>Đã thanh toán thêm (đ)</label><input name="paid" inputmode="numeric" data-money value="${esc(b.paid)}"></div>
      <div><label>Trạng thái</label><select name="status">${Object.entries(BK_STATUS).map(([k, v]) => `<option value="${k}" ${k === b.status ? 'selected' : ''}>${v.t}</option>`).join('')}</select></div>
    </div>
    <label>Ghi chú (phát sinh giờ, yêu cầu khách...)</label><textarea name="note">${esc(b.note)}</textarea>
    <div class="calc" id="calc"></div>
    <div class="form-actions">
      ${id ? `<button type="button" class="btn danger" data-act="delBooking" data-id="${id}">Xoá</button>` : ''}
      <button class="btn" type="submit">Lưu lịch thuê</button>
    </div>
  </form>`;
  openSheet(id ? 'Sửa lịch thuê' : 'Thêm lịch thuê', html, body => {
    const f = $('#f', body);
    bindSeg(body); bindMapPreview(f.location, $('#mapBox', body));
    const calc = () => {
      const bds = formData(f)._all('backdrops'), bdFee = bds.length * bdPrice;
      const total = moneyIn(f.price.value) + moneyIn(f.extra.value) + bdFee - moneyIn(f.discount.value);
      const remain = total - moneyIn(f.deposit.value) - moneyIn(f.paid.value);
      $('#calc', body).innerHTML = `${bds.length ? `Backdrop: ${bds.length} × ${money(bdPrice)} = ${money(bdFee)}<br>` : ''}${num(f.overtime.value) ? `Phát sinh: +${otLabel(f.overtime.value)} chụp (nhớ nhập tiền phát sinh)<br>` : ''}Tổng tiền: <b>${money(total)}</b><br>Khách còn phải trả: <b style="color:${remain > 0 ? 'var(--bad)' : 'var(--ok)'}">${money(remain)}</b>`;
      const same = db.bookings.filter(x => x.date === f.date.value && x.id !== id && x.status !== 'cancel');
      $('#conflict', body).innerHTML = same.length ? `⚠️ Ngày này đã có ${same.length} lịch: ${same.map(x => esc(x.customer) + (x.shootTime ? ' (' + esc(x.shootTime) + ')' : '')).join(', ')}` : '';
      // Cảnh báo trùng màu backdrop cùng ngày
      const clash = bds.filter(k => same.some(x => (x.backdrops || []).includes(k)));
      $('#bdWarn', body).innerHTML = clash.length ? `<span style="color:var(--bad)">⚠️ Backdrop ${clash.map(k => bdByKey(k).n).join(', ')} đã cho thuê ở lịch khác cùng ngày.</span>` : '';
    };
    f.packageId.addEventListener('change', () => {
      const p = pkgById(f.packageId.value); if (!p) return;
      f.packageName.value = `${p.service} – ${p.name}`; f.price.value = moneyFmt(p.price); if (p.hours) f.hours.value = p.hours; calc();
    });
    f.addEventListener('input', calc); f.addEventListener('change', calc); calc();
    f.onsubmit = e => {
      e.preventDefault();
      const o = formData(f);
      const data = {
        customer: o.customer.trim(), phone: o.phone.trim(), date: o.date, shootTime: o.shootTime, eventType: o.eventType,
        packageId: o.packageId, packageName: o.packageName.trim(), hours: num(o.hours), location: o.location.trim(),
        price: moneyIn(o.price), extra: moneyIn(o.extra), discount: moneyIn(o.discount), deposit: moneyIn(o.deposit), paid: moneyIn(o.paid),
        status: o.status, note: o.note.trim(),
        overtime: num(o.overtime), backdrops: o._all('backdrops'), backdropFee: o._all('backdrops').length * bdPrice,
      };
      if (id) Object.assign(db.bookings.find(x => x.id === id), data);
      else db.bookings.push({ id: uid(), createdAt: Date.now(), ...data });
      save(); closeSheet(); rerender(); toast('Đã lưu lịch thuê');
    };
  });
}
function bookingText(b) {
  const total = bookingTotal(b);
  return `🎞 ${db.settings.bizName.toUpperCase()} – XÁC NHẬN LỊCH
Khách: ${b.customer}
Ngày: ${fmtDate(b.date)}${b.shootTime ? ' – ' + b.shootTime : ''}
Địa điểm: ${b.location || ''}
Gói: ${b.packageName || ''}${b.hours ? ' (' + fmtH(b.hours) + ')' : ''}${num(b.overtime) ? `\nPhát sinh: +${otLabel(b.overtime)} chụp` : ''}${(b.backdrops || []).length ? `\nThuê backdrop: ${b.backdrops.map(k => bdByKey(k)?.n).filter(Boolean).join(', ')} (${money(b.backdropFee)})` : ''}
Tổng: ${money(total)}
Đã cọc: ${money(b.deposit)}
Còn lại: ${money(total - moneyIn(b.deposit) - moneyIn(b.paid))}
Cảm ơn quý khách đã tin chọn ${db.settings.bizName}!${db.settings.phone ? '\nHotline: ' + db.settings.phone : ''}`;
}

/* ============ VIEW: Chấm công ============ */
function tsFiltered(from, to, staffId) {
  return db.timesheets.filter(t => inRange(t.date, from, to) && (!staffId || t.staffId === staffId));
}
function staffSelect(name, sel, allLabel) {
  return `<select name="${name}" id="${name}">${allLabel ? `<option value="">${allLabel}</option>` : ''}${db.staff.filter(s => s.active || s.id === sel).map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`;
}
VIEWS.timesheet = () => {
  const list = tsFiltered(ui.tsFrom, ui.tsTo, ui.tsStaff).sort((a, b) => b.date.localeCompare(a.date) || (b.workStart || '').localeCompare(a.workStart || ''));
  const tH = list.reduce((s, t) => s + num(t.travelHours), 0), wH = list.reduce((s, t) => s + num(t.workHours), 0);
  const pending = db.jobs.filter(j => !j.sheetKey && inRange(j.date, ui.tsFrom, ui.tsTo) && j.date <= today() && !jobHasTs(j) && (j.staffIds || []).length
    && (isAdmin() || j.staffIds.includes(session.staffId)));
  // Lịch trang tính đã chạy trong 45 ngày gần đây mà chưa chấm công (không phụ thuộc bộ lọc tháng)
  const from45 = ymd(new Date(Date.now() - 45 * 864e5));
  const pendingSheet = sheetEntries().filter(e => e.date >= from45 && e.date <= today()
    && (isAdmin() ? !db.timesheets.some(t => t.sheetKey === e.id)
      : canClockSheet(e) && !db.timesheets.some(t => t.sheetKey === e.id && t.staffId === session.staffId)))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.shootTime || '').localeCompare(a.shootTime || ''));
  const noProfile = !isAdmin() && !session.staffId ? '<div class="card" style="border-color:#f8cdc9;background:#fdf3f2">⚠️ Tài khoản của bạn chưa được gắn với hồ sơ nhân viên. Hãy báo chủ cửa hàng để chấm công được.</div>' : '';
  return noProfile + `<div class="filters">
      <input type="date" id="tsFrom" value="${ui.tsFrom}"><input type="date" id="tsTo" value="${ui.tsTo}">
    </div>
    ${isAdmin() ? `<div class="filters" style="grid-template-columns:1fr">${staffSelect('tsStaff', ui.tsStaff, 'Tất cả nhân viên')}</div>` : ''}
    <div class="stats">
      <div class="stat"><div class="k">Di chuyển + setup</div><div class="v">${fmtH(tH)}</div>${canPay() ? `<div class="tiny muted">× ${money(db.settings.travelRate)}/h</div>` : ''}</div>
      <div class="stat"><div class="k">Giờ làm</div><div class="v">${fmtH(wH)}</div>${canPay() ? `<div class="tiny muted">× ${money(db.settings.workRate)}/h</div>` : ''}</div>
      ${canPay() ? `<div class="stat hl" style="grid-column:1/-1"><div class="k">Thành tiền (${list.length} lượt)</div><div class="v money">${money(list.reduce((s, t) => s + tsPay(t), 0))}</div></div>`
      : `<div class="stat" style="grid-column:1/-1"><div class="k">Số lượt chấm công</div><div class="v">${list.length}</div></div>`}
    </div>
    ${pending.length + pendingSheet.length ? `<div class="card" style="border-color:#ffe0b2;background:#fffaf2"><b>⏱ ${pending.length + pendingSheet.length} lịch đã chạy chưa chấm công</b>
      <div class="tiny muted">${isAdmin() ? '45 ngày gần đây' : 'Lịch có tên bạn hoặc chưa ghi tên NV – chỉ chấm công lịch bạn đã đi làm'}</div>
      ${pending.map(j => `<div class="row between mt"><span class="small">${fmtDM(j.date)} · ${esc(j.customer || j.location)}</span><button class="btn sm" data-act="tsFromJob" data-id="${j.id}">Chấm công</button></div>`).join('')}
      ${pendingSheet.slice(0, ui.tsShowAll ? 999 : 12).map(e => `<div class="row between mt"><span class="small">📗 <b>${fmtDM(e.date)}</b>${e.shootTime ? ' ' + esc(e.shootTime) : ''} · ${esc(e.eventType ? e.eventType + ' ' : '')}${esc(e.customer)}${e.location ? ` <span class="muted">– ${esc(e.location)}</span>` : ''}</span><button class="btn sm" data-act="tsFromSheet" data-id="${e.id}">Chấm công</button></div>`).join('')}
      ${pendingSheet.length > 12 && !ui.tsShowAll ? `<button class="btn sm ghost mt" data-act="tsShowAll">Xem tất cả ${pendingSheet.length} lịch</button>` : ''}</div>` : ''}
    ${list.length ? list.map(tsCard).join('') : emptyBox('⏱', 'Chưa có chấm công trong khoảng này', 'Bấm + để chấm công, hoặc chấm từ job')}
    ${fab('newTs')}`;
};
VIEW_MOUNT.timesheet = () => {
  $('#tsFrom').onchange = e => { ui.tsFrom = e.target.value; rerender(); };
  $('#tsTo').onchange = e => { ui.tsTo = e.target.value; rerender(); };
  if ($('#tsStaff')) $('#tsStaff').onchange = e => { ui.tsStaff = e.target.value; rerender(); };
};
// Chi tiết 1 lượt chấm công (hỗ trợ cả dữ liệu cũ chỉ có travelHours)
function tsParts(t) {
  const hasNew = t.goMin != null || t.backMin != null || t.setupHours != null;
  const setup = hasNew ? num(t.setupHours) : null;
  const ot = num(t.overtime);
  return { hasNew, setup, go: num(t.goMin), back: num(t.backMin), ot, base: round2(num(t.workHours) - ot) };
}
const fmtMin = m => { m = Math.round(num(m)); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ''}` : `${m}'`; };
function tsCard(t) {
  const j = t.jobId ? db.jobs.find(x => x.id === t.jobId) : null;
  const P = tsParts(t);
  return `<div class="card" data-act="editTs" data-id="${t.id}" style="cursor:pointer">
    <div class="row between"><div><b>${esc(staffName(t.staffId))}</b> <span class="muted small">· ${fmtDate(t.date)}</span></div>
      ${canPay() ? `<div class="money bold">${money(tsPay(t))}</div>` : ''}</div>
    <div class="small muted">${j ? '📸 ' + esc(j.customer || j.location) : (t.note ? '📝 ' + esc(t.note) : 'Không gắn job')}</div>
    <div class="small">${P.hasNew
      ? `🛠 Setup ${fmtH(P.setup)} · 🚗 đi ${fmtMin(P.go)} + về ${fmtMin(P.back)} · 📸 ${fmtH(P.base)}${P.ot ? ` <span class="chip warn">+PS ${otLabel(P.ot)}</span>` : ''}`
      : `🚗 ${fmtH(t.travelHours)} di chuyển + setup · ⏰ ${fmtH(t.workHours)} làm`} ${t.workStart ? `(${esc(t.workStart)}–${esc(t.workEnd)})` : ''}
      ${t.paid ? '<span class="chip ok">Đã trả</span>' : ''}</div>
  </div>`;
}
/* Chấm công: Setup máy +1 tiếng (cố định) · Di chuyển = Google Maps lúc đi + lúc về · Giờ làm = giờ chụp theo lịch + phát sinh */
function tsForm(id, preset = {}) {
  if (!isAdmin() && !session.staffId) return toast('Tài khoản chưa gắn hồ sơ nhân viên – báo chủ cửa hàng');
  const S = db.settings;
  let t;
  if (id) {
    t = { ...db.timesheets.find(x => x.id === id) };
    const P = tsParts(t);
    if (!P.hasNew) { // dữ liệu cũ: quy đổi sang dạng mới
      t.setupHours = Math.min(num(t.travelHours), num(S.setupHours) || 1);
      t.goMin = Math.round(Math.max(0, num(t.travelHours) - t.setupHours) * 60); t.backMin = 0;
    }
    t.overtime = P.ot; t.baseHours = P.base;
  } else {
    t = {
      staffId: isAdmin() ? (ui.tsStaff || db.staff.find(s => s.active)?.id || '') : session.staffId, date: today(), jobId: '', location: '',
      setupHours: num(S.setupHours) || 1, goMin: '', backMin: '', workStart: '', workEnd: '', baseHours: 0, overtime: 0, note: '', ...preset,
    };
  }
  if (!isAdmin() && t.paid) return toast('Lượt này đã được trả lương – không sửa được nữa');
  // Nhân viên: giờ chụp lấy theo lịch, không tự sửa (trừ khi lịch chưa ghi giờ)
  const lockWork = !isAdmin() && (t.fromSchedule || t.sheetKey || t.jobId) && num(t.baseHours) > 0;
  const jobs = db.jobs.filter(j => (j.date >= ymd(new Date(Date.now() - 62 * 864e5)) && (isAdmin() || (j.staffIds || []).includes(session.staffId))) || j.id === t.jobId).sort(byDate).reverse();
  const html = `<form class="form" id="f">
    <label>Nhân viên *</label>${isAdmin() ? staffSelect('staffId', t.staffId) : `<input type="hidden" name="staffId" value="${esc(session.staffId)}"><div class="bold">${esc(staffName(session.staffId))}</div>`}
    <div class="two">
      <div><label>Ngày làm *</label><input type="date" name="date" required value="${esc(t.date)}"></div>
      <div><label>Job (trong app)</label><select name="jobId"><option value="">— Không —</option>${jobs.map(j => `<option value="${j.id}" ${j.id === t.jobId ? 'selected' : ''}>${fmtDM(j.date)} · ${esc(j.customer || j.location)}</option>`).join('')}</select></div>
    </div>
    ${t.note ? `<div class="small mt">📸 <b>${esc(t.note)}</b></div>` : ''}

    <div class="ts-block">
      <div class="ts-title">🛠 Setup máy${canPay() ? ` <span class="muted tiny">· ${money(S.travelRate)}/giờ</span>` : ''}</div>
      ${isAdmin() ? `<div class="row"><input type="number" name="setupHours" step="0.25" min="0" inputmode="decimal" value="${esc(t.setupHours)}" style="max-width:110px"><span class="small muted">giờ (quy định: +${fmtH(S.setupHours || 1)})</span></div>`
      : `<input type="hidden" name="setupHours" value="${esc(t.setupHours)}"><div class="small">Cộng cố định <b>+${fmtH(t.setupHours)}</b> cho mỗi job</div>`}
    </div>

    <div class="ts-block">
      <div class="ts-title">🚗 Di chuyển – theo Google Maps${canPay() ? ` <span class="muted tiny">· ${money(S.travelRate)}/giờ</span>` : ''}</div>
      <label>Địa điểm job</label><input name="location" value="${esc(t.location || '')}" placeholder="Địa chỉ hoặc link Google Maps">
      <div id="mapBox"></div>
      <div class="two">
        <div><label>Lúc đi (phút) *</label><input type="number" name="goMin" min="0" step="1" inputmode="numeric" value="${esc(t.goMin)}" placeholder="VD: 35"></div>
        <div><label>Lúc về (phút) *</label><input type="number" name="backMin" min="0" step="1" inputmode="numeric" value="${esc(t.backMin)}" placeholder="VD: 35"></div>
      </div>
      <div class="hint">Bấm <b>🧭 Chỉ đường</b> để mở Google Maps, xem thời gian lái xe lúc đi và lúc về rồi điền vào (đơn vị phút).</div>
    </div>

    <div class="ts-block">
      <div class="ts-title">📸 Giờ làm – theo giờ chụp trên lịch${canPay() ? ` <span class="muted tiny">· ${money(S.workRate)}/giờ</span>` : ''}</div>
      <div class="three">
        <div><input type="time" name="workStart" value="${esc(t.workStart)}" ${lockWork ? 'readonly' : ''}><div class="hint">Bắt đầu</div></div>
        <div><input type="time" name="workEnd" value="${esc(t.workEnd)}" ${lockWork ? 'readonly' : ''}><div class="hint">Kết thúc</div></div>
        <div><input type="number" name="baseHours" step="0.25" min="0" inputmode="decimal" value="${esc(t.baseHours)}" ${lockWork ? 'readonly' : ''}><div class="hint">Số giờ chụp</div></div>
      </div>
      ${lockWork ? '<div class="hint">🔒 Lấy theo giờ chụp ghi trên lịch.</div>' : ''}
      <label>➕ Khách phát sinh thêm giờ chụp</label>
      ${overtimeSelect('overtime', t.overtime)}
    </div>

    <label>Ghi chú</label><textarea name="note">${esc(t.note)}</textarea>
    <div class="calc" id="calc"></div>
    <div class="form-actions">
      ${id ? `<button type="button" class="btn danger" data-act="delTs" data-id="${id}">Xoá</button>` : ''}
      <button class="btn" type="submit">Lưu chấm công</button>
    </div>
  </form>`;
  openSheet(id ? 'Sửa chấm công' : '⏱ Chấm công sau job', html, body => {
    const f = $('#f', body);
    bindSeg(body); bindMapPreview(f.location, $('#mapBox', body));
    const vals = () => {
      const setup = num(f.setupHours.value), go = num(f.goMin.value), back = num(f.backMin.value);
      const travelH = round2(setup + (go + back) / 60);
      const base = num(f.baseHours.value), ot = num(f.overtime.value), workH = round2(base + ot);
      return { setup, go, back, travelH, base, ot, workH };
    };
    const calc = () => {
      const v = vals();
      const line1 = `🛠 Setup ${fmtH(v.setup)} + 🚗 đi ${fmtMin(v.go)} + về ${fmtMin(v.back)} = <b>${fmtH(v.travelH)}</b>`;
      const line2 = `📸 Chụp ${fmtH(v.base)}${v.ot ? ` + phát sinh ${otLabel(v.ot)}` : ''} = <b>${fmtH(v.workH)}</b>`;
      $('#calc', body).innerHTML = canPay()
        ? `${line1} × ${money(S.travelRate)} = ${money(v.travelH * S.travelRate)}<br>${line2} × ${money(S.workRate)} = ${money(v.workH * S.workRate)}<br>Thành tiền: <b class="money">${money(v.travelH * S.travelRate + v.workH * S.workRate)}</b>`
        : `${line1}<br>${line2}`;
    };
    const setH = () => { if (!lockWork && f.workStart.value && f.workEnd.value) f.baseHours.value = hoursBetween(f.workStart.value, f.workEnd.value); calc(); };
    f.workStart.addEventListener('change', setH); f.workEnd.addEventListener('change', setH);
    f.jobId.addEventListener('change', () => {
      const j = db.jobs.find(x => x.id === f.jobId.value); if (!j) return;
      f.date.value = j.date; f.location.value = j.location || ''; f.location.dispatchEvent(new Event('input'));
      f.workStart.value = j.shootStart || ''; f.workEnd.value = j.shootEnd || '';
      f.baseHours.value = hoursBetween(j.shootStart, j.shootEnd) || j.packageHours || 0; calc();
    });
    f.addEventListener('input', calc); calc();
    f.onsubmit = e => {
      e.preventDefault(); const o = formData(f);
      if (!o.staffId) return alert('Chọn nhân viên');
      if (o.goMin === '' || o.backMin === '') return alert('Nhập thời gian di chuyển lúc đi và lúc về (xem trên Google Maps).');
      const v = vals();
      const data = {
        staffId: o.staffId, date: o.date, jobId: o.jobId, sheetKey: o.jobId ? '' : (t.sheetKey || ''), location: o.location.trim(),
        setupHours: v.setup, goMin: v.go, backMin: v.back, travelHours: v.travelH,
        workStart: o.workStart, workEnd: o.workEnd, overtime: v.ot, workHours: v.workH, note: o.note.trim(),
      };
      if (id) Object.assign(db.timesheets.find(x => x.id === id), data);
      else db.timesheets.push({ id: uid(), createdAt: Date.now(), paid: false, ...data });
      save(); closeSheet();
      if (data.date < ui.tsFrom) ui.tsFrom = monthStart(parseYmd(data.date));
      if (data.date > ui.tsTo) ui.tsTo = monthEnd(parseYmd(data.date));
      if (location.hash !== '#timesheet') location.hash = '#timesheet'; else rerender();
      toast('Đã lưu chấm công');
    };
  });
}
function tsFromJob(jobId) {
  const j = db.jobs.find(x => x.id === jobId); if (!j) return;
  if (!isAdmin()) { const mine = db.timesheets.find(t => t.jobId === j.id && t.staffId === session.staffId); if (mine) return tsForm(mine.id); }
  const nextStaff = isAdmin() ? (j.staffIds || []).find(s => !db.timesheets.some(t => t.jobId === j.id && t.staffId === s)) : session.staffId;
  tsForm(null, {
    ...(nextStaff ? { staffId: nextStaff } : {}), date: j.date, jobId: j.id, location: j.location || '', fromSchedule: true,
    workStart: j.shootStart, workEnd: j.shootEnd, baseHours: hoursBetween(j.shootStart, j.shootEnd) || num(j.packageHours), overtime: num(j.overtime),
    note: j.customer || '',
  });
}

/* ============ VIEW: Lương & kế toán ============ */
function payrollData(from, to) {
  const rows = db.staff.map(s => {
    const ts = tsFiltered(from, to, s.id);
    const adj = db.adjustments.filter(a => a.staffId === s.id && inRange(a.date, from, to));
    const travelH = ts.reduce((x, t) => x + num(t.travelHours), 0), workH = ts.reduce((x, t) => x + num(t.workHours), 0);
    const travelPay = travelH * db.settings.travelRate, workPay = workH * db.settings.workRate;
    const bonus = adj.filter(a => a.type === 'bonus').reduce((x, a) => x + moneyIn(a.amount), 0);
    const deduct = adj.filter(a => a.type === 'deduct').reduce((x, a) => x + moneyIn(a.amount), 0);
    const advance = adj.filter(a => a.type === 'advance').reduce((x, a) => x + moneyIn(a.amount), 0);
    const gross = travelPay + workPay + bonus - deduct;
    const net = gross - advance;
    const paidAmt = ts.filter(t => t.paid).reduce((x, t) => x + tsPay(t), 0) + adj.filter(a => a.paid).reduce((x, a) => x + adjSign(a), 0);
    const jobs = new Set(ts.map(t => t.jobId || t.sheetKey).filter(Boolean)).size;
    return { s, ts, adj, travelH, workH, travelPay, workPay, bonus, deduct, advance, gross, net, paidAmt, unpaid: net - paidAmt, jobs, count: ts.length };
  }).filter(r => r.count || r.adj.length);
  const bks = db.bookings.filter(b => b.status !== 'cancel' && inRange(b.date, from, to));
  const revenue = bks.reduce((x, b) => x + bookingTotal(b), 0);
  const collected = bks.reduce((x, b) => x + moneyIn(b.deposit) + moneyIn(b.paid), 0);
  const labor = rows.reduce((x, r) => x + r.gross, 0);
  return { rows, bks, revenue, collected, receivable: revenue - collected, labor, profit: revenue - labor, unpaid: rows.reduce((x, r) => x + r.unpaid, 0) };
}
VIEWS.payroll = () => {
  if (!isAdmin()) return staffPayrollView();
  const P = payrollData(ui.payFrom, ui.payTo);
  const jobsNoTs = db.jobs.filter(j => inRange(j.date, ui.payFrom, ui.payTo) && j.date <= today() && !jobHasTs(j));
  const bkNoPrice = P.bks.filter(b => !bookingTotal(b));
  const pastDebt = P.bks.filter(b => b.date < today() && bookingTotal(b) - moneyIn(b.deposit) - moneyIn(b.paid) > 0);
  const notes = [];
  if (jobsNoTs.length) notes.push(`⚠️ <b>${jobsNoTs.length} job</b> đã chạy nhưng chưa chấm công → lương kỳ này có thể đang thiếu. <a class="link" href="#timesheet">Chấm công ngay</a>`);
  if (bkNoPrice.length) notes.push(`⚠️ <b>${bkNoPrice.length} lịch thuê</b> chưa nhập giá → doanh thu đang bị tính thiếu.`);
  if (pastDebt.length) notes.push(`💸 <b>${pastDebt.length} khách</b> đã chạy xong nhưng còn nợ <b>${money(pastDebt.reduce((x, b) => x + bookingTotal(b) - moneyIn(b.deposit) - moneyIn(b.paid), 0))}</b> – nhớ thu.`);
  if (P.revenue) notes.push(`📊 Tỷ lệ chi phí nhân công / doanh thu: <b>${Math.round(P.labor / P.revenue * 100)}%</b>.`);
  if (P.unpaid > 0) notes.push(`🧾 Còn <b>${money(P.unpaid)}</b> lương chưa trả cho nhân viên trong kỳ.`);
  return rangeButtons() + `
    <div class="stats">
      <div class="stat"><div class="k">Doanh thu (${P.bks.length} lịch)</div><div class="v money">${money(P.revenue)}</div></div>
      <div class="stat"><div class="k">Đã thu khách</div><div class="v money">${money(P.collected)}</div></div>
      <div class="stat"><div class="k">Chi phí lương NV</div><div class="v money">${money(P.labor)}</div></div>
      <div class="stat"><div class="k">Còn phải thu khách</div><div class="v money">${money(P.receivable)}</div></div>
      <div class="stat hl" style="grid-column:1/-1"><div class="k">Lợi nhuận gộp (doanh thu − lương)</div><div class="v money">${money(P.profit)}</div></div>
    </div>
    ${notes.length ? `<div class="card"><h3>🧮 Ghi chú của kế toán</h3>${notes.map(n => `<div class="small mt">${n}</div>`).join('')}</div>` : ''}
    <div class="section-title"><h2>Bảng lương</h2><button class="btn sm light" data-act="exportPayroll">⬇ Xuất Excel</button></div>
    ${P.rows.length ? P.rows.map(r => `<div class="card">
      <div class="row between"><h3>${esc(r.s.name)}</h3>${r.unpaid <= 0 && r.net > 0 ? '<span class="chip ok">Đã trả đủ</span>' : (r.paidAmt ? '<span class="chip warn">Trả một phần</span>' : '<span class="chip">Chưa trả</span>')}</div>
      <table class="tbl">
        <tr><td>Di chuyển + setup</td><td class="r">${fmtH(r.travelH)}</td><td class="r money">${money(r.travelPay)}</td></tr>
        <tr><td>Giờ làm (${r.jobs} job)</td><td class="r">${fmtH(r.workH)}</td><td class="r money">${money(r.workPay)}</td></tr>
        ${r.bonus ? `<tr><td>Thưởng / phụ cấp</td><td></td><td class="r money">+${money(r.bonus)}</td></tr>` : ''}
        ${r.deduct ? `<tr><td>Phạt / trừ</td><td></td><td class="r money">−${money(r.deduct)}</td></tr>` : ''}
        ${r.advance ? `<tr><td>Đã tạm ứng</td><td></td><td class="r money">−${money(r.advance)}</td></tr>` : ''}
        <tr class="total"><td>Thực nhận</td><td></td><td class="r money">${money(r.net)}</td></tr>
        ${r.paidAmt ? `<tr><td class="muted">Đã trả</td><td></td><td class="r money muted">${money(r.paidAmt)}</td></tr><tr><td class="bold">Còn phải trả</td><td></td><td class="r money bold">${money(r.unpaid)}</td></tr>` : ''}
      </table>
      <div class="btns mt">
        <button class="btn sm light" data-act="payslip" data-id="${r.s.id}">🧾 Phiếu lương</button>
        <button class="btn sm light" data-act="newAdj" data-id="${r.s.id}">± Thưởng / ứng</button>
        ${r.unpaid > 0 ? `<button class="btn sm" data-act="markPaid" data-id="${r.s.id}">✓ Đã trả lương</button>` : (r.paidAmt ? `<button class="btn sm ghost" data-act="unmarkPaid" data-id="${r.s.id}">Huỷ đã trả</button>` : '')}
      </div>
    </div>`).join('') : emptyBox('💰', 'Chưa có dữ liệu lương trong kỳ', 'Chấm công cho nhân viên để tính lương')}
    <div class="btns mt"><button class="btn sm light" data-act="newAdj" data-id="">± Thêm thưởng / tạm ứng / trừ</button></div>`;
};
function rangeButtons() {
  return `<div class="filters"><input type="date" id="payFrom" value="${ui.payFrom}"><input type="date" id="payTo" value="${ui.payTo}"></div>
    <div class="btns mb">
      <button class="btn sm light" data-act="payRange" data-v="this">Tháng này</button>
      <button class="btn sm light" data-act="payRange" data-v="prev">Tháng trước</button>
      <button class="btn sm light" data-act="payRange" data-v="h1">1–15</button>
      <button class="btn sm light" data-act="payRange" data-v="h2">16–cuối tháng</button>
    </div>`;
}
// Nhân viên chỉ xem lương của chính mình
function staffPayrollView() {
  const r = payrollData(ui.payFrom, ui.payTo).rows.find(x => x.s.id === session.staffId);
  return rangeButtons() + (r ? `<div class="stats">
      <div class="stat"><div class="k">Số job</div><div class="v">${r.jobs}</div></div>
      <div class="stat"><div class="k">Tổng giờ</div><div class="v">${fmtH(r.travelH + r.workH)}</div></div>
      <div class="stat hl" style="grid-column:1/-1"><div class="k">Thực nhận kỳ này</div><div class="v money">${money(r.net)}</div>
      ${r.paidAmt ? `<div class="tiny" style="color:var(--cream)">Đã nhận ${money(r.paidAmt)} · Còn ${money(r.unpaid)}</div>` : ''}</div>
    </div><div class="card">${payslipHtml(session.staffId)}</div>`
    : emptyBox('💰', 'Chưa có lương trong kỳ này', session.staffId ? 'Chấm công sau mỗi job để tính lương' : 'Tài khoản chưa gắn hồ sơ nhân viên'));
}
VIEW_MOUNT.payroll = () => {
  $('#payFrom').onchange = e => { ui.payFrom = e.target.value; rerender(); };
  $('#payTo').onchange = e => { ui.payTo = e.target.value; rerender(); };
};
function payslipHtml(staffId) {
  const r = payrollData(ui.payFrom, ui.payTo).rows.find(x => x.s.id === staffId); if (!r) return '';
  const ts = r.ts.slice().sort((a, b) => a.date.localeCompare(b.date));
  return `<div class="payslip" id="payslip">
    <div class="head"><h3>${esc(db.settings.bizName)}</h3><div class="bold">PHIẾU LƯƠNG</div>
      <div class="small">Nhân viên: <b>${esc(r.s.name)}</b>${r.s.phone ? ' · ' + esc(r.s.phone) : ''}</div>
      <div class="small">Kỳ: ${fmtDM(ui.payFrom)}/${ui.payFrom.slice(0, 4)} – ${fmtDM(ui.payTo)}/${ui.payTo.slice(0, 4)}</div></div>
    <table class="tbl">
      <tr><th>Ngày</th><th>Job</th><th class="r">DC+ST</th><th class="r">Làm</th><th class="r">Tiền</th></tr>
      ${ts.map(t => { const j = db.jobs.find(x => x.id === t.jobId); return `<tr><td>${fmtDM(t.date)}</td><td class="small">${esc(j ? (j.customer || j.location) : t.note || '')}</td><td class="r">${fmtH(t.travelHours)}</td><td class="r">${fmtH(t.workHours)}</td><td class="r money">${money(tsPay(t))}</td></tr>`; }).join('')}
      <tr class="total"><td colspan="2">Cộng</td><td class="r">${fmtH(r.travelH)}</td><td class="r">${fmtH(r.workH)}</td><td class="r money">${money(r.travelPay + r.workPay)}</td></tr>
    </table>
    <table class="tbl mt">
      <tr><td>Di chuyển + setup: ${fmtH(r.travelH)} × ${money(db.settings.travelRate)}</td><td class="r money">${money(r.travelPay)}</td></tr>
      <tr><td>Giờ làm: ${fmtH(r.workH)} × ${money(db.settings.workRate)}</td><td class="r money">${money(r.workPay)}</td></tr>
      ${r.adj.map(a => `<tr><td>${ADJ_TYPES[a.type]}${a.note ? ': ' + esc(a.note) : ''} (${fmtDM(a.date)})</td><td class="r money">${a.type === 'bonus' ? '+' : '−'}${money(a.amount)}</td></tr>`).join('')}
      <tr class="total"><td>THỰC NHẬN</td><td class="r money">${money(r.net)}</td></tr>
      ${r.paidAmt ? `<tr><td>Đã trả</td><td class="r money">${money(r.paidAmt)}</td></tr><tr><td class="bold">Còn lại</td><td class="r money bold">${money(r.unpaid)}</td></tr>` : ''}
    </table>
    <div class="row between mt small muted"><span>Người lập phiếu</span><span>Nhân viên ký nhận</span></div>
  </div>
  <div class="btns mt no-print"><button class="btn" data-act="copyPayslip" data-id="${staffId}">📋 Gửi qua Zalo</button><button class="btn light" data-act="printSheet">🖨 In / lưu PDF</button></div>`;
}
function payslipText(staffId) {
  const r = payrollData(ui.payFrom, ui.payTo).rows.find(x => x.s.id === staffId); if (!r) return '';
  const lines = r.ts.slice().sort((a, b) => a.date.localeCompare(b.date)).map(t => { const j = db.jobs.find(x => x.id === t.jobId); return `• ${fmtDM(t.date)} ${j ? (j.customer || j.location) : ''}: DC ${fmtH(t.travelHours)} + làm ${fmtH(t.workHours)} = ${money(tsPay(t))}`; });
  return `🧾 PHIẾU LƯƠNG – ${db.settings.bizName}
NV: ${r.s.name}
Kỳ: ${fmtDM(ui.payFrom)} – ${fmtDM(ui.payTo)}/${ui.payTo.slice(0, 4)}
${lines.join('\n')}
—
Di chuyển + setup: ${fmtH(r.travelH)} × ${money(db.settings.travelRate)} = ${money(r.travelPay)}
Giờ làm: ${fmtH(r.workH)} × ${money(db.settings.workRate)} = ${money(r.workPay)}
${r.adj.map(a => `${ADJ_TYPES[a.type]}${a.note ? ' (' + a.note + ')' : ''}: ${a.type === 'bonus' ? '+' : '−'}${money(a.amount)}`).join('\n')}
💰 THỰC NHẬN: ${money(r.net)}${r.paidAmt ? `\nĐã trả: ${money(r.paidAmt)} · Còn lại: ${money(r.unpaid)}` : ''}`.replace(/\n\n/g, '\n');
}
function adjForm(staffId, id) {
  const a = id ? { ...db.adjustments.find(x => x.id === id) } : { staffId, type: 'bonus', amount: 0, date: today() > ui.payTo ? ui.payTo : today(), note: '' };
  openSheet('Thưởng / tạm ứng / trừ', `<form class="form" id="f">
    <label>Nhân viên *</label>${staffSelect('staffId', a.staffId)}
    <label>Loại</label><div class="seg" id="typeSeg">${Object.entries(ADJ_TYPES).map(([k, v]) => `<button type="button" data-v="${k}" class="${k === a.type ? 'on' : ''}">${v}</button>`).join('')}</div>
    <input type="hidden" name="type" value="${a.type}">
    <div class="two"><div><label>Số tiền (đ) *</label><input name="amount" required inputmode="numeric" data-money value="${esc(a.amount)}"></div>
    <div><label>Ngày</label><input type="date" name="date" value="${esc(a.date)}"></div></div>
    <label>Lý do / ghi chú</label><input name="note" value="${esc(a.note)}" placeholder="VD: thưởng job xa, tạm ứng xăng...">
    <div class="form-actions">${id ? `<button type="button" class="btn danger" data-act="delAdj" data-id="${id}">Xoá</button>` : ''}<button class="btn">Lưu</button></div>
  </form>`, body => {
    const f = $('#f', body);
    $$('#typeSeg button', body).forEach(b => b.onclick = () => { $$('#typeSeg button', body).forEach(x => x.classList.remove('on')); b.classList.add('on'); f.type.value = b.dataset.v; });
    f.onsubmit = e => {
      e.preventDefault(); const o = formData(f);
      const data = { staffId: o.staffId, type: o.type, amount: moneyIn(o.amount), date: o.date, note: o.note.trim() };
      if (id) Object.assign(db.adjustments.find(x => x.id === id), data); else db.adjustments.push({ id: uid(), paid: false, ...data });
      save(); closeSheet(); rerender(); toast('Đã lưu');
    };
  });
}
function exportPayroll() {
  const P = payrollData(ui.payFrom, ui.payTo);
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [[`BẢNG LƯƠNG ${db.settings.bizName}`, `Từ ${ui.payFrom}`, `Đến ${ui.payTo}`], [],
  ['Nhân viên', 'SĐT', 'Số job', 'Giờ DC+setup', `Tiền DC+setup (${db.settings.travelRate}/h)`, 'Giờ làm', `Tiền giờ làm (${db.settings.workRate}/h)`, 'Thưởng', 'Trừ', 'Tạm ứng', 'Thực nhận', 'Đã trả', 'Còn phải trả']];
  P.rows.forEach(r => rows.push([r.s.name, r.s.phone, r.jobs, r.travelH, r.travelPay, r.workH, r.workPay, r.bonus, r.deduct, r.advance, r.net, r.paidAmt, r.unpaid]));
  rows.push(['TỔNG', '', '', '', '', '', '', '', '', '', P.rows.reduce((x, r) => x + r.net, 0), '', P.unpaid]);
  rows.push([], ['CHI TIẾT CHẤM CÔNG'], ['Ngày', 'Nhân viên', 'Job', 'Địa điểm', 'Setup (giờ)', 'Đi (phút)', 'Về (phút)', 'Tổng DC+setup (giờ)', 'Bắt đầu', 'Kết thúc', 'Phát sinh (giờ)', 'Giờ làm', 'Thành tiền', 'Đã trả', 'Ghi chú']);
  tsFiltered(ui.payFrom, ui.payTo).sort((a, b) => a.date.localeCompare(b.date)).forEach(t => {
    const j = db.jobs.find(x => x.id === t.jobId); const P = tsParts(t);
    rows.push([t.date, staffName(t.staffId), j?.customer || '', t.location || j?.location || '', P.hasNew ? P.setup : '', P.hasNew ? P.go : '', P.hasNew ? P.back : '', t.travelHours, t.workStart, t.workEnd, P.ot || '', t.workHours, tsPay(t), t.paid ? 'x' : '', t.note]);
  });
  rows.push([], ['TỔNG HỢP KẾ TOÁN'], ['Doanh thu', P.revenue], ['Đã thu khách', P.collected], ['Còn phải thu', P.receivable], ['Chi phí lương', P.labor], ['Lợi nhuận gộp', P.profit]);
  download(`bang-luong_${ui.payFrom}_${ui.payTo}.csv`, '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}

/* ============ VIEW: Nhân viên ============ */
VIEWS.staff = () => {
  const from = monthStart(), to = monthEnd();
  const card = s => {
    const ts = tsFiltered(from, to, s.id); const pay = ts.reduce((x, t) => x + tsPay(t), 0);
    const next = db.jobs.filter(j => j.date >= today() && (j.staffIds || []).includes(s.id)).sort(byDate)[0];
    const zalo = s.phone ? `https://zalo.me/${s.phone.replace(/\D/g, '').replace(/^84/, '0')}` : '';
    return `<div class="card" style="${s.active ? '' : 'opacity:.55'}">
      <div class="row between"><h3>${esc(s.name)} ${s.active ? '' : '<span class="chip">Nghỉ</span>'}${s.id === session.staffId ? ' <span class="chip ok">Bạn</span>' : ''}</h3>${isAdmin() ? `<span class="small muted">Tháng này: <b class="money">${money(pay)}</b></span>` : ''}</div>
      <div class="small">📞 ${telLink(s.phone)}${s.note && isAdmin() ? ' · ' + esc(s.note) : ''}</div>
      <div class="small muted">${isAdmin() ? ts.length + ' lượt chấm công tháng này' : ''}${next ? ` · Job tới: ${fmtDM(next.date)} ${esc(next.customer || next.location)}` : ''}</div>
      <div class="btns mt">
        ${s.phone ? `<a class="btn sm light" href="tel:${esc(s.phone.replace(/\s/g, ''))}">📞 Gọi</a><a class="btn sm light" target="_blank" rel="noopener" href="${zalo}">💬 Zalo</a>` : ''}
        ${isAdmin() ? `<button class="btn sm light" data-act="editStaff" data-id="${s.id}">Sửa</button>` : ''}
      </div></div>`;
  };
  const act = db.staff.filter(s => s.active), off = db.staff.filter(s => !s.active);
  if (!isAdmin()) return act.map(card).join('') || emptyBox('👥', 'Chưa có nhân viên', '');
  return `<div class="stats"><div class="stat"><div class="k">Đang làm</div><div class="v">${act.length}</div></div>
    <div class="stat"><div class="k">Lương tháng này</div><div class="v money">${money(tsFiltered(from, to).reduce((x, t) => x + tsPay(t), 0))}</div></div></div>
    ${act.map(card).join('')}${off.length ? '<div class="section-title"><h2>Đã nghỉ</h2></div>' + off.map(card).join('') : ''}
    ${fab('newStaff')}`;
};
function staffForm(id) {
  const s = id ? { ...staffById(id) } : { name: '', phone: '', note: '', active: true };
  openSheet(id ? 'Sửa nhân viên' : 'Thêm nhân viên', `<form class="form" id="f">
    <label>Tên nhân viên *</label><input name="name" required value="${esc(s.name)}">
    <label>Số điện thoại</label><input name="phone" type="tel" inputmode="tel" value="${esc(s.phone)}" placeholder="09xx xxx xxx">
    <label>Ghi chú (vai trò, STK ngân hàng...)</label><input name="note" value="${esc(s.note)}">
    <div class="checks mt" style="grid-template-columns:1fr"><label><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Đang làm việc</label></div>
    <div class="form-actions">${id ? `<button type="button" class="btn danger" data-act="delStaff" data-id="${id}">Xoá</button>` : ''}<button class="btn">Lưu</button></div>
  </form>`, body => {
    const f = $('#f', body);
    f.onsubmit = e => {
      e.preventDefault(); const o = formData(f);
      const data = { name: o.name.trim(), phone: o.phone.trim(), note: o.note.trim(), active: !!o.active };
      if (id) Object.assign(staffById(id), data); else db.staff.push({ id: uid(), ...data });
      save(); closeSheet(); rerender(); toast('Đã lưu nhân viên');
    };
  });
}

/* ============ VIEW: Cài đặt ============ */
const ROLE_NAMES = { admin: 'Quản lý (toàn quyền)', staff: 'Nhân viên' };
const USER_STATUS = { pending: { t: 'Chờ duyệt', c: 'warn' }, approved: { t: 'Đã duyệt', c: 'ok' }, blocked: { t: 'Đã khoá', c: 'bad' } };
function accountCard() {
  if (!CLOUD) return `<div class="card small muted">🔌 Đang chạy <b>chế độ offline</b> (dữ liệu chỉ trên máy này). Điền <code>firebase-config.js</code> để bật máy chủ trực tuyến + cấp phép đăng nhập.</div>`;
  return `<div class="card"><div class="row between"><div><h3>${esc(session.name || session.email)}</h3>
      <div class="small muted">${esc(session.email)}</div>
      <div class="small">${session.owner ? '👑 Chủ cửa hàng' : esc(ROLE_NAMES[session.role])}${session.staffId ? ' · Hồ sơ: ' + esc(staffName(session.staffId)) : ''}</div></div>
      <button class="btn sm ghost" data-act="signOut">Đăng xuất</button></div>
      <div class="tiny muted mt">☁️ Dữ liệu đồng bộ trực tuyến${window.LPTB_cloud?.online === false ? ' – <b>đang mất mạng</b>, sẽ tự gửi khi có mạng lại' : ''}</div></div>`;
}
function accessCard() {
  if (!CLOUD || !isAdmin()) return '';
  const us = (window.LPTB_cloud?.users || []).slice().sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || String(a.name || a.email).localeCompare(b.name || b.email));
  return `<div class="card"><h3>🔐 Cấp phép truy cập</h3>
    <div class="small muted mb">Ai muốn dùng app phải đăng ký tài khoản, sau đó bạn duyệt ở đây. Người chưa duyệt không xem được dữ liệu.</div>
    ${us.map(u => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)">
      <div class="grow"><b>${esc(u.name || '(chưa đặt tên)')}</b> <span class="chip ${USER_STATUS[u.status]?.c}">${USER_STATUS[u.status]?.t || u.status}</span><br>
        <span class="tiny muted">${esc(u.email)} · ${esc(ROLE_NAMES[u.role] || '')}${u.staffId ? ' · ' + esc(staffName(u.staffId)) : ''}${u.role === 'staff' && u.status === 'approved' ? (u.canViewPay ? ' · 💰 được xem lương' : ' · 🔒 khoá lương') : ''}${u.canHQ ? ' · 🏢 tổng bộ' : ''}</span></div>
      ${u.id === session.uid ? '<span class="tiny muted">Bạn</span>' : `<button class="btn sm ${u.status === 'pending' ? '' : 'light'}" data-act="editUser" data-id="${u.id}">${u.status === 'pending' ? 'Duyệt' : 'Sửa'}</button>`}
    </div>`).join('') || '<div class="small muted">Chưa có ai đăng ký.</div>'}
  </div>`;
}
const APP_VERSION = '2.0.3';
/* ============ Hướng dẫn sử dụng (cho nhân viên) ============ */
function helpHtml() {
  const S = db.settings, setup = fmtH(S.setupHours ?? 1);
  return `<div class="help">
  <div class="card"><h3>📲 1. Cài app & đăng nhập</h3><ol>
    <li>Mở link <b>${esc(location.origin + location.pathname)}</b> bằng Chrome (Android) hoặc Safari (iPhone).</li>
    <li>Lần đầu: bấm <b>Đăng ký</b> → nhập họ tên, SĐT, email, mật khẩu → chờ chủ cửa hàng <b>duyệt</b> (app tự mở khi được duyệt).</li>
    <li>Cài lên màn hình: Android → menu ⋮ → <i>Thêm vào màn hình chính</i>. iPhone → nút Chia sẻ ⬆ → <i>Thêm vào MH chính</i>.</li>
  </ol></div>

  <div class="card"><h3>📅 2. Xem lịch</h3><ol>
    <li>Vào tab <b>📅 Lịch job</b>. Chọn <b>Lịch tháng</b> (bấm vào ngày để xem) hoặc <b>Danh sách sắp tới</b>.</li>
    <li>Chấm màu trên lịch: <span class="dot s" style="display:inline-block"></span> lịch từ trang tính · <span class="dot" style="display:inline-block"></span> job trong app · <span class="dot b" style="display:inline-block"></span> lịch thuê chưa xếp NV.</li>
    <li>Mỗi chấm trên lịch tháng = <b>1 job</b> (ngày có 7 job → 7 chấm). Bấm vào ngày để xem chi tiết.</li>
    <li>Mỗi lịch có: <b>🕒 giờ có mặt để xuất phát</b> (quản lý điền), <b>📞 SĐT khách</b>, <b>giờ chụp</b>, gói, <b>➕ phát sinh</b>, <b>🎨 backdrop cần mang</b>, và <b>2–3 nhân viên</b> đi cùng (bấm số điện thoại để gọi).</li>
    <li>Lịch có viền xanh + chữ <b>"Lịch của bạn"</b> là job bạn được xếp. Bấm <b>👤 Chỉ lịch của tôi</b> để chỉ xem job của mình.</li>
    <li>📍 Bấm <b>tên địa điểm</b> để mở Google Maps, bấm <b>🧭 Chỉ đường</b> để dẫn đường từ chỗ bạn đến địa điểm.</li>
    <li>Lịch tự cập nhật từ trang tính khi mở app và mỗi 3 phút. Muốn cập nhật ngay: bấm <b>↻ Làm mới</b>.</li>
    <li>Bấm <b>↗ Gửi nhóm</b> để gửi lịch qua Zalo.</li>
  </ol></div>

  <div class="card"><h3>📦 3. Checkin đầu ca & Checkout cuối ca (kiểm kê đồ)</h3><ol>
    <li><b>Trước khi đi:</b> trên lịch job bấm <b>📦 Checkin đầu ca</b> → điền số lượng từng món (Đèn + chân, Cầu/choá đèn, Trâm cài, Hashtag, Kính, Bút màu, Sổ, Ổ cắm chuyền, Giấy + mực dự phòng) → <b>📷 Chụp ảnh</b> toàn bộ đồ → <b>Lưu checkin</b>.</li>
    <li><b>Sau khi xong job:</b> bấm <b>📦 Checkout cuối ca</b> → số lượng điền sẵn theo lúc checkin, sửa lại theo số thực tế mang về → chụp ảnh → <b>Lưu checkout</b>.</li>
    <li>Món nào mang về <b>ít hơn</b> lúc checkin sẽ báo <b style="color:var(--bad)">đỏ – thiếu</b> để quản lý kiểm tra.</li>
    <li>Bắt buộc có <b>ít nhất 1 ảnh</b>. Bấm <b>↗ Gửi nhóm</b> để gửi bảng kiểm kê vào Zalo.</li>
    <li>🖨 Trên lịch ghi rõ job chạy <b>máy La / Mu / Se</b> – nhớ mang đúng máy.</li>
  </ol></div>

  <div class="card"><h3>⏱ 4. Chấm công ngay sau mỗi job</h3>
    <div class="formula">
      <b>Cách tính giờ công:</b><br>
      🛠 <b>Setup máy:</b> cộng cố định <b>+${setup}</b> mỗi job.<br>
      🚗 <b>Di chuyển:</b> thời gian theo <b>Google Maps</b> lúc <b>đi</b> + lúc <b>về</b>.<br>
      📸 <b>Giờ làm:</b> theo <b>giờ chụp ghi trên lịch</b> + giờ <b>khách phát sinh</b> (30 phút / 1 tiếng / 1 tiếng 30 / 2 tiếng).<br>
      ${canPay() ? `💵 Setup + di chuyển: <b>${money(S.travelRate)}/giờ</b> · Giờ làm: <b>${money(S.workRate)}/giờ</b>` : ''}
    </div>
    <ol class="mt">
      <li>Chụp xong, mở app → tìm lịch vừa làm → bấm <b>⏱ Chấm công</b>.<br><span class="muted small">Hoặc vào tab <b>⏱ Chấm công</b> → mục <i>"lịch đã chạy chưa chấm công"</i> → bấm <b>Chấm công</b>.</span></li>
      <li><b>Di chuyển:</b> bấm <b>🧭 Chỉ đường</b> trong form → xem số phút Google Maps báo → điền <b>Lúc đi (phút)</b> và <b>Lúc về (phút)</b>.</li>
      <li><b>Setup</b> app tự cộng ${setup}. <b>Giờ chụp</b> app tự lấy theo lịch (🔒 không cần sửa).</li>
      <li>Nếu khách <b>phát sinh thêm giờ</b>: chọn <b>30 phút / 1 tiếng / 1 tiếng 30 / 2 tiếng</b>.</li>
      <li>Kiểm tra tổng giờ ở ô cuối → bấm <b>Lưu chấm công</b>.</li>
    </ol>
    <div class="small">✏️ Ghi sai? Bấm vào lượt chấm công trong tab <b>⏱ Chấm công</b> để sửa (sửa được khi chưa trả lương).<br>
    ⚠️ Chỉ chấm công lịch <b>mình thật sự đi làm</b> – chủ cửa hàng sẽ kiểm tra lại khi trả lương.</div>
    <div class="small mt muted">Ví dụ: đi 35 phút + về 40 phút + setup ${setup} → di chuyển & setup = ${fmtH(num(S.setupHours ?? 1) + 75 / 60)}; chụp 2 tiếng + khách phát sinh 30 phút → giờ làm = 2,5h.</div>
  </div>

  ${isAdmin() ? `<div class="card"><h3>📸 Ảnh sự kiện cho khách (BoothCMS) – chỉ quản lý</h3>
    <div class="small">Dán link gallery khi <b>Xếp NV</b> / <b>Sửa job</b>. Job đã gắn sẽ có <b>📸 Xem ảnh sự kiện</b> và <b>📤 Gửi khách</b>. Nhân viên không thấy phần này.</div></div>` : ''}

  <div class="card"><h3>💰 5. Xem lương</h3>
    <div class="small">Tab <b>💰 Lương</b> chỉ hiện khi chủ cửa hàng mở quyền cho bạn. Bạn chỉ xem được phiếu lương của chính mình.</div></div>

  <div class="card"><h3>🔧 6. Gặp lỗi?</h3><ul>
    <li>Không thấy lịch mới: bấm <b>↻ Làm mới</b> ở tab Lịch job.</li>
    <li>App có vẻ cũ: vào <b>⚙︎ → 🔧 Kiểm tra app → ⟳ Cập nhật app</b> (phiên bản mới nhất: <b>v${APP_VERSION}</b>).</li>
    <li>Báo "chưa gắn hồ sơ nhân viên": nhắn chủ cửa hàng gắn tài khoản với tên bạn.</li>
  </ul></div>
  </div>`;
}
VIEWS.help = () => helpHtml();
function appInfoCard() {
  const t = sheet.at ? new Date(sheet.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'chưa';
  return `<div class="card"><h3>🔧 Kiểm tra app</h3>
    <div class="kv small mt">
      <span class="k">Phiên bản</span><b>v${APP_VERSION}</b>
      <span class="k">Lịch trang tính</span><span>${!sheetUrl() ? 'chưa kết nối' : sheet.error ? `<span style="color:var(--bad)">⚠️ ${esc(sheet.error)}</span>` : `✅ ${sheet.rows.length} dòng · cập nhật ${t}`}</span>
      <span class="k">Lịch sắp tới</span><span>${calendarItems().filter(x => x.date >= today()).length}</span>
      ${!isAdmin() ? `<span class="k">Hồ sơ NV</span><span>${session.staffId ? esc(staffName(session.staffId)) : '<span style="color:var(--bad)">chưa gắn</span>'}</span>` : ''}
    </div>
    <div class="small muted mt">Không thấy lịch mới hoặc app có vẻ cũ? Bấm nút dưới để tải lại bản mới nhất (không mất dữ liệu).</div>
    <div class="btns mt"><button class="btn sm" data-act="forceUpdate">⟳ Cập nhật app</button><button class="btn sm light" data-act="syncSheet">↻ Làm mới lịch</button><a class="btn sm light" href="#help">📖 Hướng dẫn</a>${isAdmin() ? `<a class="btn sm light" href="${BOOTH_HOME}" target="_blank" rel="noopener">🖥 Mở BoothCMS</a>` : ''}</div>
  </div>`;
}
function installCard() {
  return `<div class="card"><h3>📲 Cài app lên điện thoại</h3>
      <div class="small"><b>Android (Chrome):</b> mở link app → menu ⋮ → <i>Thêm vào màn hình chính / Cài đặt ứng dụng</i>.</div>
      <div class="small mt"><b>iPhone (Safari):</b> mở link app → nút Chia sẻ ⬆ → <i>Thêm vào MH chính</i>.</div>
      <div class="small mt muted">Sau khi cài, app có biểu tượng riêng, mở toàn màn hình.</div>
      ${installPrompt ? '<button class="btn mt" data-act="install">Cài đặt ngay</button>' : ''}
    </div>`;
}
function userForm(uid) {
  const u = (window.LPTB_cloud?.users || []).find(x => x.id === uid); if (!u) return;
  const guess = db.staff.find(s => norm(s.name) && norm(u.name).includes(norm(s.name)));
  const sel = u.staffId || guess?.id || '';
  openSheet(u.status === 'pending' ? 'Duyệt tài khoản' : 'Quyền truy cập', `<form class="form" id="f">
    <div class="kv"><span class="k">Tên</span><b>${esc(u.name || '')}</b><span class="k">Email</span><span>${esc(u.email)}</span></div>
    <label>Quyền</label><select name="role">${Object.entries(ROLE_NAMES).map(([k, v]) => `<option value="${k}" ${k === (u.role || 'staff') ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <div class="hint">Nhân viên: xem lịch job, chấm công & xem lương của mình. Quản lý: toàn quyền như chủ (kể cả duyệt người khác).</div>
    <label>Gắn với hồ sơ nhân viên</label>
    <select name="staffId"><option value="">— Không gắn —</option>${db.staff.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}${s.phone ? ' · ' + esc(s.phone) : ''}</option>`).join('')}
      <option value="__new">➕ Tạo hồ sơ mới: ${esc(u.name || u.email)}</option></select>
    <div class="hint">Bắt buộc với nhân viên để chấm công đúng người.</div>
    <div id="payBox">
      <label>Phần lương</label>
      <div class="checks" style="grid-template-columns:1fr"><label><input type="checkbox" name="canViewPay" ${u.canViewPay ? 'checked' : ''}> 💰 Cho phép xem lương của chính mình</label></div>
      <div class="hint">Mặc định KHOÁ: nhân viên không thấy tab Lương và không thấy số tiền nào, chỉ chấm giờ. Không bao giờ xem được lương người khác.</div>
    </div>
    ${session.owner ? `<div id="hqBox">
      <label>🏢 Quản lý tổng bộ</label>
      <div class="checks" style="grid-template-columns:1fr"><label><input type="checkbox" name="canHQ" ${u.canHQ ? 'checked' : ''}> Cho xem doanh thu thực, công nợ, chi phí, lợi nhuận & Trợ lý AI</label></div>
      <div class="hint">Chỉ chủ cửa hàng cấp được quyền này. Nên cấp cho tối đa 1 người tin cậy.${(window.LPTB_cloud?.users || []).filter(x => x.canHQ && x.id !== uid).length ? ' ⚠️ Đang có người khác giữ quyền này.' : ''}</div>
    </div>` : ''}
    <div class="form-actions">
      ${u.status !== 'blocked' ? `<button type="button" class="btn danger" data-act="blockUser" data-id="${uid}">${u.status === 'pending' ? 'Từ chối' : 'Khoá'}</button>` : ''}
      <button class="btn" type="submit">${u.status === 'approved' ? 'Lưu' : 'Duyệt cho vào app'}</button>
    </div></form>`, body => {
    const f = $('#f', body);
    const togglePay = () => {
      $('#payBox', body).style.display = f.role.value === 'staff' ? '' : 'none';
      if ($('#hqBox', body)) $('#hqBox', body).style.display = f.role.value === 'admin' ? '' : 'none';
    };
    f.role.addEventListener('change', togglePay); togglePay();
    f.onsubmit = async e => {
      e.preventDefault(); const o = formData(f);
      let staffId = o.staffId;
      if (staffId === '__new') { const s = { id: uid_(), name: u.name || u.email.split('@')[0], phone: u.phone || '', note: '', active: true }; db.staff.push(s); save(); staffId = s.id; }
      if (o.role === 'staff' && !staffId && !confirm('Chưa gắn hồ sơ nhân viên – người này sẽ không chấm công được. Vẫn duyệt?')) return;
      const patch = { status: 'approved', role: o.role, staffId, canViewPay: o.role === 'staff' && !!o.canViewPay };
      if (session.owner) patch.canHQ = o.role === 'admin' && !!o.canHQ;
      await window.LPTB_cloud.setUser(uid, patch);
      closeSheet(); toast('Đã duyệt ' + (u.name || u.email));
    };
  });
}
const uid_ = uid;
VIEWS.settings = () => {
  if (!isAdmin()) return accountCard() + appInfoCard() + installCard() + `<div class="small muted" style="text-align:center;margin:16px 0">LamusePTB v${APP_VERSION} · mã nguồn mở (MIT)</div>`;
  const st = db.settings;
  const size = new Blob([JSON.stringify(db)]).size;
  return accountCard() + accessCard() + `<form class="form card" id="sheetForm">
      <h3>📗 Đồng bộ lịch từ Google Trang tính</h3>
      <div class="small muted">Ghi lịch vào file trang tính → app của bạn và nhân viên tự cập nhật (khi mở app và mỗi 3 phút). Nhân viên không thấy cột Cọc/PS hay giá tiền.</div>
      <label>Link ứng dụng web (Apps Script) kèm ?key=…</label>
      <input name="sheetUrl" value="${esc(st.sheetUrl || '')}" placeholder="https://script.google.com/macros/s/…/exec?key=…">
      <div class="small mt">${sheetUrl() ? (sheet.error ? `<span style="color:var(--bad)">⚠️ ${esc(sheet.error)}</span>` : `✅ Đã đọc ${sheet.rows.length} dòng lịch · ${sheetEntries().filter(e => e.date >= today()).length} lịch sắp tới`) : '<span class="muted">Chưa kết nối. Hướng dẫn: README.md → "Đồng bộ Google Trang tính".</span>'}</div>
      <div class="form-actions" style="position:static"><button class="btn">Lưu & kiểm tra</button></div>
    </form>
    <form class="form card" id="setForm">
      <h3>Doanh nghiệp</h3>
      <label>Tên</label><input name="bizName" value="${esc(st.bizName)}">
      <div class="two"><div><label>Hotline</label><input name="phone" value="${esc(st.phone)}"></div><div><label>Địa chỉ</label><input name="address" value="${esc(st.address)}"></div></div>
      <h3 class="mt">Đơn giá lương</h3>
      <div class="two"><div><label>Di chuyển + setup (đ/giờ)</label><input name="travelRate" inputmode="numeric" data-money value="${st.travelRate}"></div>
      <div><label>Giờ làm (đ/giờ)</label><input name="workRate" inputmode="numeric" data-money value="${st.workRate}"></div></div>
      <div class="two"><div><label>Setup máy cộng cố định (giờ/job)</label><input name="setupHours" type="number" step="0.25" min="0" value="${st.setupHours ?? 1}"></div>
      <div><label>Giá thuê backdrop (đ/màu/buổi)</label><input name="backdropPrice" inputmode="numeric" data-money value="${st.backdropPrice ?? 500000}"></div></div>
      <label>Mặc định giờ di chuyển + setup cho job mới</label><input name="defaultTravel" type="number" step="0.25" min="0" value="${st.defaultTravel}">
      <div class="form-actions" style="position:static"><button class="btn">Lưu cài đặt</button></div>
    </form>
    <div class="card"><div class="row between"><h3>Bảng giá dịch vụ</h3><button class="btn sm" data-act="newPkg">+ Gói</button></div>
      ${SERVICES.concat([...new Set(db.packages.map(p => p.service))].filter(x => !SERVICES.includes(x))).map(sv => {
    const ps = db.packages.filter(p => p.service === sv); if (!ps.length) return '';
    return `<div class="small bold mt" style="color:var(--brown)">${esc(sv)}</div>` + ps.map(p => `<div class="row between small" style="padding:6px 0;border-bottom:1px solid var(--line);cursor:pointer" data-act="editPkg" data-id="${p.id}"><span>${esc(p.name)}${p.hours ? ' · ' + fmtH(p.hours) : ''}<br><span class="tiny muted">${esc(p.desc || '')}</span></span><b class="money">${money(p.price)}</b></div>`).join('');
  }).join('')}
    </div>
    <div class="card"><h3>Dữ liệu & sao lưu</h3>
      <div class="small muted mb">${CLOUD ? 'Dữ liệu lưu trên máy chủ trực tuyến' : 'Dữ liệu lưu ngay trên máy này'} (${(size / 1024).toFixed(1)} KB): ${db.bookings.length} lịch thuê · ${db.jobs.length} job · ${db.timesheets.length} chấm công. ${CLOUD ? 'Có thể tải file sao lưu về máy để cất giữ thêm.' : 'Hãy sao lưu thường xuyên.'}</div>
      <div class="btns">
        <button class="btn sm" data-act="backup">⬇ Sao lưu (file .json)</button>
        <button class="btn sm light" data-act="restore">⬆ ${CLOUD ? 'Đưa file sao lưu lên máy chủ' : 'Khôi phục / nhập file'}</button>
        <button class="btn sm light" data-act="importXlsx">📥 Nhập Excel lịch thuê</button>
        ${CLOUD ? '' : '<button class="btn sm danger" data-act="wipe">Xoá toàn bộ</button>'}
      </div>
    </div>
    ${appInfoCard()}
    ${installCard()}
    <div class="small muted" style="text-align:center;margin:16px 0">LamusePTB v${APP_VERSION} · mã nguồn mở (MIT)</div>`;
};
VIEW_MOUNT.settings = () => {
  const sf = $('#sheetForm');
  if (sf) sf.onsubmit = async e => {
    e.preventDefault();
    const url = sf.sheetUrl.value.trim();
    if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) return alert('Link phải bắt đầu bằng https://script.google.com/…');
    db.settings.sheetUrl = url; save(); _seCache = null;
    toast(url ? 'Đang đọc trang tính…' : 'Đã tắt đồng bộ trang tính');
    await syncSheet(true); rerender();
  };
  const f = $('#setForm'); if (!f) return;
  $$('input[data-money]', f).forEach(bindMoney);
  f.onsubmit = e => {
    e.preventDefault(); const o = formData(f);
    Object.assign(db.settings, { bizName: o.bizName.trim() || 'Lamuse Photobooth', phone: o.phone.trim(), address: o.address.trim(), travelRate: moneyIn(o.travelRate), workRate: moneyIn(o.workRate), defaultTravel: num(o.defaultTravel), setupHours: num(o.setupHours), backdropPrice: moneyIn(o.backdropPrice) });
    save(); toast('Đã lưu cài đặt'); rerender();
  };
};
function pkgForm(id) {
  const p = id ? { ...pkgById(id) } : { service: 'Photobooth', name: '', hours: 2, price: 0, desc: '' };
  openSheet(id ? 'Sửa gói' : 'Thêm gói', `<form class="form" id="f">
    <label>Dịch vụ</label><input name="service" list="svList" value="${esc(p.service)}"><datalist id="svList">${SERVICES.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <label>Tên gói *</label><input name="name" required value="${esc(p.name)}">
    <div class="two"><div><label>Số giờ</label><input name="hours" type="number" step="0.5" min="0" value="${esc(p.hours)}"></div><div><label>Giá (đ)</label><input name="price" data-money inputmode="numeric" value="${esc(p.price)}"></div></div>
    <label>Bao gồm</label><input name="desc" value="${esc(p.desc)}">
    <div class="form-actions">${id ? `<button type="button" class="btn danger" data-act="delPkg" data-id="${id}">Xoá</button>` : ''}<button class="btn">Lưu</button></div>
  </form>`, body => {
    const f = $('#f', body);
    f.onsubmit = e => {
      e.preventDefault(); const o = formData(f);
      const data = { service: o.service.trim() || 'Khác', name: o.name.trim(), hours: num(o.hours), price: moneyIn(o.price), desc: o.desc.trim() };
      if (id) Object.assign(pkgById(id), data); else db.packages.push({ id: uid(), ...data });
      save(); closeSheet(); rerender();
    };
  });
}
function pickFile(accept) {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0]); i.click(); });
}
async function restore() {
  const file = await pickFile('.json,application/json'); if (!file) return;
  let d; try { d = JSON.parse(await file.text()); d = d.data || d; } catch { return alert('File không hợp lệ'); }
  if (!d || !Array.isArray(d.bookings) && !Array.isArray(d.jobs)) return alert('File không đúng định dạng LamusePTB');
  const replace = confirm('Bấm OK để THAY THẾ toàn bộ dữ liệu trên máy bằng file này.\nBấm Huỷ để GỘP (thêm các mục chưa có).');
  if (replace) { db = { ...defaults(), ...d, settings: { ...defaults().settings, ...(d.settings || {}) } }; }
  else {
    for (const k of ['packages', 'staff', 'bookings', 'jobs', 'timesheets', 'adjustments', 'payments']) {
      const ids = new Set(db[k].map(x => x.id));
      for (const it of d[k] || []) { if (ids.has(it.id)) Object.assign(db[k].find(x => x.id === it.id), it); else db[k].push(it); }
    }
  }
  save(); rerender(); toast(replace ? 'Đã khôi phục dữ liệu' : 'Đã gộp dữ liệu');
}

/* ============ Nhập file Excel (.xlsx) lịch thuê ============ */
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Không phải file .xlsx');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    files[dec.decode(u8.subarray(p + 46, p + 46 + nlen))] = { method, csize, off };
    p += 46 + nlen + elen + clen;
  }
  return {
    names: Object.keys(files),
    async text(name) {
      const f = files[name]; if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return dec.decode(data);
      const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      return dec.decode(out);
    },
  };
}
async function readXlsxRows(file) {
  const z = await unzip(await file.arrayBuffer());
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const ss = [];
  const sst = await z.text('xl/sharedStrings.xml');
  if (sst) for (const si of xml(sst).getElementsByTagNameNS('*', 'si')) ss.push([...si.getElementsByTagNameNS('*', 't')].map(t => t.textContent).join(''));
  const sheetName = z.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)))[0];
  const doc = xml(await z.text(sheetName));
  const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const rows = [];
  for (const r of doc.getElementsByTagNameNS('*', 'row')) {
    const row = [];
    for (const c of r.getElementsByTagNameNS('*', 'c')) {
      const t = c.getAttribute('t'), v = c.getElementsByTagNameNS('*', 'v')[0];
      let val = '';
      if (t === 's' && v) val = ss[+v.textContent] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagNameNS('*', 't')].map(x => x.textContent).join('');
      else if (v) val = t === 'str' || t === 'b' ? v.textContent : (isFinite(+v.textContent) ? +v.textContent : v.textContent);
      row[colIdx(c.getAttribute('r'))] = val;
    }
    rows.push(row);
  }
  return rows;
}
function parseExcelDate(v) {
  if (typeof v === 'number' && v > 20000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
  const m = String(v || '').match(/(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/);
  if (m) { let y = m[3] ? +m[3] : new Date().getFullYear(); if (y < 100) y += 2000; return `${y}-${pad(+m[2])}-${pad(+m[1])}`; }
  return '';
}
function parseVnTime(v) {
  const s = String(v || '').toLowerCase().replace(/\s/g, '');
  const m = s.match(/(\d{1,2})(?:h|:|g)(\d{1,2})?/); if (!m) return { start: '' };
  const start = `${pad(+m[1])}:${pad(+(m[2] || 0))}`;
  const m2 = s.slice(m.index + m[0].length).match(/-(\d{1,2})(?:h|:|g)?(\d{1,2})?/);
  return { start, end: m2 ? `${pad(+m2[1])}:${pad(+(m2[2] || 0))}` : '' };
}
async function importXlsx() {
  const file = await pickFile('.xlsx'); if (!file) return;
  let rows; try { rows = await readXlsxRows(file); } catch (e) { return alert('Không đọc được file: ' + e.message); }
  const hi = rows.findIndex(r => r && r.some(c => /T[ÊE]N\s*KH/i.test(String(c || ''))));
  if (hi < 0) return alert('Không tìm thấy dòng tiêu đề có cột "TÊN KHÁCH HÀNG"');
  const H = rows[hi].map(c => norm(c));
  const col = re => H.findIndex(h => re.test(h));
  const C = { coc: col(/coc/), name: col(/ten khach/), date: col(/ngay/), type: col(/goi/), dur: col(/thoi luong/), loc: col(/dia diem/), time: col(/gio chup/), ps: H.findIndex((h, i) => h === 'ps' && i !== col(/coc/)), nv: H.map((h, i) => /^nv/.test(h) ? i : -1).filter(i => i >= 0) };
  const existing = new Set(db.bookings.map(b => b.importKey).filter(Boolean));
  let nB = 0, nJ = 0, nS = 0, skip = 0;
  const findStaff = name => {
    const n = norm(name); if (!n) return null;
    let s = db.staff.find(x => norm(x.name) === n);
    if (!s) { s = { id: uid(), name: name.trim().replace(/^./, c => c.toUpperCase()), phone: '', note: 'Tạo tự động khi nhập Excel', active: true }; db.staff.push(s); nS++; }
    return s;
  };
  for (const r of rows.slice(hi + 1)) {
    if (!r) continue;
    const name = String(r[C.name] ?? '').trim(); const date = parseExcelDate(r[C.date]);
    if (!name || !date) continue;
    const tm = parseVnTime(r[C.time]);
    const key = norm(`${name}|${date}|${tm.start}|${r[C.loc] ?? ''}`);
    if (existing.has(key)) { skip++; continue; }
    existing.add(key);
    const durStr = norm(r[C.dur]); let hours = 0;
    const dm = durStr.match(/(\d+(?:[.,]\d+)?)\s*tieng/); if (dm) hours = num(dm[1]); else if (/ngay/.test(durStr)) hours = 8;
    if (!hours && tm.end) hours = hoursBetween(tm.start, tm.end);
    const pkg = db.packages.find(p => p.service === 'Photobooth' && p.hours === hours);
    const cocRaw = r[C.coc] ?? ''; const psRaw = C.ps >= 0 ? (r[C.ps] ?? '') : '';
    const notes = [];
    if (cocRaw !== '' && typeof cocRaw !== 'number') notes.push('Cọc/PS: ' + cocRaw);
    if (psRaw !== '') notes.push('PS: ' + psRaw);
    if (pkg) notes.push('Giá ước tính theo bảng giá');
    const eventType = String(r[C.type] ?? '').trim() || 'Cưới';
    const b = {
      id: uid(), createdAt: Date.now(), importKey: key, customer: name.replace(/[\s-]+$/, ''), phone: '', date, shootTime: tm.start,
      eventType: EVENT_TYPES.includes(eventType) ? eventType : eventType, packageId: pkg?.id || '', packageName: pkg ? `Photobooth – ${pkg.name}` : (r[C.dur] ? 'Photobooth ' + r[C.dur] : ''),
      hours, location: String(r[C.loc] ?? '').trim(), price: pkg?.price || 0, extra: 0, discount: 0, deposit: 0, paid: 0,
      status: date < today() ? 'done' : (cocRaw !== '' ? 'deposit' : 'hold'), note: notes.join(' · '),
    };
    // Lịch cũ đã chạy xong: coi như khách đã thanh toán đủ để không báo nợ sai
    if (b.status === 'done') { b.paid = b.price; b.note = [b.note, 'Dữ liệu cũ – coi như đã thanh toán đủ'].filter(Boolean).join(' · '); }
    db.bookings.push(b); nB++;
    const names = C.nv.flatMap(i => String(r[i] ?? '').split(/[+,&\/]| và /i)).map(s => s.trim()).filter(s => s && !/^\d/.test(s));
    if (names.length) {
      const staffIds = [...new Set(names.map(findStaff).filter(Boolean).map(s => s.id))];
      db.jobs.push({ id: uid(), createdAt: Date.now(), bookingId: b.id, date, customer: `${b.eventType} ${b.customer}`, location: b.location, departTime: '', travelHours: db.settings.defaultTravel, shootStart: tm.start, packageHours: hours, shootEnd: tm.end || addHours(tm.start, hours), staffIds, note: '' });
      nJ++;
    }
  }
  save(); rerender();
  alert(`Đã nhập ${nB} lịch thuê, tạo ${nJ} job có nhân viên${nS ? `, thêm ${nS} nhân viên mới` : ''}.${skip ? `\nBỏ qua ${skip} dòng đã có.` : ''}\n\nLưu ý: giá được ước tính theo bảng giá Photobooth theo số giờ – hãy kiểm tra lại các lịch có giảm giá/phát sinh.`);
}

/* ============ Hành động (click) ============ */
let installPrompt = null;
const ACTIONS = {
  jobsMode: d => { ui.jobsMode = d.v; rerender(); },
  calNav: d => { const [y, m] = ui.calMonth.split('-').map(Number); const n = new Date(y, m - 1 + Number(d.v), 1); ui.calMonth = ymd(n).slice(0, 7); rerender(); },
  selDay: d => { ui.selDay = d.d; if (d.d.slice(0, 7) !== ui.calMonth) ui.calMonth = d.d.slice(0, 7); rerender(); },
  newJob: () => jobForm(null),
  editJob: d => jobForm(d.id),
  delJob: d => {
    const n = db.timesheets.filter(t => t.jobId === d.id).length;
    if (!confirm(`Xoá job này?${n ? `\n(${n} bản chấm công vẫn được giữ lại)` : ''}`)) return;
    db.jobs = db.jobs.filter(j => j.id !== d.id); db.timesheets.forEach(t => { if (t.jobId === d.id) t.jobId = ''; });
    save(); closeSheet(); rerender(); toast('Đã xoá job');
  },
  shareJob: d => shareText(jobText(db.jobs.find(j => j.id === d.id))),
  tsFromJob: d => tsFromJob(d.id),
  tsFromSheet: d => tsFromSheet(d.id),
  assignSheet: d => assignForm(d.id),
  openCheck: d => {
    const e = sheetEntries().find(x => x.id === d.key), j = db.jobs.find(x => x.id === d.key);
    const info = e ? { date: e.date, title: `${e.eventType ? e.eventType + ' ' : ''}${e.customer}` } : j ? { date: j.date, title: j.customer } : (() => { const c = checkOf(d.key, d.type); return { date: c?.date, title: c?.title }; })();
    checkForm(d.key, d.type, info);
  },
  shareCheck: d => { const c = checkOf(d.key, d.type); if (c) shareText(checkText(c, c.title)); },
  mineOnly: () => { ui.mineOnly = !ui.mineOnly; rerender(); },
  unassignSheet: d => {
    if (!confirm('Bỏ xếp nhân viên, giờ có mặt và SĐT khách của lịch này?')) return;
    db.jobs = db.jobs.filter(j => j.id !== d.id); save(); closeSheet(); rerender(); toast('Đã bỏ xếp');
  },
  tsShowAll: () => { ui.tsShowAll = true; rerender(); },
  forceUpdate: async () => {
    toast('Đang tải bản mới nhất…');
    try {
      for (const r of await navigator.serviceWorker?.getRegistrations?.() || []) await r.unregister();
      for (const k of await caches.keys()) await caches.delete(k);
    } catch { }
    localStorage.removeItem(SHEET_CACHE);
    location.reload();
  },
  shareBooth: d => shareText(`📸 Ảnh sự kiện${d.title ? ' ' + d.title : ''} – ${db.settings.bizName}\nXem & tải ảnh tại: ${boothUrl(d.id)}`, 'Ảnh sự kiện'),
  shareSheet: d => { const e = sheetEntries().find(x => x.id === d.id); if (e) shareText(sheetText(e)); },
  syncSheet: () => { toast('Đang cập nhật lịch…'); syncSheet(true); },
  jobFromBooking: d => {
    const b = db.bookings.find(x => x.id === d.id);
    jobForm(null, { bookingId: b.id, date: b.date, customer: `${b.eventType ? b.eventType + ' ' : ''}${b.customer}`, location: b.location, shootStart: b.shootTime, packageHours: b.hours, shootEnd: addHours(b.shootTime, b.hours), overtime: num(b.overtime), backdrops: b.backdrops || [] });
  },
  gotoJob: d => { const j = db.jobs.find(x => x.id === d.id); ui.selDay = j.date; ui.calMonth = j.date.slice(0, 7); ui.jobsMode = 'cal'; location.hash = '#jobs'; },
  bkFilter: d => { ui.bkFilter = d.v; rerender(); },
  newBooking: () => bookingForm(null),
  editBooking: d => bookingForm(d.id),
  delBooking: d => { if (!confirm('Xoá lịch thuê này?')) return; db.bookings = db.bookings.filter(b => b.id !== d.id); db.jobs.forEach(j => { if (j.bookingId === d.id) j.bookingId = ''; }); save(); closeSheet(); rerender(); },
  shareBooking: d => shareText(bookingText(db.bookings.find(b => b.id === d.id))),
  importXlsx: () => importXlsx(),
  newTs: () => tsForm(null),
  editTs: d => tsForm(d.id),
  delTs: d => { if (!confirm('Xoá bản chấm công này?')) return; db.timesheets = db.timesheets.filter(t => t.id !== d.id); save(); closeSheet(); rerender(); },
  payRange: d => {
    const now = new Date();
    if (d.v === 'this') { ui.payFrom = monthStart(now); ui.payTo = monthEnd(now); }
    if (d.v === 'prev') { const p = new Date(now.getFullYear(), now.getMonth() - 1, 1); ui.payFrom = monthStart(p); ui.payTo = monthEnd(p); }
    const base = parseYmd(ui.payFrom);
    if (d.v === 'h1') { ui.payFrom = monthStart(base); ui.payTo = ymd(new Date(base.getFullYear(), base.getMonth(), 15)); }
    if (d.v === 'h2') { ui.payFrom = ymd(new Date(base.getFullYear(), base.getMonth(), 16)); ui.payTo = monthEnd(base); }
    rerender();
  },
  payslip: d => openSheet('Phiếu lương', payslipHtml(d.id)),
  copyPayslip: d => shareText(payslipText(d.id), 'Phiếu lương'),
  printSheet: () => { document.body.classList.add('printing-sheet'); window.print(); setTimeout(() => document.body.classList.remove('printing-sheet'), 500); },
  newAdj: d => adjForm(d.id || db.staff.find(s => s.active)?.id),
  delAdj: d => { if (!confirm('Xoá khoản này?')) return; db.adjustments = db.adjustments.filter(a => a.id !== d.id); save(); closeSheet(); rerender(); },
  markPaid: d => {
    const r = payrollData(ui.payFrom, ui.payTo).rows.find(x => x.s.id === d.id);
    if (!confirm(`Xác nhận đã trả ${money(r.unpaid)} cho ${r.s.name}?`)) return;
    const now = today();
    r.ts.forEach(t => { if (!t.paid) { t.paid = true; t.paidAt = now; } });
    r.adj.forEach(a => { if (!a.paid) { a.paid = true; a.paidAt = now; } });
    db.payments.push({ id: uid(), staffId: d.id, from: ui.payFrom, to: ui.payTo, amount: r.unpaid, date: now });
    save(); rerender(); toast('Đã ghi nhận trả lương');
  },
  unmarkPaid: d => {
    if (!confirm('Huỷ trạng thái đã trả lương của nhân viên này trong kỳ?')) return;
    const r = payrollData(ui.payFrom, ui.payTo).rows.find(x => x.s.id === d.id);
    r.ts.forEach(t => { t.paid = false; delete t.paidAt; }); r.adj.forEach(a => { a.paid = false; delete a.paidAt; });
    db.payments = db.payments.filter(p => !(p.staffId === d.id && p.from === ui.payFrom && p.to === ui.payTo));
    save(); rerender();
  },
  exportPayroll: () => exportPayroll(),
  newStaff: () => staffForm(null),
  editStaff: d => staffForm(d.id),
  delStaff: d => {
    if (db.timesheets.some(t => t.staffId === d.id) || db.jobs.some(j => (j.staffIds || []).includes(d.id))) {
      if (confirm('Nhân viên này đã có job/chấm công nên không thể xoá (để giữ sổ lương).\nChuyển sang trạng thái "Đã nghỉ"?')) { staffById(d.id).active = false; save(); closeSheet(); rerender(); }
      return;
    }
    if (!confirm('Xoá nhân viên này?')) return;
    db.staff = db.staff.filter(s => s.id !== d.id); save(); closeSheet(); rerender();
  },
  newPkg: () => pkgForm(null),
  editPkg: d => pkgForm(d.id),
  delPkg: d => { if (!confirm('Xoá gói này?')) return; db.packages = db.packages.filter(p => p.id !== d.id); save(); closeSheet(); rerender(); },
  backup: () => download(`LamusePTB_saoluu_${today()}.json`, JSON.stringify({ app: 'LamusePTB', exportedAt: new Date().toISOString(), data: db }, null, 1), 'application/json'),
  restore: () => restore(),
  wipe: () => {
    if (!confirm('XOÁ TOÀN BỘ dữ liệu trên máy này? Hãy sao lưu trước!')) return;
    if (prompt('Gõ XOA để xác nhận') !== 'XOA') return;
    db = defaults(); save(); rerender(); toast('Đã xoá dữ liệu');
  },
  signOut: () => { if (confirm('Đăng xuất khỏi LamusePTB?')) window.LPTB_cloud?.signOut(); },
  editUser: d => userForm(d.id),
  blockUser: async d => {
    const u = window.LPTB_cloud.users.find(x => x.id === d.id);
    if (!confirm(`Khoá / từ chối ${u.name || u.email}? Người này sẽ không vào app được nữa.`)) return;
    await window.LPTB_cloud.setUser(d.id, { status: 'blocked' }); closeSheet(); toast('Đã khoá');
  },
  install: async () => { if (!installPrompt) return; installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; rerender(); },
};
document.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) return closeSheet();
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = ACTIONS[el.dataset.act]; if (!fn) return;
  e.preventDefault(); fn(el.dataset, el, e);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
$('#btnSettings').onclick = () => { location.hash = '#settings'; };
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });

/* ============ Khởi động ============ */
function applyRoleUI() {
  $('.tabbar a[data-tab=bookings]').style.display = isAdmin() ? '' : 'none';
  $('.tabbar a[data-tab=payroll]').style.display = canPay() ? '' : 'none';
  if ($('.tabbar a[data-tab=hq]')) $('.tabbar a[data-tab=hq]').style.display = isHQ() ? '' : 'none';
  $('.tabbar').style.gridTemplateColumns = `repeat(${$$('.tabbar a').filter(a => a.style.display !== 'none').length}, 1fr)`;
  document.body.classList.remove('gate');
}
let _rt;
// Cầu nối cho cloud.js (chế độ trực tuyến)
window.LPTB = {
  CLOUD, session, defaults, emptyDb, toast, esc,
  get db() { return db; }, set db(v) { db = v; },
  // Khi chủ/quản lý mở app: đồng bộ lại lịch rút gọn cho nhân viên (kể cả lịch thuê đã có từ trước)
  start() { applyRoleUI(); if (CLOUD && isAdmin()) save(); route(); syncSheet(true); },
  refresh() {
    clearTimeout(_rt);
    _rt = setTimeout(() => {
      if (document.body.classList.contains('gate')) return;
      _seCache = null;
      if (sheetUrl() !== sheet.url) syncSheet(true); // chủ vừa đổi link trang tính
      if (!$('#sheet:not(.hidden)')) route();
    }, 120);
  },
};
if (CLOUD) {
  document.body.classList.add('gate');
  $('#view').innerHTML = '<div class="empty"><div class="big">⏳</div>Đang kết nối máy chủ...</div>';
} else {
  if (!localStorage.getItem(STORE_KEY)) save();
  route(); syncSheet(true);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Tự cập nhật: mỗi lần mở app kiểm tra bản mới; có bản mới thì tải lại trang 1 lần
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => { }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => { }); });
}
