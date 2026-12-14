/* LamusePTB – 🏢 QUẢN LÝ TỔNG BỘ (chỉ chủ cửa hàng + 1 tài khoản được chủ cấp quyền)
 * Doanh thu thực tế · công nợ · cọc · dòng tiền · chi phí vận hành · lãi/lỗ từng job · BoothCMS · Trợ lý AI
 * Chạy chung phạm vi với app.js (dùng lại db, save, esc, money...). Dữ liệu nằm ở các bộ sưu tập hq_* (luật Firestore: chỉ tổng bộ).
 */
'use strict';

/* ============ Cấu hình & danh mục ============ */
const HQ_DEFAULT_ITEMS = [
  { id: 'paper', name: 'Thùng giấy in (2 cuộn giấy × 700 ảnh + 2 cuộn mực in nhiệt)', packPrice: 4300000, perPack: 1400, unit: 'ảnh', rule: 'print', ratio: 1 },
  { id: 'sleeve', name: 'Bọc ảnh', packPrice: 0, perPack: 100, unit: 'cái', rule: 'print', ratio: 1 },
  { id: 'album', name: 'Sổ dán ảnh', packPrice: 0, perPack: 1, unit: 'cuốn', rule: 'job', ratio: 1 },
];
const HQ_RULES = { print: 'Theo số ảnh in', job: 'Mỗi job', none: 'Chi phí chung (không chia theo job)' };
const HQ_OPEX = ['Mạng / internet', 'Taxi / đi lại', 'Xăng xe', 'Điện thoại', 'Thuê kho / mặt bằng', 'Marketing / quảng cáo', 'Sửa chữa máy', 'Mua thiết bị', 'Khác'];
const HQ_CHAT_KEY = 'lamuseptb.hq.chat';
const HQ_BOOTH_KEY = 'lamuseptb.hq.booth';

const hqCfg = () => {
  db.hq_cfg = db.hq_cfg || [];
  let c = db.hq_cfg.find(x => x.id === 'main');
  if (!c) { c = { id: 'main', scriptUrl: '', receivers: ['Đức', 'Linh'], otPerHour: 1500000, trackFrom: monthStart() }; db.hq_cfg.push(c); }
  return c;
};
const hqItems = () => { db.hq_items = db.hq_items || []; if (!db.hq_items.length) db.hq_items.push(...HQ_DEFAULT_ITEMS.map(x => ({ ...x }))); return db.hq_items; };
const hqBuys = () => (db.hq_buy = db.hq_buy || []);
const hqRecs = () => (db.hq_rev = db.hq_rev || []);
const hqRec = key => hqRecs().find(r => r.key === key);
// Đơn giá 1 đơn vị (1 ảnh / 1 cái / 1 cuốn): theo lần mua gần nhất, chưa mua thì theo giá trong danh mục
function hqUnitCost(item) {
  const last = hqBuys().filter(b => b.itemId === item.id && num(b.qty) > 0 && moneyIn(b.amount) > 0).sort((a, b) => b.date.localeCompare(a.date))[0];
  const per = Math.max(1, num(item.perPack) || 1);
  return last ? moneyIn(last.amount) / (num(last.qty) * per) : moneyIn(item.packPrice) / per;
}

/* ============ Danh sách job (từ trang tính + job trong app) ============ */
function hqBaseJobs() {
  const SE = sheetEntries();
  const out = SE.map(e => {
    const a = assignOf(e);
    const ids = entryStaff(e);
    return {
      key: e.id, date: e.date, customer: `${e.eventType ? e.eventType + ' ' : ''}${e.customer}`, location: e.location,
      hours: e.hours, overtime: e.overtime, backdrops: e.backdrops || [], shootTime: e.shootTime,
      staffIds: ids, staffNames: ids.length ? ids.map(staffName) : e.staffNames, phone: a?.customerPhone || '',
      machines: a?.machines || [], altIds: a ? [a.id] : [],
    };
  });
  db.jobs.filter(j => !j.sheetKey && !inSheet(SE, j.date, j.customer)).forEach(j => out.push({
    key: j.id, date: j.date, customer: j.customer || 'Job', location: j.location, hours: num(j.packageHours), overtime: num(j.overtime),
    backdrops: j.backdrops || [], shootTime: j.shootStart, staffIds: j.staffIds || [], staffNames: (j.staffIds || []).map(staffName),
    phone: j.customerPhone || '', machines: j.machines || [], altIds: [], booking: j.bookingId ? db.bookings.find(b => b.id === j.bookingId) : null,
  }));
  // Bản ghi doanh thu còn lại dù lịch gốc đã xoá khỏi trang tính
  const keys = new Set(out.map(x => x.key));
  hqRecs().filter(r => !keys.has(r.key)).forEach(r => out.push({ key: r.key, date: r.date, customer: r.customer || '(đã xoá khỏi lịch)', location: r.address || '', hours: 0, overtime: 0, backdrops: [], staffIds: [], staffNames: r.staffNames || [], phone: r.phone || '', machines: [], altIds: [], orphan: true }));
  return out.sort((a, b) => (a.date + (a.shootTime || '')).localeCompare(b.date + (b.shootTime || '')));
}
const hqTs = job => db.timesheets.filter(t => t.sheetKey === job.key || t.jobId === job.key || job.altIds.includes(t.jobId));
const hqPkgs = () => db.packages.filter(p => p.service === 'Photobooth');
const hqAddons = () => db.packages.filter(p => p.service !== 'Photobooth');
function hqGuessPkg(job) {
  const ps = hqPkgs();
  return ps.find(p => num(p.hours) === num(job.hours)) || ps.find(p => num(p.hours) === 2) || ps[0];
}

/* ============ Tính tiền từng job ============ */
function hqCalc(job) {
  const r = hqRec(job.key) || {};
  const cfg = hqCfg();
  const ts = hqTs(job);
  const otH = r.otMin != null && r.otMin !== '' ? num(r.otMin) / 60 : (ts.length ? Math.max(...ts.map(t => num(t.overtime))) : num(job.overtime));
  const pkg = r.pkgId ? pkgById(r.pkgId) : hqGuessPkg(job);
  const pkgPrice = r.pkgPrice != null && r.pkgPrice !== '' ? moneyIn(r.pkgPrice) : moneyIn(job.booking?.price) || moneyIn(pkg?.price);
  const otFee = r.otFee != null && r.otFee !== '' ? moneyIn(r.otFee) : Math.round(otH * moneyIn(cfg.otPerHour));
  const addons = (r.addons || []).reduce((s, a) => s + moneyIn(a.price), 0);
  const bdFee = r.bdFee != null && r.bdFee !== '' ? moneyIn(r.bdFee) : (job.backdrops || []).length * moneyIn(db.settings.backdropPrice);
  const auto = pkgPrice + otFee + addons + bdFee - moneyIn(r.discount);
  const total = moneyIn(r.totalOverride) || auto;
  const deposit = r.deposit != null && r.deposit !== '' ? moneyIn(r.deposit) : moneyIn(job.booking?.deposit);
  const collected = deposit + moneyIn(r.paidAmount);
  const pass = !!r.pass;
  const paid = pass || !!r.paidFull || (total > 0 && collected >= total);
  const staffCost = ts.reduce((s, t) => s + tsPay(t), 0);
  const prints = num(r.prints);
  const mats = pass ? [] : hqItems().filter(i => i.rule === 'print' || i.rule === 'job').map(i => {
    const qty = i.rule === 'print' ? prints * num(i.ratio || 1) : num(i.ratio || 1);
    return { name: i.name, qty, unit: i.unit, cost: Math.round(qty * hqUnitCost(i)) };
  }).filter(m => m.qty > 0);
  const matCost = mats.reduce((s, m) => s + m.cost, 0);
  const jobCosts = moneyIn(r.travel) + (r.costs || []).reduce((s, c) => s + moneyIn(c.amount), 0);
  const revenue = pass ? 0 : total;
  const cost = staffCost + matCost + jobCosts;
  return {
    job, r, ts, pkg, pkgPrice, otH, otFee, addons, bdFee, total, deposit, collected, due: Math.max(0, total - collected),
    pass, paid, staffCost, prints, mats, matCost, jobCosts, revenue, cost, profit: revenue - cost, hasRec: !!hqRec(job.key),
  };
}
const yesterday = () => ymd(new Date(Date.now() - 864e5));
// Job đã chạy ≥ 1 ngày mà chưa thu đủ tiền
// (chỉ tính từ ngày bắt đầu theo dõi công nợ, để lịch sử cũ đã thu ngoài app không bị báo nhầm)
const hqUnpaid = () => hqBaseJobs().filter(j => j.date <= yesterday() && j.date >= (hqCfg().trackFrom || '')).map(hqCalc).filter(c => !c.pass && !c.paid);

/* ============ Tổng hợp theo kỳ ============ */
function hqSummary(from, to) {
  const C = hqBaseJobs().filter(j => inRange(j.date, from, to)).map(hqCalc);
  const opex = hqBuys().filter(b => inRange(b.date, from, to) && (!b.itemId || hqItems().find(i => i.id === b.itemId)?.rule === 'none'));
  const stockBuy = hqBuys().filter(b => inRange(b.date, from, to) && b.itemId && hqItems().find(i => i.id === b.itemId)?.rule !== 'none');
  const S = {
    C, jobs: C.filter(c => !c.pass).length, passJobs: C.filter(c => c.pass).length,
    revenue: 0, collected: 0, due: 0, staff: 0, mats: 0, jobCosts: 0, prints: 0,
    opex: opex.reduce((s, b) => s + moneyIn(b.amount), 0), stockBuy: stockBuy.reduce((s, b) => s + moneyIn(b.amount), 0), opexList: opex,
    byService: {}, byMachine: {}, byStaff: {}, byReceiver: {}, missingPrice: 0, missingPrints: 0,
  };
  C.forEach(c => {
    if (c.pass) return;
    S.revenue += c.revenue; S.collected += Math.min(c.collected, c.total); S.due += c.due;
    S.staff += c.staffCost; S.mats += c.matCost; S.jobCosts += c.jobCosts; S.prints += c.prints;
    if (!c.total) S.missingPrice++;
    if (c.job.date <= today() && !c.prints) S.missingPrints++;
    const svc = c.pkg?.name || 'Photobooth'; S.byService[svc] = (S.byService[svc] || 0) + c.pkgPrice + c.otFee;
    (c.r.addons || []).forEach(a => { S.byService[a.name] = (S.byService[a.name] || 0) + moneyIn(a.price); });
    if (c.bdFee) S.byService['Thuê backdrop'] = (S.byService['Thuê backdrop'] || 0) + c.bdFee;
    const m = c.r.machine || (c.job.machines[0] ? 'Máy ' + c.job.machines[0] : 'Chưa rõ máy');
    S.byMachine[m] = S.byMachine[m] || { jobs: 0, prints: 0, revenue: 0 }; S.byMachine[m].jobs++; S.byMachine[m].prints += c.prints; S.byMachine[m].revenue += c.revenue;
    c.ts.forEach(t => { const n = staffName(t.staffId); S.byStaff[n] = (S.byStaff[n] || 0) + tsPay(t); });
    if (moneyIn(c.deposit)) { const k = c.r.depositTo || 'Chưa ghi người nhận'; S.byReceiver[k] = (S.byReceiver[k] || 0) + moneyIn(c.deposit); }
    if (moneyIn(c.r.paidAmount)) { const k = c.r.paidTo || 'Chưa ghi người nhận'; S.byReceiver[k] = (S.byReceiver[k] || 0) + moneyIn(c.r.paidAmount); }
  });
  S.cost = S.staff + S.mats + S.jobCosts + S.opex;
  S.profit = S.revenue - S.cost;
  return S;
}
// Tồn kho giấy ước tính = số ảnh đã mua − số ảnh đã in
function hqStock() {
  return hqItems().filter(i => i.rule !== 'none').map(i => {
    const bought = hqBuys().filter(b => b.itemId === i.id).reduce((s, b) => s + num(b.qty) * Math.max(1, num(i.perPack)), 0);
    const C = hqBaseJobs().filter(j => j.date <= today()).map(hqCalc).filter(c => !c.pass);
    const used = C.reduce((s, c) => s + (i.rule === 'print' ? c.prints * num(i.ratio || 1) : (c.job.date <= today() && c.hasRec ? num(i.ratio || 1) : 0)), 0);
    return { item: i, bought, used, left: bought - used };
  }).filter(s => s.bought > 0);
}

/* ============ Giao diện ============ */
ui.hqTab = ui.hqTab || 'dash';
ui.hqFrom = ui.hqFrom || monthStart();
ui.hqTo = ui.hqTo || monthEnd();
ui.hqFilter = ui.hqFilter || 'all';
TITLES.hq = 'Quản lý tổng bộ';
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
const kpi = (label, value, cls = '', sub = '') => `<div class="kpi ${cls}"><div class="k">${label}</div><div class="v">${value}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
const bars = (rows, fmt = money) => {
  const max = Math.max(1, ...rows.map(r => Math.abs(r[1])));
  return rows.length ? `<div class="hbars">${rows.map(([k, v, c]) => `<div class="hbar"><span class="l">${esc(k)}</span><span class="b"><i style="width:${Math.max(2, Math.abs(v) / max * 100)}%;${c ? 'background:' + c : ''}"></i></span><span class="v">${fmt(v)}</span></div>`).join('')}</div>` : '<div class="small muted">Chưa có dữ liệu</div>';
};
function hqRange() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const P = [
    ['Tháng này', monthStart(), monthEnd()],
    ['Tháng trước', ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))],
    ['3 tháng', ymd(new Date(y, m - 2, 1)), monthEnd()],
    ['Năm nay', `${y}-01-01`, `${y}-12-31`],
  ];
  return `<div class="row wrap gap mb">${P.map(([l, f, t]) => `<button class="btn sm ${ui.hqFrom === f && ui.hqTo === t ? '' : 'light'}" data-act="hqRange" data-f="${f}" data-t="${t}">${l}</button>`).join('')}
    <input type="date" id="hqFrom" value="${ui.hqFrom}" style="width:auto"> → <input type="date" id="hqTo" value="${ui.hqTo}" style="width:auto"></div>`;
}
VIEWS.hq = () => {
  if (!isHQ()) return '<div class="empty"><div class="big">🔒</div>Chỉ chủ cửa hàng và người được cấp quyền mới xem được.</div>';
  const tabs = [['dash', '📊 Tổng quan'], ['rev', '💵 Doanh thu'], ['cost', '🧾 Chi phí'], ['booth', '📸 BoothCMS'], ['ai', '🤖 Trợ lý AI'], ['cfg', '⚙︎']];
  const head = `<div class="seg mb hq-seg">${tabs.map(([k, l]) => `<button data-act="hqTab" data-v="${k}" class="${ui.hqTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const body = ({ dash: hqDash, rev: hqRevView, cost: hqCostView, booth: hqBoothView, ai: hqAiView, cfg: hqCfgView }[ui.hqTab] || hqDash)();
  return head + body;
};
VIEW_MOUNT.hq = () => {
  const f = $('#hqFrom'), t = $('#hqTo');
  if (f) f.onchange = e => { ui.hqFrom = e.target.value; rerender(); };
  if (t) t.onchange = e => { ui.hqTo = e.target.value; rerender(); };
  if (ui.hqTab === 'ai') hqAiMount();
  if (ui.hqTab === 'booth' && hqBoothStale()) hqBoothSync(false);
};

function hqAlertCard() {
  const U = hqUnpaid();
  if (!U.length) return '<div class="card ok-card small">✅ Tất cả job đã chạy đều đã thu đủ tiền.</div>';
  return `<div class="card alert-card"><h3>🔔 ${U.length} job đã chạy nhưng CHƯA THANH TOÁN</h3>
    <div class="small mb">Còn phải thu: <b class="money">${money(U.reduce((s, c) => s + c.due, 0))}</b>${U.some(c => !c.total) ? ' (+ job chưa nhập giá)' : ''}</div>
    ${U.slice(0, 12).map(c => `<div class="list-row" data-act="hqRec" data-k="${esc(c.job.key)}">
      <span><b>${fmtDM(c.job.date)}</b> · ${esc(c.job.customer)}${c.job.phone ? ' · ' + esc(c.job.phone) : ''}</span>
      <span class="chip bad">${c.total ? 'Nợ ' + money(c.due) : 'Chưa nhập giá'}</span></div>`).join('')}
    ${U.length > 12 ? `<div class="small muted">… và ${U.length - 12} job khác (xem tab Doanh thu)</div>` : ''}</div>`;
}
function hqDash() {
  const S = hqSummary(ui.hqFrom, ui.hqTo);
  // Xu hướng 6 tháng
  const now = new Date(); const months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const s = hqSummary(ymd(d), ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0))); months.push([`T${d.getMonth() + 1}`, s]); }
  const maxM = Math.max(1, ...months.map(([, s]) => Math.max(s.revenue, s.cost)));
  const trend = `<div class="vbars">${months.map(([l, s]) => `<div class="vcol"><div class="vstack">
      <i class="rev" style="height:${s.revenue / maxM * 100}%" title="Doanh thu ${money(s.revenue)}"></i>
      <i class="cost" style="height:${s.cost / maxM * 100}%" title="Chi phí ${money(s.cost)}"></i></div>
      <div class="vl">${l}</div><div class="vp ${s.profit < 0 ? 'neg' : ''}">${Math.round(s.profit / 1e5) / 10}tr</div></div>`).join('')}</div>
    <div class="tiny muted">▮ nâu: doanh thu · ▮ xám: chi phí · số dưới: lợi nhuận (triệu)</div>`;
  const stock = hqStock();
  const warn = [];
  if (S.missingPrice) warn.push(`⚠️ <b>${S.missingPrice} job</b> chưa có giá → doanh thu đang thiếu. Vào tab 💵 Doanh thu để nhập.`);
  if (S.missingPrints) warn.push(`🖨 <b>${S.missingPrints} job</b> đã chạy chưa có số lượt in → bấm <b>📸 BoothCMS → Đồng bộ</b>.`);
  stock.filter(s => s.item.rule === 'print' && s.left < 700).forEach(s => warn.push(`📦 <b>${esc(s.item.name)}</b> còn khoảng <b>${Math.max(0, Math.round(s.left))} ${esc(s.item.unit)}</b> – nên mua thêm.`));
  return hqRange() + hqAlertCard() + `
  <div class="kpis">
    ${kpi('Doanh thu', money(S.revenue), 'k-rev', `${S.jobs} job${S.passJobs ? ` · ${S.passJobs} pass` : ''}`)}
    ${kpi('Đã thu', money(S.collected), 'k-ok', pct(S.collected, S.revenue))}
    ${kpi('Công nợ', money(S.due), S.due ? 'k-bad' : '', S.due ? 'cần thu' : 'không nợ')}
    ${kpi('Tổng chi phí', money(S.cost), '', pct(S.cost, S.revenue) + ' doanh thu')}
    ${kpi('Lợi nhuận thực', money(S.profit), S.profit >= 0 ? 'k-ok' : 'k-bad', 'biên ' + pct(S.profit, S.revenue))}
    ${kpi('Lượt in', S.prints.toLocaleString('vi-VN'), '', S.jobs ? `TB ${Math.round(S.prints / S.jobs)}/job` : '')}
    ${kpi('Giá trị TB / job', money(S.jobs ? S.revenue / S.jobs : 0))}
    ${kpi('Lãi TB / job', money(S.jobs ? S.profit / S.jobs : 0))}
  </div>
  ${warn.length ? `<div class="card small">${warn.join('<br>')}</div>` : ''}
  <div class="card"><h3>📈 6 tháng gần nhất</h3>${trend}</div>
  <div class="card"><h3>🧮 Cơ cấu chi phí</h3>${bars([['Lương nhân viên', S.staff, '#8a5a2b'], ['Vật tư (giấy, bọc, sổ)', S.mats, '#b07d3e'], ['Chi phí theo job (taxi…)', S.jobCosts, '#c9a26b'], ['Vận hành chung', S.opex, '#9e9e9e']])}
    <div class="tiny muted mt">Vật tư tính theo mức dùng thực tế (ảnh in × đơn giá). Tiền mua vật tư nhập kho trong kỳ: <b>${money(S.stockBuy)}</b>.</div></div>
  <div class="card"><h3>💼 Doanh thu theo dịch vụ</h3>${bars(Object.entries(S.byService).sort((a, b) => b[1] - a[1]))}</div>
  <div class="card"><h3>🖨 Theo máy</h3>${Object.keys(S.byMachine).length ? `<table class="tbl"><tr><th>Máy</th><th>Job</th><th>Lượt in</th><th>Doanh thu</th></tr>${Object.entries(S.byMachine).sort((a, b) => b[1].revenue - a[1].revenue).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.jobs}</td><td>${v.prints}</td><td>${money(v.revenue)}</td></tr>`).join('')}</table>` : '<div class="small muted">Chưa có</div>'}</div>
  <div class="card"><h3>💰 Dòng tiền theo người nhận</h3>${bars(Object.entries(S.byReceiver).sort((a, b) => b[1] - a[1]))}<div class="tiny muted mt">Tiền cọc + tiền thu còn lại của các job trong kỳ.</div></div>
  <div class="card"><h3>👥 Lương theo nhân viên</h3>${bars(Object.entries(S.byStaff).sort((a, b) => b[1] - a[1]))}</div>
  ${stock.length ? `<div class="card"><h3>📦 Tồn kho vật tư (ước tính)</h3>${stock.map(s => `<div class="small">${esc(s.item.name)}: mua ${Math.round(s.bought)} · đã dùng ${Math.round(s.used)} · <b>còn ${Math.round(s.left)} ${esc(s.item.unit)}</b></div>`).join('')}</div>` : ''}
  <div class="btns mb"><button class="btn light" data-act="hqExport">⬇ Xuất báo cáo CSV</button><button class="btn light" data-act="hqTab" data-v="ai">🤖 Hỏi trợ lý AI</button></div>`;
}

/* ---- 💵 Doanh thu & công nợ ---- */
function hqStatus(c) {
  if (c.pass) return '<span class="chip">Pass</span>';
  if (!c.total) return '<span class="chip warn">Chưa nhập giá</span>';
  if (c.paid) return '<span class="chip ok">Đã thu đủ</span>';
  if (c.collected) return `<span class="chip info">Đã cọc ${money(c.collected)}</span>`;
  return '<span class="chip bad">Chưa thu</span>';
}
function hqRevView() {
  const all = hqBaseJobs().filter(j => inRange(j.date, ui.hqFrom, ui.hqTo)).map(hqCalc);
  const F = { all: () => true, due: c => !c.pass && !c.paid && c.job.date <= today() && c.job.date >= (hqCfg().trackFrom || ''), up: c => c.job.date > today(), paid: c => c.paid && !c.pass };
  const list = all.filter(F[ui.hqFilter] || F.all);
  const seg = `<div class="seg mb">${[['all', 'Tất cả'], ['due', 'Chưa thu'], ['up', 'Sắp tới'], ['paid', 'Đã thu']].map(([k, l]) => `<button data-act="hqFilter" data-v="${k}" class="${ui.hqFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  return hqRange() + seg + (list.length ? list.map(c => `<div class="card hq-job" data-act="hqRec" data-k="${esc(c.job.key)}">
    <div class="row between"><b>${fmtDate(c.job.date)}</b>${hqStatus(c)}</div>
    <div><b>${esc(c.job.customer)}</b>${c.job.phone ? ` · ${esc(c.job.phone)}` : ''}</div>
    <div class="small muted">👥 ${esc((c.job.staffNames || []).join(' – ') || 'chưa xếp NV')}${c.r.machine ? ` · 🖨 ${esc(c.r.machine)}` : ''}${c.prints ? ` · ${c.prints} lượt in` : ''}</div>
    <div class="small">${esc(c.pkg?.name || '')}${c.otH ? ` + PS ${otLabel(c.otH)}` : ''}${(c.r.addons || []).length ? ' + ' + c.r.addons.map(a => esc(a.name)).join(', ') : ''}</div>
    <div class="row between small mt"><span>Tổng <b>${money(c.total)}</b> · Còn <b class="${c.due && !c.pass ? 'neg' : ''}">${money(c.pass ? 0 : c.due)}</b></span><span>Lãi <b class="${c.profit < 0 ? 'neg' : 'pos'}">${money(c.profit)}</b></span></div>
  </div>`).join('') : '<div class="empty">Không có job trong kỳ này</div>');
}
function hqRecForm(key) {
  const job = hqBaseJobs().find(j => j.key === key); if (!job) return toast('Không tìm thấy job');
  const c = hqCalc(job); const r = c.r; const cfg = hqCfg();
  const recv = cfg.receivers || [];
  const pkgOpts = db.packages.map(p => `<option value="${p.id}" data-price="${moneyIn(p.price)}" ${p.id === (r.pkgId || c.pkg?.id) ? 'selected' : ''}>${esc(p.service)} · ${esc(p.name)} – ${money(p.price)}</option>`).join('');
  const addonSel = new Set((r.addons || []).map(a => a.pkgId || a.name));
  const recvSel = (name, val) => `<select name="${name}"><option value="">— Ai nhận —</option>${recv.map(x => `<option ${x === val ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  const dt = v => v ? String(v).slice(0, 16) : '';
  openSheet('💵 ' + job.customer, `<form class="form" id="f">
    <div class="card" style="margin:10px 0 0">
      <div class="small">🗓 ${fmtDate(job.date)}${job.shootTime ? ' · ' + esc(job.shootTime) : ''}</div>
      <div class="small">📍 ${mapLink(job.location) || '—'}</div>
      <div class="small">👥 ${esc((job.staffNames || []).join(' – ') || 'chưa xếp')}</div>
      <div class="small">⏱ Chấm công: ${c.ts.length ? c.ts.map(t => `${esc(staffName(t.staffId))} ${fmtH(t.workHours)}${num(t.overtime) ? ` (PS ${otLabel(t.overtime)})` : ''}`).join(', ') : '<span class="muted">chưa có</span>'}</div>
      <div class="small">📸 BoothCMS: ${r.boothName ? `${esc(r.boothName)} · ${esc(r.machine || '')} · <b>${num(r.prints)} lượt in</b> · <a class="link" target="_blank" rel="noopener" href="${BOOTH_EVENT}${esc(r.boothId)}">gallery</a>` : '<span class="muted">chưa ghép – vào tab 📸 BoothCMS</span>'}</div>
    </div>
    <div class="two">
      <div><label>📞 SĐT khách</label><input name="phone" type="tel" value="${esc(r.phone ?? job.phone)}"></div>
      <div><label>📍 Địa chỉ</label><input name="address" value="${esc(r.address ?? job.location)}"></div>
    </div>
    <label class="chk-row"><input type="checkbox" name="pass" ${r.pass ? 'checked' : ''}> Pass cho đối tác / không tính doanh thu</label>
    <h3 class="mt">Gói & dịch vụ</h3>
    <label>Gói chụp</label><select name="pkgId">${pkgOpts}</select>
    <div class="two">
      <div><label>Giá gói</label><input name="pkgPrice" inputmode="numeric" value="${moneyFmt(c.pkgPrice)}"></div>
      <div><label>Phát sinh (phút)</label><input name="otMin" type="number" min="0" step="15" value="${Math.round(c.otH * 60)}"></div>
    </div>
    <div class="two">
      <div><label>Tiền phát sinh</label><input name="otFee" inputmode="numeric" value="${moneyFmt(c.otFee)}"></div>
      <div><label>Thuê backdrop</label><input name="bdFee" inputmode="numeric" value="${moneyFmt(c.bdFee)}"></div>
    </div>
    <label>Dịch vụ thêm</label>
    <div class="checks" style="grid-template-columns:1fr">${hqAddons().map(p => `<label><input type="checkbox" name="addons" value="${p.id}" ${addonSel.has(p.id) || addonSel.has(p.name) ? 'checked' : ''}> ${esc(p.service)} · ${esc(p.name)} – ${money(p.price)}</label>`).join('')}</div>
    <div class="two">
      <div><label>Giảm giá</label><input name="discount" inputmode="numeric" value="${moneyFmt(r.discount)}"></div>
      <div><label>Tổng chốt (để trống = tự tính)</label><input name="totalOverride" inputmode="numeric" value="${moneyFmt(r.totalOverride)}"></div>
    </div>
    <h3 class="mt">Thanh toán</h3>
    <div class="three">
      <div><label>Tiền cọc</label><input name="deposit" inputmode="numeric" value="${moneyFmt(c.deposit)}"></div>
      <div><label>Ai nhận cọc</label>${recvSel('depositTo', r.depositTo)}</div>
      <div><label>Lúc</label><input name="depositAt" type="datetime-local" value="${dt(r.depositAt)}"></div>
    </div>
    <div class="three">
      <div><label>Thu phần còn lại</label><input name="paidAmount" inputmode="numeric" value="${moneyFmt(r.paidAmount)}"></div>
      <div><label>Ai nhận</label>${recvSel('paidTo', r.paidTo)}</div>
      <div><label>Lúc</label><input name="paidAt" type="datetime-local" value="${dt(r.paidAt)}"></div>
    </div>
    <label class="chk-row"><input type="checkbox" name="paidFull" ${r.paidFull ? 'checked' : ''}> ✅ Đã thanh toán đủ</label>
    <label>📷 Ảnh xác nhận (chuyển khoản, biên nhận…)</label>
    <div class="photo-grid" id="proofs"><div class="small muted">Đang tải…</div></div>
    <input type="file" accept="image/*" id="proofIn" multiple>
    <h3 class="mt">Chi phí riêng của job</h3>
    <div class="two">
      <div><label>🚕 Taxi / đi lại</label><input name="travel" inputmode="numeric" value="${moneyFmt(r.travel)}"></div>
      <div><label>🖨 Lượt in</label><input name="prints" type="number" min="0" value="${num(r.prints) || ''}"></div>
    </div>
    <div id="costRows">${(r.costs || []).map(x => hqCostRow(x)).join('')}</div>
    <button type="button" class="btn sm light" id="addCost">+ Thêm chi phí</button>
    <label class="mt">Ghi chú</label><textarea name="note">${esc(r.note || '')}</textarea>
    <div class="calc" id="calc"></div>
    <div class="form-actions">
      <button type="button" class="btn light" data-act="hqShareBill" data-k="${esc(key)}">↗ Gửi khách</button>
      <button class="btn" type="submit">Lưu</button>
    </div></form>`, body => {
    const f = $('#f', body);
    const recId = 'rev_' + key;
    const loadProofs = async () => {
      const L = await hqProofStore.list(recId);
      $('#proofs', body).innerHTML = L.length ? L.map(p => `<div class="ph"><img src="${p.data}" data-act="hqZoom"><button type="button" class="ph-del" data-act="hqDelProof" data-id="${p.id}">✕</button></div>`).join('') : '<div class="small muted">Chưa có ảnh</div>';
    };
    loadProofs();
    $('#proofIn', body).onchange = async e => {
      for (const file of e.target.files) {
        try { const data = await compressImage(file, 1400, 0.7); await hqProofStore.add({ id: uid(), recId, data, at: Date.now(), uid: session.uid || '' }); }
        catch (err) { toast('Không tải được ảnh: ' + (err.message || err)); }
      }
      e.target.value = ''; loadProofs(); toast('Đã lưu ảnh xác nhận');
    };
    body.addEventListener('hq-proof-changed', loadProofs);
    $('#addCost', body).onclick = () => { $('#costRows', body).insertAdjacentHTML('beforeend', hqCostRow({})); };
    f.pkgId.onchange = () => { f.pkgPrice.value = moneyFmt(f.pkgId.selectedOptions[0]?.dataset.price); calc(); };
    f.otMin.oninput = () => { f.otFee.value = moneyFmt(Math.round(num(f.otMin.value) / 60 * moneyIn(cfg.otPerHour))); };
    $$('input[inputmode=numeric]', f).forEach(i => i.addEventListener('blur', () => { i.value = moneyFmt(i.value); }));
    const read = () => {
      const o = formData(f);
      const addons = o._all('addons').map(id => { const p = pkgById(id); return p ? { pkgId: p.id, name: `${p.service} · ${p.name}`, price: moneyIn(p.price) } : null; }).filter(Boolean);
      const costs = $$('.cost-row', f).map(row => ({ name: $('.cn', row).value.trim(), amount: moneyIn($('.ca', row).value) })).filter(x => x.name || x.amount);
      const pkg = pkgById(o.pkgId);
      return {
        key, date: job.date, customer: job.customer, staffNames: job.staffNames || [], phone: o.phone.trim(), address: o.address.trim(),
        pass: !!o.pass, pkgId: o.pkgId, pkgName: pkg?.name || '', pkgPrice: moneyIn(o.pkgPrice), otMin: num(o.otMin), otFee: moneyIn(o.otFee),
        bdFee: moneyIn(o.bdFee), addons, discount: moneyIn(o.discount), totalOverride: moneyIn(o.totalOverride),
        deposit: moneyIn(o.deposit), depositTo: o.depositTo, depositAt: o.depositAt, paidAmount: moneyIn(o.paidAmount), paidTo: o.paidTo, paidAt: o.paidAt,
        paidFull: !!o.paidFull, travel: moneyIn(o.travel), prints: num(o.prints), costs, note: o.note.trim(),
      };
    };
    const calc = () => {
      const tmp = { ...(hqRec(key) || {}), ...read() };
      const saved = hqRec(key); const i = hqRecs().indexOf(saved);
      if (i >= 0) hqRecs()[i] = tmp; else hqRecs().push(tmp);
      const x = hqCalc(job);
      if (i >= 0) hqRecs()[i] = saved; else hqRecs().pop();
      $('#calc', body).innerHTML = `Tổng: <b>${money(x.total)}</b> · đã thu ${money(x.collected)} · <b class="${x.due ? 'neg' : 'pos'}">còn ${money(x.due)}</b><br>
        Chi phí: lương ${money(x.staffCost)} + vật tư ${money(x.matCost)}${x.mats.length ? ` (${x.mats.map(m => `${Math.round(m.qty)} ${esc(m.unit)} ${esc(m.name.split('(')[0].trim().toLowerCase())}`).join(', ')})` : ''} + job ${money(x.jobCosts)} = <b>${money(x.cost)}</b><br>
        Lợi nhuận job: <b class="${x.profit < 0 ? 'neg' : 'pos'}">${money(x.profit)}</b>`;
    };
    f.addEventListener('input', calc); f.addEventListener('change', calc); calc();
    f.onsubmit = e => {
      e.preventDefault();
      const data = read(); const old = hqRec(key);
      if (old) Object.assign(old, data, { updatedAt: Date.now() }); else hqRecs().push({ id: uid(), ...data, boothId: '', updatedAt: Date.now() });
      save(); closeSheet(); rerender(); toast('Đã lưu doanh thu job');
    };
  });
}
const hqCostRow = x => `<div class="two cost-row"><div><input class="cn" placeholder="Tên chi phí (VD: gửi xe, ăn trưa)" value="${esc(x.name || '')}"></div><div><input class="ca" inputmode="numeric" placeholder="Số tiền" value="${moneyFmt(x.amount)}"></div></div>`;
// Kho ảnh xác nhận thanh toán (trực tuyến: bộ sưu tập hq_proof chỉ tổng bộ đọc được)
const hqProofStore = {
  list: async id => window.LPTB_cloud?.hqProofs ? window.LPTB_cloud.hqProofs.list(id) : (db.hq_proof || []).filter(p => p.recId === id),
  add: async p => { if (window.LPTB_cloud?.hqProofs) return window.LPTB_cloud.hqProofs.add(p); (db.hq_proof = db.hq_proof || []).push(p); save(); },
  del: async id => { if (window.LPTB_cloud?.hqProofs) return window.LPTB_cloud.hqProofs.del(id); db.hq_proof = (db.hq_proof || []).filter(p => p.id !== id); save(); },
};
function hqBillText(key) {
  const job = hqBaseJobs().find(j => j.key === key); const c = hqCalc(job);
  return `🧾 ${db.settings.bizName.toUpperCase()} – THÔNG TIN THANH TOÁN
👰 ${job.customer} · ${fmtDate(job.date)}
📦 ${c.pkg?.name || 'Photobooth'}: ${money(c.pkgPrice)}${c.otFee ? `\n➕ Phát sinh ${otLabel(c.otH)}: ${money(c.otFee)}` : ''}${(c.r.addons || []).map(a => `\n➕ ${a.name}: ${money(a.price)}`).join('')}${c.bdFee ? `\n🎨 Backdrop: ${money(c.bdFee)}` : ''}${moneyIn(c.r.discount) ? `\n🎁 Giảm: -${money(c.r.discount)}` : ''}
💰 Tổng: ${money(c.total)}
✅ Đã thanh toán: ${money(c.collected)}
👉 Còn lại: ${money(c.due)}${c.r.boothId ? `\n📸 Ảnh sự kiện: ${BOOTH_EVENT}${c.r.boothId}` : ''}
Cảm ơn quý khách đã tin chọn ${db.settings.bizName}! 💛`;
}

/* ---- 🧾 Chi phí vận hành ---- */
function hqCostView() {
  const items = hqItems();
  const buys = hqBuys().filter(b => inRange(b.date, ui.hqFrom, ui.hqTo)).sort((a, b) => b.date.localeCompare(a.date));
  const total = buys.reduce((s, b) => s + moneyIn(b.amount), 0);
  return hqRange() + `
  <div class="card"><div class="row between"><h3>📦 Danh mục vật tư / chi phí</h3><button class="btn sm" data-act="hqItem">+ Thêm hạng mục</button></div>
    ${items.map(i => `<div class="list-row" data-act="hqItem" data-id="${i.id}"><span><b>${esc(i.name)}</b><br><span class="tiny muted">${HQ_RULES[i.rule] || ''}${i.rule !== 'none' ? ` · 1 lần mua = ${num(i.perPack)} ${esc(i.unit)}` : ''}</span></span>
      <span class="small">${i.rule !== 'none' ? `${money(hqUnitCost(i))}/${esc(i.unit)}` : ''}</span></div>`).join('')}
    <div class="tiny muted mt">Đơn giá lấy theo lần mua gần nhất. Giấy in: ${money(4300000)} / 1.400 ảnh ≈ ${money(4300000 / 1400)}/ảnh.</div></div>
  <div class="card"><div class="row between"><h3>🧾 Chi tiêu trong kỳ</h3><button class="btn sm" data-act="hqBuy">+ Ghi chi tiêu</button></div>
    <div class="small mb">Tổng: <b class="money">${money(total)}</b></div>
    ${buys.length ? buys.map(b => { const it = items.find(i => i.id === b.itemId); return `<div class="list-row" data-act="hqBuy" data-id="${b.id}">
      <span><b>${fmtDM(b.date)}</b> · ${esc(it ? it.name : b.category || 'Khác')}${num(b.qty) && it ? ` × ${num(b.qty)}` : ''}${b.by ? ` <span class="tiny muted">· ${esc(b.by)} chi</span>` : ''}${b.note ? `<br><span class="tiny muted">${esc(b.note)}</span>` : ''}</span>
      <b>${money(b.amount)}</b></div>`; }).join('') : '<div class="small muted">Chưa có chi tiêu nào trong kỳ</div>'}</div>`;
}
function hqItemForm(id) {
  const it = id ? hqItems().find(i => i.id === id) : { name: '', packPrice: 0, perPack: 1, unit: 'cái', rule: 'print', ratio: 1 };
  openSheet(id ? 'Sửa hạng mục' : 'Thêm hạng mục', `<form class="form" id="f">
    <label>Tên hạng mục *</label><input name="name" required value="${esc(it.name)}" placeholder="VD: Thùng giấy in, bọc ảnh, sổ dán ảnh, mạng…">
    <label>Cách tính vào job</label><select name="rule">${Object.entries(HQ_RULES).map(([k, v]) => `<option value="${k}" ${k === it.rule ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <div class="three">
      <div><label>Giá 1 lần mua</label><input name="packPrice" inputmode="numeric" value="${moneyFmt(it.packPrice)}"></div>
      <div><label>Số lượng / lần mua</label><input name="perPack" type="number" min="1" value="${num(it.perPack) || 1}"></div>
      <div><label>Đơn vị</label><input name="unit" value="${esc(it.unit || '')}"></div>
    </div>
    <label>Dùng bao nhiêu cho 1 ảnh in / 1 job</label><input name="ratio" type="number" step="0.01" min="0" value="${num(it.ratio) || 1}">
    <div class="hint">VD: giấy in "Theo số ảnh in", 1.400 ảnh/thùng, dùng 1/ảnh. Bọc ảnh: 1 cái/ảnh. Sổ dán ảnh: "Mỗi job", 1 cuốn/job.</div>
    <div class="form-actions">${id && !HQ_DEFAULT_ITEMS.some(d => d.id === id) ? `<button type="button" class="btn danger" data-act="hqDelItem" data-id="${id}">Xoá</button>` : ''}<button class="btn" type="submit">Lưu</button></div></form>`, body => {
    const f = $('#f', body);
    f.onsubmit = e => {
      e.preventDefault(); const o = formData(f);
      const data = { name: o.name.trim(), rule: o.rule, packPrice: moneyIn(o.packPrice), perPack: num(o.perPack) || 1, unit: o.unit.trim(), ratio: num(o.ratio) };
      if (id) Object.assign(it, data); else hqItems().push({ id: uid(), ...data });
      save(); closeSheet(); rerender(); toast('Đã lưu hạng mục');
    };
  });
}
function hqBuyForm(id) {
  const b = id ? hqBuys().find(x => x.id === id) : { date: today(), itemId: 'paper', qty: 1, amount: 0, category: '', by: '', note: '' };
  const items = hqItems(); const recv = hqCfg().receivers || [];
  openSheet(id ? 'Sửa chi tiêu' : 'Ghi chi tiêu', `<form class="form" id="f">
    <div class="two"><div><label>Ngày mua *</label><input type="date" name="date" required value="${esc(b.date)}"></div>
      <div><label>Ai chi</label><input name="by" list="hqRecv" value="${esc(b.by || '')}"><datalist id="hqRecv">${recv.map(x => `<option>${esc(x)}</option>`).join('')}</datalist></div></div>
    <label>Hạng mục</label><select name="itemId"><option value="">— Chi phí khác (ghi tên bên dưới) —</option>${items.map(i => `<option value="${i.id}" data-price="${moneyIn(i.packPrice)}" ${i.id === b.itemId ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
    <div id="catBox"><label>Tên chi phí</label><input name="category" list="hqOpex" value="${esc(b.category || '')}" placeholder="VD: Mạng tháng 12, taxi chở máy…"><datalist id="hqOpex">${HQ_OPEX.map(x => `<option>${esc(x)}</option>`).join('')}</datalist></div>
    <div class="two"><div><label>Số lượng (lần mua / thùng)</label><input name="qty" type="number" min="0" step="1" value="${num(b.qty) || 1}"></div>
      <div><label>Thành tiền *</label><input name="amount" inputmode="numeric" required value="${moneyFmt(b.amount)}"></div></div>
    <label>Ghi chú</label><input name="note" value="${esc(b.note || '')}">
    <div class="form-actions">${id ? `<button type="button" class="btn danger" data-act="hqDelBuy" data-id="${id}">Xoá</button>` : ''}<button class="btn" type="submit">Lưu</button></div></form>`, body => {
    const f = $('#f', body);
    const upd = () => { $('#catBox', body).style.display = f.itemId.value ? 'none' : ''; };
    const autoPrice = () => { const p = moneyIn(f.itemId.selectedOptions[0]?.dataset.price); if (p && f.itemId.value) f.amount.value = moneyFmt(p * (num(f.qty.value) || 1)); };
    f.itemId.onchange = () => { upd(); autoPrice(); }; f.qty.oninput = autoPrice; upd();
    if (!id) autoPrice();
    f.amount.addEventListener('blur', () => { f.amount.value = moneyFmt(f.amount.value); });
    f.onsubmit = e => {
      e.preventDefault(); const o = formData(f);
      const data = { date: o.date, itemId: o.itemId, category: o.itemId ? '' : o.category.trim(), qty: num(o.qty), amount: moneyIn(o.amount), by: o.by.trim(), note: o.note.trim() };
      if (id) Object.assign(b, data); else hqBuys().push({ id: uid(), ...data });
      save(); closeSheet(); rerender(); toast('Đã ghi chi tiêu');
    };
  });
}

/* ---- 📸 BoothCMS: lấy sự kiện + lượt in + máy, tự ghép vào job ---- */
const hqBooth = { data: null, loading: false, error: '' };
try { hqBooth.data = JSON.parse(localStorage.getItem(HQ_BOOTH_KEY) || 'null'); } catch { }
const hqBoothStale = () => !hqBooth.loading && (!hqBooth.data || Date.now() - (hqBooth.data.savedAt || 0) > 30 * 60 * 1000);
const hqScript = () => String(hqCfg().scriptUrl || '').trim();
async function hqBoothSync(force) {
  if (!hqScript()) { hqBooth.error = 'Chưa gắn máy chủ tổng bộ (⚙︎ Cài đặt tổng bộ)'; if (force) rerender(); return; }
  if (hqBooth.loading) return;
  hqBooth.loading = true; hqBooth.error = ''; if (force) rerender();
  try {
    const u = hqScript(); const res = await fetch(u + (u.includes('?') ? '&' : '?') + 'action=booth&t=' + Date.now());
    const d = await res.json();
    if (!d.ok) throw new Error(d.error === 'unauthorized' ? 'Sai mã bí mật trong link máy chủ tổng bộ' : d.error);
    hqBooth.data = { ...d, savedAt: Date.now() };
    localStorage.setItem(HQ_BOOTH_KEY, JSON.stringify(hqBooth.data));
    const n = hqBoothAutoMatch();
    if (n) toast(`Đã tự ghép ${n} sự kiện BoothCMS vào job`);
  } catch (e) { hqBooth.error = e.message || String(e); }
  hqBooth.loading = false;
  if (location.hash.startsWith('#hq')) rerender();
}
// Ngày diễn ra theo giờ Việt Nam
const vnDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : ymd(new Date(d.getTime() + (7 * 60 + d.getTimezoneOffset()) * 60000)); };
const STOP = new Set(['tiec', 'cuoi', 'le', 'sinh', 'nhat', 'su', 'kien', 'event', 'va', 'and', 'party', 'wedding', 'thoi', 'noi', 'ky', 'yeu', 'chuc', 'mung', 'tan', 'gia', 'hon', 'dam', 'an', 'hoi']);
const toks = s => norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t.length > 1 && !STOP.has(t));
function nameScore(a, b) {
  const A = new Set(toks(a)), B = new Set(toks(b));
  if (!A.size || !B.size) return 0;
  let n = 0, long = 0; A.forEach(t => { if (B.has(t)) { n++; if (t.length > 2) long++; } });
  // Chỉ trùng chữ ngắn (vd "hà", "my") thì chưa đủ chắc: giảm một nửa
  return (long ? 1 : 0.5) * n / Math.min(A.size, B.size);
}
const shortMachine = n => { const s = norm(n); if (/hcm|ho chi minh|sai gon/.test(s)) return 'HCM'; const m = s.match(/(\d+)/); return m ? 'PTB ' + m[1] : (n || ''); };
function hqBoothCandidates(ev) {
  const d = vnDate(ev.start);
  const jobs = hqBaseJobs().filter(j => j.date === d || j.date === ymd(new Date(parseYmd(d).getTime() + 864e5)) || j.date === ymd(new Date(parseYmd(d).getTime() - 864e5)));
  return jobs.map(j => ({ j, s: nameScore(ev.name, j.customer) + (j.date === d ? 0.15 : 0) })).sort((a, b) => b.s - a.s);
}
function hqApplyBooth(key, ev) {
  let r = hqRec(key);
  const job = hqBaseJobs().find(j => j.key === key);
  if (!r) { r = { id: uid(), key, date: job?.date || vnDate(ev.start), customer: job?.customer || ev.name, staffNames: job?.staffNames || [] }; hqRecs().push(r); }
  Object.assign(r, { boothId: String(ev.id), boothName: ev.name, prints: ev.prints, photos: ev.photos, machine: shortMachine(ev.devices?.[0]?.name), updatedAt: Date.now() });
  // Gắn luôn link gallery cho quản lý (bộ sưu tập booth)
  if (typeof setBooth === 'function' && !boothOf(key)) setBooth(key, String(ev.id));
}
function hqBoothAutoMatch() {
  const evs = hqBooth.data?.events || []; let n = 0;
  const used = new Set(hqRecs().map(r => String(r.boothId || '')).filter(Boolean));
  evs.forEach(ev => {
    const id = String(ev.id);
    const linked = hqRecs().find(r => String(r.boothId) === id);
    if (linked) {
      // BoothCMS xoá ảnh cũ sau một thời gian: giữ số ảnh và máy đã ghi, chỉ cập nhật khi có số mới
      const ph = Math.max(num(linked.photos), num(ev.photos)), mc = shortMachine(ev.devices?.[0]?.name) || linked.machine || '';
      if (num(linked.prints) !== ev.prints || num(linked.photos) !== ph || (linked.machine || '') !== mc) { Object.assign(linked, { prints: ev.prints, photos: ph, machine: mc }); n++; }
      return;
    }
    if (used.has(id) || /^test$/i.test(String(ev.name).trim())) return;
    const C = hqBoothCandidates(ev).filter(c => !(hqRec(c.j.key)?.boothReject || []).includes(id));
    const best = C[0], second = C[1];
    if (!best || best.s < 0.65 || (second && best.s - second.s < 0.3) || hqRec(best.j.key)?.boothId) return;
    // Job đó cũng phải "chọn" sự kiện này: không có sự kiện khác cùng đợt khớp ngang ngửa
    const rival = evs.some(o => String(o.id) !== id && !used.has(String(o.id)) && !hqRecs().some(r => String(r.boothId) === String(o.id))
      && hqBoothCandidates(o).some(c => c.j.key === best.j.key && c.s > best.s - 0.3));
    if (rival) return;
    hqApplyBooth(best.j.key, ev); used.add(id); n++;
  });
  if (n) save();
  return n;
}
function hqBoothView() {
  const d = hqBooth.data; const evs = (d?.events || []).slice().sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const head = `<div class="card"><div class="row between"><div><h3>📸 BoothCMS – photoeventvn.com</h3>
      <div class="small muted">${hqBooth.loading ? '⏳ Đang lấy dữ liệu…' : hqBooth.error ? `<span style="color:var(--bad)">⚠️ ${esc(hqBooth.error)}</span>` : d ? `Cập nhật ${new Date(d.savedAt).toLocaleString('vi-VN')} · ${evs.length} sự kiện` : 'Chưa đồng bộ'}</div></div>
      <button class="btn sm" data-act="hqBoothSync">↻ Đồng bộ</button></div>
    <div class="tiny muted mt">App tự ghép sự kiện vào job theo ngày + tên khách. Sự kiện chưa ghép được → chọn job ở ô bên dưới.</div></div>`;
  if (!evs.length) return head;
  const rows = evs.filter(ev => { const dd = vnDate(ev.start); return inRange(dd, ui.hqFrom, ui.hqTo); });
  return hqRange() + head + rows.map(ev => {
    const linked = hqRecs().find(r => String(r.boothId) === String(ev.id));
    const C = hqBoothCandidates(ev).slice(0, 8);
    return `<div class="card">
      <div class="row between"><b>${esc(ev.name)}</b>${linked ? '<span class="chip ok">Đã ghép</span>' : '<span class="chip warn">Chưa ghép</span>'}</div>
      <div class="small">🗓 ${fmtDate(vnDate(ev.start))} · 🖨 <b>${ev.prints}</b>${ev.maxPrints ? '/' + ev.maxPrints : ''} lượt in · 🖼 ${ev.photos} ảnh · ${esc((ev.devices || []).map(x => `${shortMachine(x.name)} (${x.photos})`).join(', ') || 'chưa rõ máy')}</div>
      ${linked ? `<div class="small">➡ Job: <a class="link" href="javascript:void 0" data-act="hqRec" data-k="${esc(linked.key)}">${esc(linked.customer || '')}</a> · <a class="link" href="javascript:void 0" data-act="hqUnlinkBooth" data-id="${ev.id}">bỏ ghép</a></div>`
        : `<div class="row gap mt"><select class="booth-pick" data-id="${ev.id}"><option value="">— Chọn job để ghép —</option>${C.map(c => `<option value="${esc(c.j.key)}">${fmtDM(c.j.date)} · ${esc(c.j.customer)}${c.s >= 0.5 ? ' ⭐' : ''}</option>`).join('')}</select>
           <button class="btn sm" data-act="hqLinkBooth" data-id="${ev.id}">Ghép</button></div>`}
    </div>`;
  }).join('');
}

/* ---- 🤖 Trợ lý AI ---- */
let hqChat = [];
try { hqChat = JSON.parse(localStorage.getItem(HQ_CHAT_KEY) || '[]'); } catch { hqChat = []; }
let hqAiBusy = false;
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4} (.+)$/gm, '<b>$1</b>').replace(/^[-*] (.+)$/gm, '• $1').replace(/\n/g, '<br>');
function hqAiView() {
  const sugg = ['Tóm tắt tình hình kinh doanh tháng này', 'Job nào chưa thanh toán? Tổng nợ bao nhiêu?', 'Job nào lãi thấp nhất và vì sao?', 'Chi phí giấy in mỗi job trung bình bao nhiêu?', 'Nhân viên nào chạy nhiều job nhất tháng này?', 'Dự báo doanh thu tháng sau theo lịch đã có'];
  return `<div class="card"><h3>🤖 Trợ lý kế toán AI</h3><div class="small muted">Đọc toàn bộ dữ liệu LamusePTB (lịch, chấm công, lương, doanh thu, chi phí, BoothCMS) để trả lời. Dùng Claude của Anthropic.</div>
    ${!hqScript() ? '<div class="small mt" style="color:var(--bad)">⚠️ Chưa gắn máy chủ tổng bộ – vào ⚙︎ để gắn.</div>' : ''}</div>
    <div id="chatBox" class="chat">${hqChat.length ? hqChat.map(m => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.content) : md(m.content)}</div>`).join('') : `<div class="chips">${sugg.map(s => `<button class="chip-btn" data-act="hqAsk" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>`}
      ${hqAiBusy ? '<div class="msg assistant muted">⏳ Đang suy nghĩ…</div>' : ''}</div>
    <form id="chatForm" class="chat-form"><textarea name="q" rows="2" placeholder="Hỏi bất cứ điều gì về doanh thu, chi phí, nhân viên…" ${hqAiBusy ? 'disabled' : ''}></textarea><button class="btn" ${hqAiBusy ? 'disabled' : ''}>Gửi</button></form>
    ${hqChat.length ? '<div class="btns mt"><button class="btn sm ghost" data-act="hqChatClear">🗑 Xoá cuộc trò chuyện</button></div>' : ''}`;
}
function hqAiMount() {
  const f = $('#chatForm'); if (!f) return;
  const box = $('#chatBox'); box.scrollTop = box.scrollHeight;
  f.onsubmit = e => { e.preventDefault(); const q = f.q.value.trim(); if (q) hqAsk(q); };
  f.q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } };
}
// Dữ liệu gửi cho AI: gọn, đủ để trả lời (12 tháng gần nhất + lịch 60 ngày tới)
function hqAiContext() {
  const from = ymd(new Date(Date.now() - 365 * 864e5)), to = ymd(new Date(Date.now() + 60 * 864e5));
  const C = hqBaseJobs().filter(j => inRange(j.date, from, to)).map(hqCalc);
  const now = new Date(); const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const S = hqSummary(ymd(d), ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)));
    months.push({ thang: ymd(d).slice(0, 7), job: S.jobs, doanh_thu: S.revenue, da_thu: S.collected, cong_no: S.due, luong_nv: S.staff, vat_tu: S.mats, chi_phi_job: S.jobCosts, van_hanh: S.opex, loi_nhuan: S.profit, luot_in: S.prints });
  }
  const data = {
    hom_nay: today(), doanh_nghiep: db.settings.bizName,
    don_gia_luong: { di_chuyen_setup_moi_gio: db.settings.travelRate, chup_moi_gio: db.settings.workRate },
    gia_phat_sinh_moi_gio: hqCfg().otPerHour, nguoi_nhan_tien: hqCfg().receivers,
    bang_gia: db.packages.map(p => ({ dich_vu: p.service, goi: p.name, gio: p.hours, gia: moneyIn(p.price) })),
    vat_tu: hqItems().map(i => ({ ten: i.name, cach_tinh: HQ_RULES[i.rule], don_gia: Math.round(hqUnitCost(i)), don_vi: i.unit })),
    ton_kho: hqStock().map(s => ({ ten: s.item.name, con_lai: Math.round(s.left) })),
    nhan_vien: db.staff.map(s => ({ ten: s.name, dang_lam: s.active !== false })),
    tong_hop_theo_thang: months,
    jobs: C.map(c => ({
      ngay: c.job.date, khach: c.job.customer, sdt: c.r.phone || c.job.phone || '', dia_chi: c.r.address || c.job.location || '',
      nhan_vien: c.job.staffNames, goi: c.pkg?.name || '', phat_sinh_phut: Math.round(c.otH * 60), dich_vu_them: (c.r.addons || []).map(a => a.name),
      tong_tien: c.total, coc: c.deposit, nguoi_nhan_coc: c.r.depositTo || '', da_thu: c.collected, con_no: c.pass ? 0 : c.due, trang_thai: c.pass ? 'pass' : c.paid ? 'da_thu_du' : (c.job.date > today() ? 'sap_toi' : 'chua_thu_du'),
      may: c.r.machine || c.job.machines.join(','), luot_in: c.prints, luong_nv: c.staffCost, vat_tu: c.matCost, chi_phi_job: c.jobCosts, loi_nhuan: c.profit,
    })),
    chi_tieu: hqBuys().filter(b => b.date >= from).map(b => ({ ngay: b.date, hang_muc: hqItems().find(i => i.id === b.itemId)?.name || b.category, so_luong: b.qty, tien: moneyIn(b.amount), nguoi_chi: b.by || '', ghi_chu: b.note || '' })),
    cham_cong: db.timesheets.filter(t => t.date >= from).map(t => ({ ngay: t.date, nv: staffName(t.staffId), gio_di_chuyen_setup: round2(num(t.travelHours)), gio_lam: round2(num(t.workHours)), tien: Math.round(tsPay(t)), da_tra: !!t.paid })),
  };
  return `Bạn là giám đốc tài chính kiêm kế toán trưởng của ${db.settings.bizName} – doanh nghiệp cho thuê photobooth (chụp ảnh in lấy liền) tại tiệc cưới, sinh nhật, sự kiện ở Việt Nam. Người hỏi là chủ doanh nghiệp.
Trả lời bằng tiếng Việt, ngắn gọn, đi thẳng vào số liệu, dùng định dạng tiền Việt (VD 3.500.000đ). Khi tính toán hãy nêu cách tính ngắn. Nếu dữ liệu thiếu (job chưa nhập giá, chưa có lượt in, chưa chấm công) thì nói rõ và gợi ý cần nhập gì. Đưa ra nhận xét và đề xuất cụ thể khi hữu ích. Không bịa số liệu ngoài dữ liệu dưới đây.
Quy ước: doanh thu = giá gói + phát sinh + dịch vụ thêm + backdrop − giảm giá; lợi nhuận job = doanh thu − lương nhân viên (theo chấm công) − vật tư (ảnh in × đơn giá giấy/bọc + sổ) − chi phí riêng của job; lợi nhuận tháng còn trừ thêm chi phí vận hành chung. "pass" = job chuyển cho đối tác, không tính doanh thu.
DỮ LIỆU LAMUSEPTB (JSON):
${JSON.stringify(data)}`;
}
async function hqAsk(q) {
  if (hqAiBusy) return;
  if (!hqScript()) return toast('Chưa gắn máy chủ tổng bộ (⚙︎)');
  hqChat.push({ role: 'user', content: q }); hqAiBusy = true; rerender();
  try {
    const res = await fetch(hqScript().split('?')[0], {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: new URL(hqScript()).searchParams.get('key'), action: 'ai', system: hqAiContext(), messages: hqChat.slice(-20) }),
    });
    const d = await res.json();
    if (!d.ok) throw new Error(d.error === 'unauthorized' ? 'Sai mã bí mật máy chủ tổng bộ' : d.error);
    hqChat.push({ role: 'assistant', content: d.text + (d.truncated ? '\n\n(…câu trả lời bị cắt bớt)' : '') });
  } catch (e) {
    hqChat.push({ role: 'assistant', content: '⚠️ Không hỏi được trợ lý: ' + (e.message || e) });
  }
  hqAiBusy = false;
  localStorage.setItem(HQ_CHAT_KEY, JSON.stringify(hqChat.slice(-40)));
  if (location.hash.startsWith('#hq')) rerender();
}

/* ---- ⚙︎ Cài đặt tổng bộ ---- */
function hqCfgView() {
  const c = hqCfg();
  return `<form class="card form" id="hqCfgForm"><h3>⚙︎ Cài đặt tổng bộ</h3>
    <label>Link máy chủ tổng bộ (Apps Script)</label><input name="scriptUrl" value="${esc(c.scriptUrl || '')}" placeholder="https://script.google.com/macros/s/…/exec?key=…">
    <div class="hint">Dùng để lấy dữ liệu BoothCMS và hỏi Trợ lý AI. Chỉ tổng bộ đọc được link này.</div>
    <label>Người nhận tiền (cách nhau dấu phẩy)</label><input name="receivers" value="${esc((c.receivers || []).join(', '))}">
    <label>Giá phát sinh mỗi giờ</label><input name="otPerHour" inputmode="numeric" value="${moneyFmt(c.otPerHour)}">
    <div class="hint">Dùng để tự tính tiền phát sinh từ số phút nhân viên chấm công (sửa được ở từng job).</div>
    <label>Theo dõi công nợ từ ngày</label><input type="date" name="trackFrom" value="${esc(c.trackFrom || '')}">
    <div class="hint">Job trước ngày này coi như đã xử lý ngoài app – không báo "chưa thanh toán".</div>
    <div class="form-actions"><button type="button" class="btn light" data-act="hqTest">🔌 Kiểm tra kết nối</button><button class="btn">Lưu</button></div></form>
    <div class="card small"><h3>🔔 Thông báo công nợ</h3>Mỗi lần mở app, nếu có job đã chạy từ hôm qua trở về trước mà chưa thanh toán, app sẽ báo ngay.
      <div class="btns mt"><button class="btn sm light" data-act="hqNotifyOn">Bật thông báo trên điện thoại</button></div></div>`;
}
document.addEventListener('submit', e => {
  if (e.target.id !== 'hqCfgForm') return;
  e.preventDefault(); const o = formData(e.target); const c = hqCfg();
  Object.assign(c, { scriptUrl: o.scriptUrl.trim(), receivers: o.receivers.split(',').map(s => s.trim()).filter(Boolean), otPerHour: moneyIn(o.otPerHour), trackFrom: o.trackFrom });
  save(); toast('Đã lưu cài đặt tổng bộ'); rerender();
});

/* ============ Thông báo job chưa thanh toán ============ */
function hqNotify() {
  if (!isHQ()) return;
  const U = hqUnpaid();
  const tab = $('.tabbar a[data-tab=hq]');
  if (tab) tab.dataset.badge = U.length ? String(U.length) : '';
  if (!U.length) return;
  const keyDay = 'lamuseptb.hq.notified';
  const sig = today() + '|' + U.length;
  toast(`🔔 ${U.length} job đã chạy chưa thanh toán – vào 🏢 Tổng bộ để thu tiền`);
  if (localStorage.getItem(keyDay) === sig) return;
  localStorage.setItem(keyDay, sig);
  if ('Notification' in window && Notification.permission === 'granted') {
    const body = U.slice(0, 5).map(c => `${fmtDM(c.job.date)} ${c.job.customer}${c.total ? ' – nợ ' + money(c.due) : ''}`).join('\n');
    navigator.serviceWorker?.ready.then(r => r.showNotification(`${U.length} job chưa thanh toán`, { body, icon: 'icon-192.png', tag: 'hq-unpaid' }))
      .catch(() => { try { new Notification(`${U.length} job chưa thanh toán`, { body }); } catch { } });
  }
}
{
  const start0 = window.LPTB.start, refresh0 = window.LPTB.refresh;
  window.LPTB.start = function () { start0.call(this); if (isHQ()) { setTimeout(hqNotify, 1500); if (hqBoothStale()) hqBoothSync(false); } };
  window.LPTB.refresh = function () { refresh0.call(this); if (isHQ()) setTimeout(() => { const t = $('.tabbar a[data-tab=hq]'); if (t) t.dataset.badge = hqUnpaid().length || ''; }, 300); };
}

/* ============ Hành động ============ */
Object.assign(ACTIONS, {
  hqTab: d => { ui.hqTab = d.v; location.hash = '#hq'; rerender(); },
  hqRange: d => { ui.hqFrom = d.f; ui.hqTo = d.t; rerender(); },
  hqFilter: d => { ui.hqFilter = d.v; rerender(); },
  hqRec: d => hqRecForm(d.k),
  hqItem: d => hqItemForm(d.id),
  hqDelItem: d => { if (!confirm('Xoá hạng mục này?')) return; db.hq_items = hqItems().filter(i => i.id !== d.id); save(); closeSheet(); rerender(); },
  hqBuy: d => hqBuyForm(d.id),
  hqDelBuy: d => { if (!confirm('Xoá khoản chi này?')) return; db.hq_buy = hqBuys().filter(b => b.id !== d.id); save(); closeSheet(); rerender(); },
  hqBoothSync: () => hqBoothSync(true),
  hqLinkBooth: (d, el) => {
    const sel = el.closest('.card').querySelector('.booth-pick'); if (!sel.value) return toast('Chọn job trước');
    const ev = hqBooth.data.events.find(x => String(x.id) === String(d.id));
    hqRecs().forEach(r => { if (r.key === sel.value && r.boothId && String(r.boothId) !== String(ev.id)) { r.boothId = ''; } });
    hqApplyBooth(sel.value, ev); save(); rerender(); toast('Đã ghép – lượt in & máy đã ghi vào job');
  },
  hqUnlinkBooth: d => {
    const id = String(d.id); const r = hqRecs().find(x => String(x.boothId) === id); if (!r) return;
    // Nhớ cặp đã bỏ ghép để lần đồng bộ sau không tự ghép lại
    Object.assign(r, { boothId: '', boothName: '', prints: 0, photos: 0, machine: '', boothReject: [...new Set([...(r.boothReject || []), id])] });
    if (typeof setBooth === 'function' && String(boothOf(r.key) || '') === id) setBooth(r.key, '');
    save(); rerender();
  },
  hqAsk: d => hqAsk(d.q),
  hqChatClear: () => { if (!confirm('Xoá cuộc trò chuyện với trợ lý?')) return; hqChat = []; localStorage.removeItem(HQ_CHAT_KEY); rerender(); },
  hqDelProof: async (d, el) => { if (!confirm('Xoá ảnh này?')) return; await hqProofStore.del(d.id); el.closest('.ph').remove(); },
  hqZoom: (d, el) => { const z = document.createElement('div'); z.className = 'ph-zoom'; z.innerHTML = `<img src="${el.src}">`; z.onclick = () => z.remove(); document.body.appendChild(z); },
  hqShareBill: d => shareText(hqBillText(d.k), 'Thanh toán'),
  hqTest: async () => {
    const u = String($('#hqCfgForm')?.scriptUrl.value || hqScript()).trim(); if (!u) return toast('Dán link máy chủ trước');
    try { const d = await (await fetch(u + (u.includes('?') ? '&' : '?') + 't=' + Date.now())).json();
      alert(d.ok ? `✅ Kết nối được máy chủ tổng bộ.\nBoothCMS: ${d.booth ? 'đã nhập tài khoản' : '❌ chưa nhập BOOTH_USER/BOOTH_PASS'}\nTrợ lý AI: ${d.ai ? 'đã có khoá' : '❌ chưa nhập ANTHROPIC_API_KEY'}` : '❌ ' + (d.error === 'unauthorized' ? 'Sai mã bí mật (key)' : d.error));
    } catch (e) { alert('❌ Không kết nối được: ' + (e.message || e)); }
  },
  hqNotifyOn: async () => {
    if (!('Notification' in window)) return toast('Máy này không hỗ trợ thông báo (iPhone: cần cài app ra màn hình chính)');
    const p = await Notification.requestPermission(); toast(p === 'granted' ? 'Đã bật thông báo' : 'Chưa được cấp quyền thông báo');
    if (p === 'granted') { localStorage.removeItem('lamuseptb.hq.notified'); hqNotify(); }
  },
  hqExport: () => {
    const S = hqSummary(ui.hqFrom, ui.hqTo);
    const rows = [['Ngày', 'Khách', 'SĐT', 'Địa chỉ', 'Nhân viên', 'Gói', 'Phát sinh (phút)', 'Dịch vụ thêm', 'Máy', 'Lượt in', 'Tổng tiền', 'Cọc', 'Người nhận cọc', 'Đã thu', 'Còn nợ', 'Lương NV', 'Vật tư', 'Chi phí job', 'Lợi nhuận', 'Trạng thái']];
    S.C.forEach(c => rows.push([c.job.date, c.job.customer, c.r.phone || c.job.phone, c.r.address || c.job.location, (c.job.staffNames || []).join(' - '), c.pkg?.name || '', Math.round(c.otH * 60),
      (c.r.addons || []).map(a => a.name).join(' + '), c.r.machine || '', c.prints, c.total, c.deposit, c.r.depositTo || '', c.collected, c.pass ? 0 : c.due, Math.round(c.staffCost), c.matCost, c.jobCosts, Math.round(c.profit),
      c.pass ? 'Pass' : c.paid ? 'Đã thu đủ' : 'Chưa thu đủ']));
    rows.push([]); rows.push(['TỔNG', '', '', '', '', '', '', '', '', S.prints, S.revenue, '', '', S.collected, S.due, Math.round(S.staff), S.mats, S.jobCosts, '', '']);
    rows.push(['Chi phí vận hành chung', S.opex]); rows.push(['LỢI NHUẬN THỰC', Math.round(S.profit)]);
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    download(`LamusePTB_TongBo_${ui.hqFrom}_${ui.hqTo}.csv`, csv, 'text/csv');
  },
});
