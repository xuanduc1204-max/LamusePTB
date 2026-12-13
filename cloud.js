/* LamusePTB – chế độ trực tuyến (Firebase)
 * - Đăng nhập bằng email/mật khẩu hoặc Google
 * - Tài khoản mới ở trạng thái "Chờ duyệt" cho tới khi chủ cửa hàng cấp phép
 * - Đồng bộ dữ liệu thời gian thực giữa các máy, vẫn dùng được khi tạm mất mạng
 * Quyền thật sự được kiểm soát trên máy chủ bằng firestore.rules.
 */
const L = window.LPTB;
const FB_VERSION = '10.12.2';
// schedule = lịch thuê rút gọn (không giá/cọc/SĐT) để nhân viên xem lịch sắp tới
// checks = checkin/checkout kiểm kê đồ (ảnh nằm riêng ở 'photos', chỉ tải khi mở)
const COLS = ['packages', 'staff', 'bookings', 'schedule', 'jobs', 'timesheets', 'adjustments', 'payments', 'checks', 'booth',
  'hq_cfg', 'hq_rev', 'hq_items', 'hq_buy'];
const ADMIN_COLS = ['bookings', 'booth']; // nhân viên không tải (luật Firestore cũng chặn)
const HQ_COLS = ['hq_cfg', 'hq_rev', 'hq_items', 'hq_buy']; // 🏢 tổng bộ: chỉ chủ + người được cấp quyền canHQ
const OWN_COLS = ['timesheets', 'adjustments', 'payments']; // nhân viên chỉ thấy phần của mình

const cloud = window.LPTB_cloud = { users: [], online: navigator.onLine, save() { }, setUser() { }, signOut() { } };
window.addEventListener('online', () => { cloud.online = true; L.refresh(); });
window.addEventListener('offline', () => { cloud.online = false; L.refresh(); });

const $view = () => document.getElementById('view');
const esc = s => L.esc(s);
const stable = v => JSON.stringify(v, (k, val) => (val && typeof val === 'object' && !Array.isArray(val))
  ? Object.keys(val).sort().reduce((o, kk) => (o[kk] = val[kk], o), {}) : val);
const clean = v => JSON.parse(JSON.stringify(v)); // bỏ undefined (Firestore không nhận)

const ERR = {
  'auth/invalid-credential': 'Sai email hoặc mật khẩu', 'auth/wrong-password': 'Sai email hoặc mật khẩu',
  'auth/user-not-found': 'Sai email hoặc mật khẩu', 'auth/invalid-login-credentials': 'Sai email hoặc mật khẩu',
  'auth/email-already-in-use': 'Email này đã có tài khoản – hãy chọn Đăng nhập',
  'auth/weak-password': 'Mật khẩu tối thiểu 6 ký tự', 'auth/invalid-email': 'Email không hợp lệ',
  'auth/network-request-failed': 'Không có kết nối mạng', 'auth/too-many-requests': 'Thử sai nhiều lần – đợi ít phút rồi thử lại',
  'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '',
  'auth/unauthorized-domain': 'Tên miền này chưa được cho phép trong Firebase (Authentication → Settings → Authorized domains)',
  'permission-denied': 'Không có quyền thực hiện thao tác này',
  'unavailable': 'Máy chủ tạm thời không truy cập được',
};
const errMsg = e => {
  if (!e) return 'Lỗi không xác định';
  if (String(e.code).startsWith('auth/api-key') || e.code === 'auth/invalid-api-key') return 'Cấu hình Firebase chưa đúng (kiểm tra apiKey trong firebase-config.js)';
  return ERR[e.code] ?? e.message ?? 'Lỗi không xác định';
};

function gate(html) {
  document.body.classList.add('gate');
  $view().innerHTML = html;
  document.getElementById('pageTitle').textContent = 'Đăng nhập';
}
function msgScreen(title, body, buttons = '') {
  gate(`<div class="auth card"><img class="logo-big" src="icon-512.png" alt="">
    <h2>${title}</h2><div class="sub">${body}</div>${buttons}
    <div class="mt" style="text-align:center"><a class="link small" href="javascript:void 0" data-help>📖 Hướng dẫn sử dụng</a></div></div>`);
}
// Mở hướng dẫn kể cả khi chưa đăng nhập
document.addEventListener('click', e => {
  if (!e.target.closest('[data-help]')) return;
  e.preventDefault();
  if (typeof window.openSheet === 'function' && typeof window.helpHtml === 'function') window.openSheet('📖 Hướng dẫn sử dụng', window.helpHtml());
});

if (L && L.CLOUD) main().catch(e => {
  console.error(e);
  msgScreen('Không kết nối được', `Cần có mạng để đăng nhập lần đầu.<br><span class="tiny">${esc(errMsg(e))}</span>`,
    '<button class="btn block" onclick="location.reload()">Thử lại</button>');
});

async function main() {
  const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${base}/firebase-app.js`), import(`${base}/firebase-auth.js`), import(`${base}/firebase-firestore.js`)]);

  const app = initializeApp(window.LAMUSE_FIREBASE);
  const auth = A.getAuth(app);
  auth.languageCode = 'vi';
  let fs;
  try { fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch { fs = F.getFirestore(app); }

  const owners = (window.LAMUSE_OWNER_EMAILS || []).map(e => String(e).toLowerCase().trim()).filter(Boolean);
  let unsubs = [];
  let pendingProfile = null; // tên/SĐT nhập lúc đăng ký
  const synced = {};
  let syncedSettings = null, subscribed = [], isAdminUser = false, writable = false;

  /* ---------- Ghi dữ liệu: so sánh với bản đã đồng bộ, chỉ gửi phần thay đổi ---------- */
  cloud.save = db => {
    if (!writable) return;
    const ops = [];
    for (const col of subscribed) {
      const seen = new Set(), map = synced[col] || (synced[col] = new Map());
      for (const it of db[col] || []) {
        if (!it || !it.id) continue;
        const data = clean(it), s = stable(data); seen.add(it.id);
        if (map.get(it.id) !== s) { ops.push(b => b.set(F.doc(fs, col, it.id), data)); map.set(it.id, s); }
      }
      for (const id of [...map.keys()]) if (!seen.has(id)) { ops.push(b => b.delete(F.doc(fs, col, id))); map.delete(id); }
    }
    if (isAdminUser) {
      const s = stable(clean(db.settings));
      if (s !== syncedSettings) { const data = clean(db.settings); ops.push(b => b.set(F.doc(fs, 'settings', 'main'), data)); syncedSettings = s; }
    }
    for (let i = 0; i < ops.length; i += 400) {
      const batch = F.writeBatch(fs);
      ops.slice(i, i + 400).forEach(fn => fn(batch));
      batch.commit().catch(e => { console.error(e); L.toast('Lỗi lưu lên máy chủ: ' + errMsg(e)); });
    }
  };
  // Ảnh checkin/checkout: mỗi ảnh 1 tài liệu (đã nén ~100–200KB), tải theo job khi cần
  cloud.photos = {
    list: async jobKey => {
      const s = await F.getDocs(F.query(F.collection(fs, 'photos'), F.where('jobKey', '==', jobKey)));
      return s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => (a.at || 0) - (b.at || 0));
    },
    add: p => F.setDoc(F.doc(fs, 'photos', p.id), p),
    del: id => F.deleteDoc(F.doc(fs, 'photos', id)),
  };
  // Ảnh xác nhận thanh toán (tổng bộ) – tải theo bản ghi khi mở
  cloud.hqProofs = {
    list: async recId => {
      const s = await F.getDocs(F.query(F.collection(fs, 'hq_proof'), F.where('recId', '==', recId)));
      return s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => (a.at || 0) - (b.at || 0));
    },
    add: p => F.setDoc(F.doc(fs, 'hq_proof', p.id), p),
    del: id => F.deleteDoc(F.doc(fs, 'hq_proof', id)),
  };
  cloud.setUser = (uid, patch) => F.updateDoc(F.doc(fs, 'users', uid), patch).catch(e => { L.toast(errMsg(e)); throw e; });
  cloud.signOut = async () => { unsubs.forEach(u => u()); unsubs = []; await A.signOut(auth); location.hash = ''; location.reload(); };

  A.getRedirectResult(auth).catch(e => { const m = errMsg(e); if (m) setTimeout(() => showErr(m), 300); });

  A.onAuthStateChanged(auth, async user => {
    unsubs.forEach(u => u()); unsubs = []; writable = false;
    if (!user) return loginScreen();
    const email = (user.email || '').toLowerCase();
    const ownerEmail = owners.includes(email);
    if (ownerEmail && !user.emailVerified) return verifyScreen(user);
    const isOwner = ownerEmail && user.emailVerified;
    const ref = F.doc(fs, 'users', user.uid);
    try {
      const snap = await F.getDoc(ref);
      if (!snap.exists()) {
        await F.setDoc(ref, {
          email, name: pendingProfile?.name || user.displayName || '', phone: pendingProfile?.phone || '',
          status: isOwner ? 'approved' : 'pending', role: isOwner ? 'admin' : 'staff', staffId: '', createdAt: Date.now(),
        });
      } else if (isOwner && (snap.data().status !== 'approved' || snap.data().role !== 'admin')) {
        await F.updateDoc(ref, { status: 'approved', role: 'admin' });
      }
    } catch (e) {
      console.error(e);
      return msgScreen('Máy chủ chưa sẵn sàng', `Không đọc được hồ sơ tài khoản: ${esc(errMsg(e))}.<br>Kiểm tra đã tạo Firestore và dán đúng <b>firestore.rules</b> chưa.`,
        '<button class="btn ghost block" id="outBtn">Đăng xuất</button>') || bindOut();
    }
    let firstKey = null;
    unsubs.push(F.onSnapshot(ref, s => {
      const u = s.data(); if (!u) return;
      const key = `${u.status}|${u.role}|${u.staffId || ''}|${!!u.canViewPay}|${!!u.canHQ}`;
      if (firstKey === null) { firstKey = key; enter(user, u, isOwner); }
      else if (key !== firstKey) location.reload();
    }, e => console.error(e)));
  });

  function bindOut() { const b = document.getElementById('outBtn'); if (b) b.onclick = () => cloud.signOut(); }

  function enter(user, u, isOwner) {
    if (u.status === 'blocked') {
      msgScreen('Tài khoản đã bị khoá', 'Bạn không còn quyền vào app. Liên hệ chủ cửa hàng nếu có nhầm lẫn.', '<button class="btn ghost block" id="outBtn">Đăng xuất</button>');
      return bindOut();
    }
    if (u.status !== 'approved') {
      msgScreen('Đang chờ duyệt', `Xin chào <b>${esc(u.name || user.email)}</b>.<br>Tài khoản <b>${esc(user.email)}</b> đã được tạo và đang chờ chủ cửa hàng cấp phép.<br><br>Hãy báo chủ cửa hàng duyệt cho bạn – app sẽ tự mở ngay khi được duyệt.`,
        '<button class="btn ghost block" id="outBtn">Đăng xuất</button>');
      return bindOut();
    }
    Object.assign(L.session, { uid: user.uid, email: user.email, name: u.name || user.displayName || '', role: u.role === 'admin' ? 'admin' : 'staff', staffId: u.staffId || '', owner: isOwner, canViewPay: !!u.canViewPay, canHQ: !!u.canHQ });
    isAdminUser = L.session.role === 'admin';
    subscribe(u);
  }

  function subscribe(u) {
    const admin = isAdminUser;
    const waiting = new Set();
    let started = false, settingsMissing = false;
    const ready = key => {
      waiting.delete(key);
      if (started) return L.refresh();
      if (waiting.size) return;
      started = true; writable = true;
      const db = L.db;
      if (admin && settingsMissing && !db.packages.length && !db.staff.length) {
        // Lần đầu dùng máy chủ: tạo sẵn bảng giá + danh sách nhân viên
        const d = L.defaults(); db.settings = d.settings; db.packages = d.packages; db.staff = d.staff;
        cloud.save(db); L.toast('Đã khởi tạo dữ liệu trên máy chủ');
      }
      L.start();
    };
    subscribed = [];
    for (const col of COLS) {
      if (!admin && ADMIN_COLS.includes(col)) { L.db[col] = []; continue; }
      if (HQ_COLS.includes(col) && !(L.session.owner || (admin && L.session.canHQ))) { L.db[col] = []; continue; }
      let q;
      if (!admin && OWN_COLS.includes(col)) {
        // Thưởng/tạm ứng/lịch sử trả lương chỉ tải khi được bật quyền "Xem lương"
        if (!u.staffId || (col !== 'timesheets' && !u.canViewPay)) { L.db[col] = []; continue; }
        q = F.query(F.collection(fs, col), F.where('staffId', '==', u.staffId));
      } else q = F.collection(fs, col);
      subscribed.push(col); waiting.add(col);
      unsubs.push(F.onSnapshot(q, snap => {
        const items = [], map = new Map();
        snap.forEach(d => { const it = { ...d.data(), id: d.id }; items.push(it); map.set(d.id, stable(clean(it))); });
        synced[col] = map; L.db[col] = items; ready(col);
      }, e => { console.error(col, e); L.toast(`Không tải được ${col}: ${errMsg(e)}`); ready(col); }));
    }
    waiting.add('settings');
    unsubs.push(F.onSnapshot(F.doc(fs, 'settings', 'main'), s => {
      if (s.exists()) { L.db.settings = { ...L.defaults().settings, ...s.data() }; syncedSettings = stable(clean(L.db.settings)); }
      else settingsMissing = true;
      ready('settings');
    }, e => { console.error(e); ready('settings'); }));
    if (admin) unsubs.push(F.onSnapshot(F.collection(fs, 'users'), snap => {
      cloud.users = snap.docs.map(d => ({ ...d.data(), id: d.id })); L.refresh();
    }, e => console.error(e)));
  }

  /* ---------- Màn hình đăng nhập / đăng ký ---------- */
  function showErr(m) { const el = document.getElementById('authErr'); if (el) el.textContent = m; else if (m) L.toast(m); }
  function loginScreen() {
    let mode = 'login';
    gate(`<div class="auth card">
      <img class="logo-big" src="icon-512.png" alt="">
      <h2>LamusePTB</h2>
      <div class="sub">Ứng dụng nội bộ Lamuse Photobooth.<br>Tài khoản mới cần được chủ cửa hàng duyệt.</div>
      <div class="seg mb" id="modeSeg"><button type="button" data-m="login" class="on">Đăng nhập</button><button type="button" data-m="register">Đăng ký</button></div>
      <form class="form" id="authForm" novalidate>
        <div id="regFields" style="display:none">
          <label>Họ tên *</label><input name="name" autocomplete="name">
          <label>Số điện thoại</label><input name="phone" type="tel" inputmode="tel" autocomplete="tel">
        </div>
        <label>Email *</label><input name="email" type="email" autocomplete="email" required>
        <label>Mật khẩu *</label><input name="password" type="password" minlength="6" autocomplete="current-password" required>
        <div class="err" id="authErr"></div>
        <button class="btn block mt" id="authBtn" type="submit">Đăng nhập</button>
      </form>
      <div class="mt"><a class="link small" href="javascript:void 0" id="forgot">Quên mật khẩu?</a></div>
      <div class="or">— hoặc —</div>
      <button class="btn google" id="gBtn" type="button"><b style="color:#4285f4">G</b>&nbsp; Tiếp tục với Google</button>
      <div class="mt" style="text-align:center"><a class="link small" href="javascript:void 0" data-help>📖 Hướng dẫn sử dụng cho nhân viên</a></div>
    </div>`);
    const f = document.getElementById('authForm');
    document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => {
      mode = b.dataset.m;
      document.querySelectorAll('#modeSeg button').forEach(x => x.classList.toggle('on', x === b));
      document.getElementById('regFields').style.display = mode === 'register' ? '' : 'none';
      document.getElementById('authBtn').textContent = mode === 'register' ? 'Tạo tài khoản' : 'Đăng nhập';
      f.password.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
      showErr('');
    });
    f.onsubmit = async e => {
      e.preventDefault(); showErr('');
      const email = f.email.value.trim(), pw = f.password.value;
      if (!email || !pw) return showErr('Nhập email và mật khẩu');
      const btn = document.getElementById('authBtn'); btn.disabled = true;
      try {
        if (mode === 'register') {
          const name = f.name.value.trim(); if (!name) { btn.disabled = false; return showErr('Nhập họ tên để chủ cửa hàng nhận ra bạn'); }
          pendingProfile = { name, phone: f.phone.value.trim() };
          const cred = await A.createUserWithEmailAndPassword(auth, email, pw);
          A.updateProfile(cred.user, { displayName: name }).catch(() => { });
          if (owners.includes(email.toLowerCase())) A.sendEmailVerification(cred.user).catch(() => { });
        } else await A.signInWithEmailAndPassword(auth, email, pw);
      } catch (err) { showErr(errMsg(err)); btn.disabled = false; }
    };
    document.getElementById('forgot').onclick = async () => {
      const email = f.email.value.trim(); if (!email) return showErr('Nhập email trước rồi bấm "Quên mật khẩu"');
      try { await A.sendPasswordResetEmail(auth, email); showErr(''); L.toast('Đã gửi email đặt lại mật khẩu'); } catch (err) { showErr(errMsg(err)); }
    };
    document.getElementById('gBtn').onclick = async () => {
      const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
      try { await A.signInWithPopup(auth, p); }
      catch (err) {
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(err.code)) return A.signInWithRedirect(auth, p);
        showErr(errMsg(err));
      }
    };
  }

  function verifyScreen(user) {
    msgScreen('Xác minh email chủ cửa hàng', `Email <b>${esc(user.email)}</b> là email chủ cửa hàng. Để bảo mật, hãy mở hộp thư và bấm link xác minh, rồi quay lại bấm nút bên dưới.<br><span class="tiny">(Hoặc đăng nhập bằng Google với email này – không cần xác minh.)</span>`,
      `<button class="btn block" id="vDone">Tôi đã xác minh</button>
       <button class="btn light block mt" id="vSend">Gửi lại email xác minh</button>
       <button class="btn ghost block mt" id="outBtn">Đăng xuất</button>`);
    bindOut();
    document.getElementById('vDone').onclick = async () => { await user.reload(); if (auth.currentUser.emailVerified) { await user.getIdToken(true); location.reload(); } else L.toast('Email chưa được xác minh'); };
    document.getElementById('vSend').onclick = () => A.sendEmailVerification(user).then(() => L.toast('Đã gửi lại email xác minh')).catch(e => L.toast(errMsg(e)));
  }
}
