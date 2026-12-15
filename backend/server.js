const express = require('express'), fs = require('fs');
const app = express(); app.use(express.json());
const DB = process.env.DB_FILE || 'db.json';
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : { users: [], meetings: [], requests: [] };
const save = () => fs.writeFileSync(DB, JSON.stringify(db, null, 2));
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin123';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const admin = (q, s, n) => q.headers['x-admin'] === ADMIN_PASS ? n() : s.status(401).json({ error: 'غير مصرح' });
const now = () => new Date().toISOString();

app.get('/', (q, s) => s.send('Council API OK'));
app.post('/admin/login', (q, s) => q.body.password === ADMIN_PASS ? s.json({ ok: true }) : s.status(401).json({ error: 'كلمة المرور خاطئة' }));

// ---------- الأعضاء ----------
app.post('/register', (q, s) => {
  const { name, phone, nationalId, position, unit, deviceId } = q.body;
  if (![name, phone, nationalId, position, unit, deviceId].every(Boolean)) return s.status(400).json({ error: 'أكمل جميع الحقول' });
  if (db.users.find(x => x.nationalId === nationalId)) return s.status(409).json({ error: 'الهوية مسجلة مسبقًا' });
  const u = { id: uid(), name, phone, nationalId, position, unit, deviceId, council: 'مجلس المستقبل الجنوبي', createdAt: now() };
  db.users.push(u); save(); s.json(u);
});
app.get('/me/:id', (q, s) => { const u = db.users.find(x => x.id === q.params.id); u ? s.json(u) : s.status(404).json({ error: 'غير موجود' }); });
app.get('/members', admin, (q, s) => s.json(db.users));

// ---------- الاجتماعات ----------
app.get('/meetings', (q, s) => s.json(db.meetings));
app.post('/meetings', admin, (q, s) => {
  if (!q.body.title) return s.status(400).json({ error: 'العنوان مطلوب' });
  const m = { id: uid(), title: q.body.title, date: q.body.date || '', location: q.body.location || '' };
  db.meetings.push(m); save(); s.json(m);
});

// ---------- طلب الانضمام ----------
app.post('/join', (q, s) => {
  const { userId, meetingId, biometricVerified, deviceId } = q.body;
  const u = db.users.find(x => x.id === userId);
  if (!u || !db.meetings.find(m => m.id === meetingId)) return s.status(404).json({ error: 'غير موجود' });
  if (!biometricVerified) return s.status(400).json({ error: 'لم يتم التحقق بالبصمة' });
  if (db.requests.find(x => x.userId === userId && x.meetingId === meetingId)) return s.status(409).json({ error: 'الطلب موجود مسبقًا' });
  const r = { id: uid(), userId, meetingId, status: 'pending', biometricVerified: true, deviceMatch: u.deviceId === deviceId, attendance: null, attendMethod: null, createdAt: now() };
  db.requests.push(r); save(); s.json(r);
});
app.get('/my/:userId', (q, s) => s.json(db.requests.filter(r => r.userId === q.params.userId)));

app.get('/requests', admin, (q, s) => s.json(db.requests
  .filter(r => !q.query.meetingId || r.meetingId === q.query.meetingId)
  .map(r => ({ ...r, user: db.users.find(u => u.id === r.userId), meeting: db.meetings.find(m => m.id === r.meetingId) }))));

app.post('/requests/:id/decision', admin, (q, s) => {
  const r = db.requests.find(x => x.id === q.params.id);
  if (!r) return s.status(404).json({ error: 'غير موجود' });
  if (!['approved', 'rejected'].includes(q.body.status)) return s.status(400).json({ error: 'قرار غير صالح' });
  r.status = q.body.status; save(); s.json(r);
});

// ---------- الحضور ----------
// العضو يسجل حضوره بالبصمة (يحتاج تأكيد المدير)
app.post('/checkin', (q, s) => {
  const { userId, meetingId, biometricVerified, deviceId } = q.body;
  const r = db.requests.find(x => x.userId === userId && x.meetingId === meetingId);
  const u = db.users.find(x => x.id === userId);
  if (!r || r.status !== 'approved') return s.status(400).json({ error: 'طلبك غير مقبول بعد' });
  if (!biometricVerified) return s.status(400).json({ error: 'لم يتم التحقق بالبصمة' });
  if (r.attendance === 'confirmed') return s.json(r);
  r.attendance = 'checked'; r.attendMethod = 'fingerprint'; r.deviceMatch = u.deviceId === deviceId; r.attendAt = now();
  save(); s.json(r);
});
// المدير يمسح QR العضو فيتأكد الحضور مباشرة
app.post('/attendance/qr', admin, (q, s) => {
  const memberId = String(q.body.code || '').replace('member:', '');
  const u = db.users.find(x => x.id === memberId);
  if (!u) return s.status(404).json({ error: 'رمز غير معروف' });
  const r = db.requests.find(x => x.userId === memberId && x.meetingId === q.body.meetingId);
  if (!r || r.status !== 'approved') return s.status(400).json({ error: `${u.name} غير مقبول في هذا الاجتماع` });
  r.attendance = 'confirmed'; r.attendMethod = 'qr'; r.attendAt = now(); save();
  s.json({ ok: true, name: u.name });
});
// المدير يؤكد/يلغي الحضور يدويًا
app.post('/requests/:id/attendance', admin, (q, s) => {
  const r = db.requests.find(x => x.id === q.params.id);
  if (!r) return s.status(404).json({ error: 'غير موجود' });
  if (q.body.confirmed) { r.attendance = 'confirmed'; r.attendMethod = r.attendMethod || 'manual'; r.attendAt = now(); }
  else { r.attendance = null; r.attendMethod = null; }
  save(); s.json(r);
});

app.listen(process.env.PORT || 3000, () => console.log('API running'));
