const express = require('express'), path = require('path'), crypto = require('crypto');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL غير مضبوط: أضفه في Environment'); process.exit(1); }
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin123';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false }, max: 5 });
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
app.use((q, s, n) => { s.set('X-Content-Type-Options', 'nosniff'); n(); });

// ---------- أدوات ----------
const rows = async (t, p) => (await pool.query(t, p)).rows;
const one = async (t, p) => (await rows(t, p))[0];
const uid = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const note = m => pool.query('insert into activity(message) values($1)', [m]).catch(() => {});
const h = fn => (q, s) => fn(q, s).catch(e => { console.error(e); s.status(500).json({ error: 'خطأ في الخادم' }); });
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const admin = (q, s, n) => safeEq(q.headers['x-admin'] || '', ADMIN_PASS) ? n() : s.status(401).json({ error: 'غير مصرح' });

const UCOLS = `id, name, phone, national_id as "nationalId", "position", unit, device_id as "deviceId", council, created_at as "createdAt"`;
const MCOLS = `id, title, "date", location, created_at as "createdAt"`;
const RCOLS = `r.id, r.user_id as "userId", r.meeting_id as "meetingId", r.status, r.biometric_verified as "biometricVerified", r.device_match as "deviceMatch", r.attendance, r.attend_method as "attendMethod", r.attend_at as "attendAt", r.created_at as "createdAt"`;
const reqFull = (id) => one(`select ${RCOLS} from requests r where r.id=$1`, [id]);

async function init() {
  await pool.query(`
    create table if not exists users(
      id text primary key, name text not null, phone text not null, national_id text not null unique,
      "position" text not null, unit text not null, device_id text not null,
      council text default 'مجلس المستقبل الجنوبي', created_at timestamptz default now());
    create table if not exists meetings(
      id text primary key, title text not null, "date" text default '', location text default '', created_at timestamptz default now());
    create table if not exists requests(
      id text primary key,
      user_id text not null references users(id) on delete cascade,
      meeting_id text not null references meetings(id) on delete cascade,
      status text not null default 'pending',
      biometric_verified boolean default true, device_match boolean default true,
      attendance text, attend_method text, attend_at timestamptz,
      created_at timestamptz default now(), unique(user_id, meeting_id));
    create table if not exists activity(id serial primary key, message text not null, created_at timestamptz default now());
    create index if not exists idx_req_meeting on requests(meeting_id);
    create index if not exists idx_req_user on requests(user_id);
    alter table users add column if not exists pending_device_id text;
    alter table requests add column if not exists pass_code text;
    update requests set pass_code = substr(md5(random()::text || id), 1, 12) where pass_code is null;`);
}

// ---------- الصفحة والدخول ----------
app.use('/panel', express.static(path.join(__dirname, 'public')));
app.get('/', (q, s) => s.send('Council API OK'));

const limiter = (max, ms) => { const m = new Map(); return (q, s, n) => { const k = q.ip, t = m.get(k) || { n: 0, at: Date.now() }; if (Date.now() - t.at > ms) { t.n = 0; t.at = Date.now(); } t.n++; m.set(k, t); if (t.n > max) return s.status(429).json({ error: 'محاولات كثيرة، حاول بعد قليل' }); n(); }; };
const tries = new Map();
app.post('/admin/login', (q, s) => {
  const k = q.ip, t = tries.get(k) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 600000) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 10) return s.status(429).json({ error: 'محاولات كثيرة، حاول بعد دقائق' });
  if (safeEq((q.body || {}).password || '', ADMIN_PASS)) { tries.delete(k); return s.json({ ok: true }); }
  t.n++; tries.set(k, t); s.status(401).json({ error: 'كلمة المرور خاطئة' });
});

// ---------- الأعضاء ----------
app.post('/register', limiter(60, 600000), h(async (q, s) => {
  const { name, phone, nationalId, position, unit, deviceId } = q.body || {};
  if (![name, phone, nationalId, position, unit, deviceId].every(Boolean)) return s.status(400).json({ error: 'أكمل جميع الحقول' });
  try {
    const u = await one(`insert into users(id,name,phone,national_id,"position",unit,device_id) values($1,$2,$3,$4,$5,$6,$7) returning ${UCOLS}`,
      [uid(), name, phone, nationalId, position, unit, deviceId]);
    note(`تسجيل عضو جديد: ${name} — ${unit}`);
    s.json(u);
  } catch (e) { if (e.code === '23505') return s.status(409).json({ error: 'الهوية مسجلة مسبقًا، اختر (لدي حساب بالفعل) للدخول' }); throw e; }
}));
app.get('/me/:id', h(async (q, s) => {
  const u = await one(`select ${UCOLS} from users where id=$1`, [q.params.id]);
  u ? s.json(u) : s.status(404).json({ error: 'غير موجود' });
}));
app.get('/members', admin, h(async (q, s) => s.json(await rows(`
  select u.id, u.name, u.phone, u.national_id as "nationalId", u."position", u.unit, u.created_at as "createdAt",
    (select count(*) from requests r where r.user_id=u.id)::int as meetings,
    (select count(*) from requests r where r.user_id=u.id and r.attendance='confirmed')::int as attended,
    (u.pending_device_id is not null) as "pendingDevice"
  from users u order by u.created_at desc`))));
app.patch('/members/:id', admin, h(async (q, s) => {
  const { name, phone, position, unit } = q.body || {};
  if (![name, phone, position, unit].every(Boolean)) return s.status(400).json({ error: 'أكمل جميع الحقول' });
  const u = await one(`update users set name=$2, phone=$3, "position"=$4, unit=$5 where id=$1 returning ${UCOLS}`, [q.params.id, name, phone, position, unit]);
  if (!u) return s.status(404).json({ error: 'غير موجود' });
  note(`تعديل بيانات العضو: ${name}`); s.json(u);
}));
app.delete('/members/:id', admin, h(async (q, s) => {
  const u = await one('delete from users where id=$1 returning name', [q.params.id]);
  if (!u) return s.status(404).json({ error: 'غير موجود' });
  note(`حذف العضو: ${u.name}`); s.json({ ok: true });
}));

// ---------- الاجتماعات ----------
app.get('/meetings', h(async (q, s) => s.json(await rows(`select ${MCOLS} from meetings order by created_at desc`))));
app.get('/admin/meetings', admin, h(async (q, s) => s.json(await rows(`
  select m.id, m.title, m."date", m.location, m.created_at as "createdAt",
    count(r.id)::int as requests,
    count(*) filter (where r.status='approved')::int as approved,
    count(*) filter (where r.attendance='confirmed')::int as attended
  from meetings m left join requests r on r.meeting_id=m.id group by m.id order by m.created_at desc`))));
app.post('/meetings', admin, h(async (q, s) => {
  const { title, date, location } = q.body || {};
  if (!title) return s.status(400).json({ error: 'العنوان مطلوب' });
  const m = await one(`insert into meetings(id,title,"date",location) values($1,$2,$3,$4) returning ${MCOLS}`, [uid(), title, date || '', location || '']);
  note(`إنشاء اجتماع: ${title}`); s.json(m);
}));
app.put('/meetings/:id', admin, h(async (q, s) => {
  const { title, date, location } = q.body || {};
  if (!title) return s.status(400).json({ error: 'العنوان مطلوب' });
  const m = await one(`update meetings set title=$2, "date"=$3, location=$4 where id=$1 returning ${MCOLS}`, [q.params.id, title, date || '', location || '']);
  if (!m) return s.status(404).json({ error: 'غير موجود' });
  note(`تعديل اجتماع: ${title}`); s.json(m);
}));
app.delete('/meetings/:id', admin, h(async (q, s) => {
  const m = await one('delete from meetings where id=$1 returning title', [q.params.id]);
  if (!m) return s.status(404).json({ error: 'غير موجود' });
  note(`حذف اجتماع: ${m.title}`); s.json({ ok: true });
}));

// ---------- الانضمام ----------
app.post('/join', h(async (q, s) => {
  const { userId, meetingId, biometricVerified, deviceId } = q.body || {};
  const u = await one('select * from users where id=$1', [userId]);
  const m = await one('select * from meetings where id=$1', [meetingId]);
  if (!u || !m) return s.status(404).json({ error: 'غير موجود' });
  if (!biometricVerified) return s.status(400).json({ error: 'لم يتم التحقق بالبصمة' });
  try {
    const r = await one('insert into requests(id,user_id,meeting_id,device_match,pass_code) values($1,$2,$3,$4,$5) returning id', [uid(), userId, meetingId, u.device_id === deviceId, crypto.randomBytes(6).toString('hex')]);
    note(`طلب انضمام: ${u.name} — ${m.title}`);
    s.json(await reqFull(r.id));
  } catch (e) { if (e.code === '23505') return s.status(409).json({ error: 'الطلب موجود مسبقًا' }); throw e; }
}));
app.get('/my/:userId', h(async (q, s) => s.json(await rows(`select ${RCOLS}, case when r.status='approved' then r.pass_code end as "passCode" from requests r where r.user_id=$1 order by r.created_at desc`, [q.params.userId]))));

app.get('/requests', admin, h(async (q, s) => s.json(await rows(`
  select ${RCOLS},
    json_build_object('id',u.id,'name',u.name,'phone',u.phone,'nationalId',u.national_id,'position',u."position",'unit',u.unit) as "user",
    json_build_object('id',m.id,'title',m.title,'date',m."date",'location',m.location) as meeting
  from requests r join users u on u.id=r.user_id join meetings m on m.id=r.meeting_id
  where ($1::text is null or r.meeting_id=$1) order by r.created_at desc`, [q.query.meetingId || null]))));

const info = id => one(`select u.name, m.title from requests r join users u on u.id=r.user_id join meetings m on m.id=r.meeting_id where r.id=$1`, [id]);

app.post('/requests/:id/decision', admin, h(async (q, s) => {
  const st = (q.body || {}).status;
  if (!['approved', 'rejected'].includes(st)) return s.status(400).json({ error: 'قرار غير صالح' });
  const r = await one('update requests set status=$2 where id=$1 returning id', [q.params.id, st]);
  if (!r) return s.status(404).json({ error: 'غير موجود' });
  const i = await info(r.id); note(`${st === 'approved' ? 'قبول' : 'رفض'} طلب ${i.name} — ${i.title}`);
  s.json(await reqFull(r.id));
}));

// ---------- الحضور ----------
app.post('/checkin', h(async (q, s) => {
  const { userId, meetingId, biometricVerified, deviceId } = q.body || {};
  const r = await one(`select r.id, r.status, r.attendance, u.device_id, u.name, m.title from requests r join users u on u.id=r.user_id join meetings m on m.id=r.meeting_id where r.user_id=$1 and r.meeting_id=$2`, [userId, meetingId]);
  if (!r || r.status !== 'approved') return s.status(400).json({ error: 'طلبك غير مقبول بعد' });
  if (!biometricVerified) return s.status(400).json({ error: 'لم يتم التحقق بالبصمة' });
  if (r.attendance !== 'confirmed') {
    await pool.query(`update requests set attendance='checked', attend_method='fingerprint', device_match=$2, attend_at=now() where id=$1`, [r.id, r.device_id === deviceId]);
    note(`حضور بالبصمة (بانتظار التأكيد): ${r.name} — ${r.title}`);
  }
  s.json(await reqFull(r.id));
}));
app.post('/attendance/qr', admin, h(async (q, s) => {
  const memberId = String((q.body || {}).code || '').replace('member:', '');
  const u = await one('select id, name from users where id=$1', [memberId]);
  if (!u) return s.status(404).json({ error: 'رمز غير معروف' });
  const r = await one(`select r.id, r.status, m.title from requests r join meetings m on m.id=r.meeting_id where r.user_id=$1 and r.meeting_id=$2`, [memberId, (q.body || {}).meetingId]);
  if (!r || r.status !== 'approved') return s.status(400).json({ error: `${u.name} غير مقبول في هذا الاجتماع` });
  await pool.query(`update requests set attendance='confirmed', attend_method='qr', attend_at=now() where id=$1`, [r.id]);
  note(`تأكيد حضور بالـ QR: ${u.name} — ${r.title}`);
  s.json({ ok: true, name: u.name });
}));
app.post('/requests/:id/attendance', admin, h(async (q, s) => {
  const on = !!(q.body || {}).confirmed;
  const r = await one(on
    ? `update requests set attendance='confirmed', attend_method=coalesce(attend_method,'manual'), attend_at=now() where id=$1 returning id`
    : `update requests set attendance=null, attend_method=null, attend_at=null where id=$1 returning id`, [q.params.id]);
  if (!r) return s.status(404).json({ error: 'غير موجود' });
  const i = await info(r.id); note(`${on ? 'تأكيد حضور' : 'إلغاء حضور'}: ${i.name} — ${i.title}`);
  s.json(await reqFull(r.id));
}));

// ---------- لوحة التحكم: إحصاءات ونشاط ----------
app.get('/admin/stats', admin, h(async (q, s) => {
  const [totals, perMeeting, units, daily, activity] = await Promise.all([
    one(`select (select count(*) from users)::int as members, (select count(*) from meetings)::int as meetings,
      (select count(*) from requests where status='pending')::int as pending,
      (select count(*) from requests where status='approved')::int as approved,
      (select count(*) from requests where attendance='confirmed')::int as attended,
      (select count(*) from requests where attendance='checked')::int as awaiting,
      (select count(*) from requests where device_match=false)::int as mismatches,
      (select count(*) from users where pending_device_id is not null)::int as "devicePending"`),
    rows(`select * from (select m.id, m.title, count(r.id)::int as requests,
        count(*) filter (where r.status='approved')::int as approved,
        count(*) filter (where r.attendance='confirmed')::int as attended, m.created_at
      from meetings m left join requests r on r.meeting_id=m.id group by m.id order by m.created_at desc limit 8) x order by created_at`),
    rows(`select unit, count(*)::int as n from users group by unit order by n desc limit 8`),
    rows(`select to_char(d,'MM-DD') as day, coalesce(c.n,0)::int as n
      from generate_series(current_date-13, current_date, '1 day') d
      left join (select created_at::date as dd, count(*) as n from users group by 1) c on c.dd=d::date order by d`),
    rows(`select message, created_at as "at" from activity order by id desc limit 12`),
  ]);
  s.json({ totals, perMeeting, units, daily, activity });
}));
app.get('/admin/activity', admin, h(async (q, s) => s.json(await rows(`select message, created_at as "at" from activity order by id desc limit 150`))));

// ---------- استعادة الحساب / ربط جهاز جديد (بموافقة المدير) ----------
app.post('/recover', limiter(30, 600000), h(async (q, s) => {
  const { nationalId, phone, deviceId } = q.body || {};
  if (![nationalId, phone, deviceId].every(Boolean)) return s.status(400).json({ error: 'أدخل رقم الهوية والجوال' });
  const u = await one(`select ${UCOLS}, pending_device_id from users where national_id=$1 and phone=$2`, [String(nationalId).trim(), String(phone).trim()]);
  if (!u) return s.status(404).json({ error: 'البيانات غير مطابقة لأي حساب' });
  if (u.deviceId === deviceId) { delete u.pending_device_id; return s.json({ status: 'ok', user: u }); }
  if (u.pending_device_id !== deviceId) { await pool.query('update users set pending_device_id=$2 where id=$1', [u.id, deviceId]); note(`طلب ربط جهاز جديد: ${u.name}`); }
  s.json({ status: 'pending' });
}));
app.post('/members/:id/approve-device', admin, h(async (q, s) => {
  const u = await one('update users set device_id=pending_device_id, pending_device_id=null where id=$1 and pending_device_id is not null returning name', [q.params.id]);
  if (!u) return s.status(404).json({ error: 'لا يوجد طلب' });
  note(`اعتماد جهاز جديد للعضو: ${u.name}`); s.json({ ok: true });
}));
app.post('/members/:id/reject-device', admin, h(async (q, s) => {
  const u = await one('update users set pending_device_id=null where id=$1 and pending_device_id is not null returning name', [q.params.id]);
  if (!u) return s.status(404).json({ error: 'لا يوجد طلب' });
  note(`رفض ربط جهاز جديد للعضو: ${u.name}`); s.json({ ok: true });
}));

// ---------- الدعوة الفردية (QR): فحص عن بُعد من جوال المدير ----------
const passRow = code => one(`select r.id, r.status, r.attendance, r.attend_method as "attendMethod", r.device_match as "deviceMatch", r.meeting_id as "meetingId",
    json_build_object('id',u.id,'name',u.name,'phone',u.phone,'nationalId',u.national_id,'position',u."position",'unit',u.unit) as "user",
    json_build_object('id',m.id,'title',m.title,'date',m."date",'location',m.location) as meeting
  from requests r join users u on u.id=r.user_id join meetings m on m.id=r.meeting_id where r.pass_code=$1`,
  [String(code || '').replace(/^pass:/i, '').trim().toLowerCase()]);

app.post('/pass/verify', admin, h(async (q, s) => {
  const b = q.body || {};
  const r = await passRow(b.code);
  if (!r) return s.json({ valid: false, reason: 'دعوة غير معروفة أو غير صحيحة' });
  const base = { user: r.user, meeting: r.meeting, request: { id: r.id, status: r.status, attendance: r.attendance, attendMethod: r.attendMethod, deviceMatch: r.deviceMatch } };
  if (b.meetingId && b.meetingId !== r.meetingId) return s.json({ valid: false, reason: 'هذه الدعوة لاجتماع آخر', ...base });
  if (r.status !== 'approved') return s.json({ valid: false, reason: 'طلب هذا العضو غير مقبول', ...base });
  s.json({ valid: true, ...base });
}));
app.post('/pass/confirm', admin, h(async (q, s) => {
  const r = await passRow((q.body || {}).code);
  if (!r || r.status !== 'approved') return s.status(400).json({ error: 'دعوة غير صالحة' });
  await pool.query(`update requests set attendance='confirmed', attend_method='qr', attend_at=now() where id=$1`, [r.id]);
  note(`تأكيد حضور بالدعوة (QR): ${r.user.name} — ${r.meeting.title}`);
  s.json({ ok: true, name: r.user.name });
}));

// ---------- التصدير (CSV يفتح في Excel) ----------
const cell = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v) && !/^[+-]?\d[\d\s-]*$/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
const csv = (head, data) => '\uFEFF' + [head, ...data].map(r => r.map(cell).join(',')).join('\r\n');
const send = (s, name, body) => { s.set('Content-Type', 'text/csv; charset=utf-8'); s.set('Content-Disposition', `attachment; filename="${name}"`); s.send(body); };
const stAr = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' };
const atAr = { checked: 'بانتظار التأكيد', confirmed: 'حضر' };

app.get('/export/members.csv', admin, h(async (q, s) => {
  const d = await rows(`select name, phone, national_id, "position", unit, created_at from users order by created_at`);
  send(s, 'members.csv', csv(['الاسم', 'الجوال', 'الهوية', 'الصفة', 'الجهة', 'تاريخ التسجيل'], d.map(u => [u.name, u.phone, u.national_id, u.position, u.unit, new Date(u.created_at).toISOString().slice(0, 10)])));
}));
app.get('/export/meeting/:id.csv', admin, h(async (q, s) => {
  const d = await rows(`select u.name, u.phone, u.national_id, u."position", u.unit, r.status, r.attendance, r.attend_method, r.device_match
    from requests r join users u on u.id=r.user_id where r.meeting_id=$1 order by u.name`, [q.params.id]);
  send(s, 'attendance.csv', csv(['الاسم', 'الجوال', 'الهوية', 'الصفة', 'الجهة', 'الحالة', 'الحضور', 'طريقة التأكيد', 'الجهاز مطابق'],
    d.map(r => [r.name, r.phone, r.national_id, r.position, r.unit, stAr[r.status], atAr[r.attendance] || 'لم يحضر', r.attend_method || '', r.device_match ? 'نعم' : 'لا'])));
}));

init().then(() => app.listen(process.env.PORT || 3000, () => console.log('API running')))
  .catch(e => { console.error('فشل تجهيز قاعدة البيانات:', e.message); process.exit(1); });
