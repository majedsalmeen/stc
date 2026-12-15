import 'dart:convert';
import 'dart:math';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:local_auth/local_auth.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:shared_preferences/shared_preferences.dart';

const navy = Color(0xFF0B1426), navy2 = Color(0xFF15233F), gold = Color(0xFFD4AF37);

ThemeData councilTheme() => ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: navy,
      colorScheme: const ColorScheme.dark(
        primary: gold,
        onPrimary: navy,
        secondary: Color(0xFF4A90D9),
        secondaryContainer: Color(0xFF4A3F1A),
        onSecondaryContainer: gold,
        surface: navy2,
        onSurface: Color(0xFFF5F1E6),
        error: Color(0xFFE05555),
        surfaceContainerLow: navy2,
        surfaceContainerHighest: Color(0xFF1E2F52),
      ),
      appBarTheme: const AppBarTheme(backgroundColor: navy2, foregroundColor: gold, centerTitle: true),
    );

class Logo extends StatelessWidget {
  final double size;
  const Logo(this.size, {super.key});
  @override
  Widget build(BuildContext c) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: gold, width: size / 50 + 1), boxShadow: [BoxShadow(color: gold.withOpacity(.35), blurRadius: size / 6)]),
        child: ClipOval(child: Image.asset('assets/logo.png', fit: BoxFit.cover)),
      );
}

String baseUrl = 'http://10.0.2.2:3000'; // يُغيَّر من أيقونة الإعدادات داخل التطبيق
String adminPass = '';

Future<dynamic> api(String m, String p, {Map? body, bool admin = false}) async {
  final h = {'Content-Type': 'application/json', if (admin) 'x-admin': adminPass};
  final u = Uri.parse(baseUrl + p);
  final r = (m == 'GET' ? http.get(u, headers: h) : http.post(u, headers: h, body: jsonEncode(body ?? {}))).timeout(const Duration(seconds: 15));
  final res = await r;
  final d = jsonDecode(res.body);
  if (res.statusCode >= 400) throw (d['error'] ?? 'خطأ');
  return d;
}

void toast(BuildContext c, Object m) => ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(m is String ? m : 'تعذر الاتصال بالخادم')));

Future<String> deviceId() async {
  final p = await SharedPreferences.getInstance();
  var id = p.getString('deviceId');
  if (id == null) {
    id = List.generate(24, (_) => Random.secure().nextInt(16).toRadixString(16)).join();
    await p.setString('deviceId', id);
  }
  return id;
}

Future<bool> fingerprint(String reason) => LocalAuthentication().authenticate(localizedReason: reason, options: const AuthenticationOptions(biometricOnly: true));

const statusAr = {'pending': 'قيد المراجعة', 'approved': 'مقبول', 'rejected': 'مرفوض'};
const attendAr = {'checked': 'بانتظار تأكيد المدير', 'confirmed': 'حضر ✅'};

void main() => runApp(const App());

class App extends StatelessWidget {
  const App({super.key});
  @override
  Widget build(BuildContext c) => MaterialApp(
        title: 'مجلس المستقبل الجنوبي',
        debugShowCheckedModeBanner: false,
        theme: councilTheme(),
        builder: (c, w) => Directionality(textDirection: TextDirection.rtl, child: w!),
        home: const Splash(),
      );
}

class Splash extends StatefulWidget {
  const Splash({super.key});
  @override
  State<Splash> createState() => _SplashState();
}

class _SplashState extends State<Splash> {
  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) {
      baseUrl = p.getString('baseUrl') ?? baseUrl;
      if (!mounted) return;
      final uid = p.getString('userId');
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => uid == null ? const RoleScreen() : UserHome(uid)));
    });
  }

  @override
  Widget build(BuildContext c) => const Scaffold(
        body: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Logo(160),
            SizedBox(height: 20),
            Text('مجلس المستقبل الجنوبي', style: TextStyle(color: gold, fontSize: 24, fontWeight: FontWeight.bold)),
            SizedBox(height: 24),
            CircularProgressIndicator(color: gold),
          ]),
        ),
      );
}

class RoleScreen extends StatelessWidget {
  const RoleScreen({super.key});

  Future<void> setServer(BuildContext c) async {
    final t = TextEditingController(text: baseUrl);
    final v = await showDialog<String>(
        context: c,
        builder: (_) => AlertDialog(
              title: const Text('عنوان الخادم'),
              content: TextField(controller: t, textDirection: TextDirection.ltr, decoration: const InputDecoration(hintText: 'https://example.com')),
              actions: [TextButton(onPressed: () => Navigator.pop(c, t.text.trim()), child: const Text('حفظ'))],
            ));
    if (v != null && v.isNotEmpty) {
      baseUrl = v.endsWith('/') ? v.substring(0, v.length - 1) : v;
      (await SharedPreferences.getInstance()).setString('baseUrl', baseUrl);
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
        appBar: AppBar(title: const Text('مجلس المستقبل الجنوبي'), actions: [IconButton(icon: const Icon(Icons.settings), onPressed: () => setServer(c))]),
        body: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Center(child: Logo(170)),
            const SizedBox(height: 16),
            const Text('مجلس المستقبل الجنوبي', textAlign: TextAlign.center, style: TextStyle(color: gold, fontSize: 24, fontWeight: FontWeight.bold)),
            const Text('SOUTHERN COUNCIL', textAlign: TextAlign.center, style: TextStyle(color: Colors.white54, letterSpacing: 3)),
            const SizedBox(height: 32),
            FilledButton.icon(icon: const Icon(Icons.person), label: const Text('تسجيل عضو جديد'), onPressed: () => Navigator.push(c, MaterialPageRoute(builder: (_) => const Register()))),
            const SizedBox(height: 12),
            OutlinedButton.icon(icon: const Icon(Icons.admin_panel_settings), label: const Text('دخول المدير'), onPressed: () => Navigator.push(c, MaterialPageRoute(builder: (_) => const AdminLogin()))),
          ]),
        ),
      );
}

class Register extends StatefulWidget {
  const Register({super.key});
  @override
  State<Register> createState() => _RegisterState();
}

class _RegisterState extends State<Register> {
  final f = {for (var k in ['name', 'phone', 'nationalId', 'position', 'unit']) k: TextEditingController()};
  final labels = {'name': 'الاسم الكامل', 'phone': 'رقم الجوال', 'nationalId': 'رقم الهوية', 'position': 'الصفة في المجلس', 'unit': 'الجهة / اللجنة'};
  bool busy = false;

  Future<void> submit() async {
    setState(() => busy = true);
    try {
      final u = await api('POST', '/register', body: {for (var e in f.entries) e.key: e.value.text.trim(), 'deviceId': await deviceId()});
      await (await SharedPreferences.getInstance()).setString('userId', u['id']);
      if (!mounted) return;
      Navigator.pushAndRemoveUntil(context, MaterialPageRoute(builder: (_) => UserHome(u['id'])), (_) => false);
    } catch (e) {
      if (mounted) toast(context, e);
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext c) => Scaffold(
        appBar: AppBar(title: const Text('تسجيل البيانات')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          const Text('البيانات الشخصية والتنظيمية', style: TextStyle(fontWeight: FontWeight.bold)),
          for (var e in f.entries)
            Padding(padding: const EdgeInsets.only(top: 12), child: TextField(controller: e.value, decoration: InputDecoration(labelText: labels[e.key], border: const OutlineInputBorder()))),
          const SizedBox(height: 20),
          FilledButton(onPressed: busy ? null : submit, child: Text(busy ? '...' : 'تسجيل')),
        ]),
      );
}

// ================= واجهة العضو =================
class UserHome extends StatefulWidget {
  final String uid;
  const UserHome(this.uid, {super.key});
  @override
  State<UserHome> createState() => _UserHomeState();
}

class _UserHomeState extends State<UserHome> {
  List meetings = [], mine = [];
  Map? me;
  int tab = 0;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final a = await api('GET', '/meetings'), b = await api('GET', '/my/${widget.uid}'), m = await api('GET', '/me/${widget.uid}');
      setState(() { meetings = a; mine = b; me = m; });
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  Map? reqOf(String mid) {
    for (final r in mine) { if (r['meetingId'] == mid) return r; }
    return null;
  }

  Future<void> act(String path, String mid, String reason) async {
    try {
      if (!await fingerprint(reason)) return;
      await api('POST', path, body: {'userId': widget.uid, 'meetingId': mid, 'biometricVerified': true, 'deviceId': await deviceId()});
      if (mounted) toast(context, 'تم بنجاح');
      load();
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  Widget meetingTile(Map m) {
    final r = reqOf(m['id']);
    Widget trailing;
    if (r == null) {
      trailing = FilledButton.icon(icon: const Icon(Icons.fingerprint), label: const Text('انضمام'), onPressed: () => act('/join', m['id'], 'أكّد بصمتك لطلب الانضمام'));
    } else if (r['status'] == 'approved' && r['attendance'] == null) {
      trailing = FilledButton.icon(icon: const Icon(Icons.how_to_reg), label: const Text('حضور'), onPressed: () => act('/checkin', m['id'], 'أكّد بصمتك لتسجيل الحضور'));
    } else if (r['attendance'] != null) {
      trailing = Chip(label: Text(attendAr[r['attendance']]!));
    } else {
      trailing = Chip(label: Text(statusAr[r['status']]!));
    }
    return ListTile(leading: const Icon(Icons.event), title: Text(m['title']), subtitle: Text('${m['date'] ?? ''}  ${m['location'] ?? ''}'), trailing: trailing);
  }

  @override
  Widget build(BuildContext c) => Scaffold(
        appBar: AppBar(title: Text(tab == 0 ? 'الاجتماعات' : 'بطاقتي'), actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))]),
        body: tab == 0
            ? (meetings.isEmpty ? const Center(child: Text('لا توجد اجتماعات')) : ListView(children: [for (final m in meetings) meetingTile(m)]))
            : (me == null
                ? const Center(child: CircularProgressIndicator())
                : ListView(padding: const EdgeInsets.all(20), children: [
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(color: navy2, borderRadius: BorderRadius.circular(20), border: Border.all(color: gold, width: 1.5)),
                      child: Column(children: [
                        const Logo(80),
                        const SizedBox(height: 8),
                        const Text('بطاقة عضوية', style: TextStyle(color: gold, fontSize: 18, fontWeight: FontWeight.bold)),
                        Text('${me!['name']}', style: const TextStyle(fontSize: 20)),
                        Text('${me!['position']} — ${me!['unit']}', style: const TextStyle(color: Colors.white70)),
                        const SizedBox(height: 12),
                        Container(color: Colors.white, padding: const EdgeInsets.all(12), child: QrImageView(data: 'member:${widget.uid}', size: 200)),
                      ]),
                    ),
                    const SizedBox(height: 8),
                    const Center(child: Text('اعرض هذا الرمز على المدير لتأكيد حضورك')),
                    const Divider(height: 32),
                    for (final e in {'الاسم': me!['name'], 'الجوال': me!['phone'], 'الهوية': me!['nationalId'], 'الصفة': me!['position'], 'الجهة': me!['unit']}.entries)
                      ListTile(title: Text(e.key), subtitle: Text('${e.value}')),
                  ])),
        bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (i) => setState(() => tab = i), destinations: const [
          NavigationDestination(icon: Icon(Icons.event), label: 'الاجتماعات'),
          NavigationDestination(icon: Icon(Icons.qr_code), label: 'بطاقتي'),
        ]),
      );
}

// ================= واجهة المدير =================
class AdminLogin extends StatefulWidget {
  const AdminLogin({super.key});
  @override
  State<AdminLogin> createState() => _AdminLoginState();
}

class _AdminLoginState extends State<AdminLogin> {
  final pw = TextEditingController();
  @override
  Widget build(BuildContext c) => Scaffold(
        appBar: AppBar(title: const Text('دخول المدير')),
        body: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(children: [
            TextField(controller: pw, obscureText: true, decoration: const InputDecoration(labelText: 'كلمة المرور', border: OutlineInputBorder())),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () async {
                try {
                  await api('POST', '/admin/login', body: {'password': pw.text});
                  adminPass = pw.text;
                  if (c.mounted) Navigator.pushReplacement(c, MaterialPageRoute(builder: (_) => const AdminHome()));
                } catch (e) {
                  if (c.mounted) toast(c, e);
                }
              },
              child: const Text('دخول'),
            ),
          ]),
        ),
      );
}

class AdminHome extends StatefulWidget {
  const AdminHome({super.key});
  @override
  State<AdminHome> createState() => _AdminHomeState();
}

class _AdminHomeState extends State<AdminHome> {
  List meetings = [], members = [];
  final title = TextEditingController(), date = TextEditingController(), loc = TextEditingController();

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final a = await api('GET', '/meetings'), b = await api('GET', '/members', admin: true);
      setState(() { meetings = a; members = b; });
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  Future<void> addMeeting() async {
    try {
      await api('POST', '/meetings', body: {'title': title.text, 'date': date.text, 'location': loc.text}, admin: true);
      title.clear(); date.clear(); loc.clear(); load();
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  InputDecoration dec(String l) => InputDecoration(labelText: l, border: const OutlineInputBorder());

  @override
  Widget build(BuildContext c) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(title: const Text('لوحة المدير'), actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))], bottom: const TabBar(tabs: [Tab(text: 'الاجتماعات'), Tab(text: 'الأعضاء')])),
          body: TabBarView(children: [
            ListView(padding: const EdgeInsets.all(12), children: [
              TextField(controller: title, decoration: dec('عنوان الاجتماع')),
              const SizedBox(height: 8),
              TextField(controller: date, decoration: dec('التاريخ والوقت')),
              const SizedBox(height: 8),
              TextField(controller: loc, decoration: dec('المكان')),
              const SizedBox(height: 8),
              FilledButton(onPressed: addMeeting, child: const Text('إنشاء اجتماع')),
              const Divider(height: 32),
              for (final m in meetings)
                ListTile(
                  leading: const Icon(Icons.event),
                  title: Text(m['title']),
                  subtitle: Text('${m['date'] ?? ''}  ${m['location'] ?? ''}'),
                  trailing: const Icon(Icons.chevron_left),
                  onTap: () => Navigator.push(c, MaterialPageRoute(builder: (_) => MeetingPage(m))),
                ),
            ]),
            members.isEmpty
                ? const Center(child: Text('لا يوجد أعضاء'))
                : ListView(children: [
                    for (final u in members)
                      ExpansionTile(
                        leading: const Icon(Icons.person),
                        title: Text(u['name']),
                        subtitle: Text('${u['position']} — ${u['unit']}'),
                        children: [
                          ListTile(title: const Text('الجوال'), subtitle: Text(u['phone'])),
                          ListTile(title: const Text('الهوية'), subtitle: Text(u['nationalId'])),
                          ListTile(title: const Text('تاريخ التسجيل'), subtitle: Text('${u['createdAt']}'.substring(0, 10))),
                        ],
                      ),
                  ]),
          ]),
        ),
      );
}

class MeetingPage extends StatefulWidget {
  final Map m;
  const MeetingPage(this.m, {super.key});
  @override
  State<MeetingPage> createState() => _MeetingPageState();
}

class _MeetingPageState extends State<MeetingPage> {
  List reqs = [];

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final b = await api('GET', '/requests?meetingId=${widget.m['id']}', admin: true);
      setState(() => reqs = b);
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  Future<void> call(String path, Map body) async {
    try {
      await api('POST', path, body: body, admin: true);
      load();
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  Future<void> scan() async {
    final code = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanPage()));
    if (code == null) return;
    try {
      final r = await api('POST', '/attendance/qr', body: {'code': code, 'meetingId': widget.m['id']}, admin: true);
      if (mounted) toast(context, 'تم تأكيد حضور ${r['name']}');
      load();
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  @override
  Widget build(BuildContext c) {
    final approved = reqs.where((r) => r['status'] == 'approved').length;
    final present = reqs.where((r) => r['attendance'] == 'confirmed').length;
    return Scaffold(
      appBar: AppBar(title: Text(widget.m['title']), actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))]),
      floatingActionButton: FloatingActionButton.extended(onPressed: scan, icon: const Icon(Icons.qr_code_scanner), label: const Text('مسح QR')),
      body: ListView(padding: const EdgeInsets.only(bottom: 90), children: [
        Padding(padding: const EdgeInsets.all(12), child: Text('الطلبات: ${reqs.length}  |  المقبولون: $approved  |  الحاضرون: $present', style: const TextStyle(fontWeight: FontWeight.bold))),
        for (final r in reqs)
          Card(
            margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${r['user']['name']} — ${r['user']['position']}', style: const TextStyle(fontWeight: FontWeight.bold)),
                Text('الجهة: ${r['user']['unit']} | الجوال: ${r['user']['phone']}'),
                Text('الهوية: ${r['user']['nationalId']}'),
                const SizedBox(height: 6),
                Wrap(spacing: 6, children: [
                  Chip(avatar: const Icon(Icons.fingerprint), label: Text(r['biometricVerified'] ? 'تحقق بالبصمة' : 'بدون بصمة')),
                  Chip(avatar: Icon(r['deviceMatch'] ? Icons.phone_android : Icons.warning), label: Text(r['deviceMatch'] ? 'الجهاز مطابق' : 'جهاز مختلف')),
                  Chip(label: Text(statusAr[r['status']]!)),
                  if (r['attendance'] != null) Chip(label: Text('${attendAr[r['attendance']]} (${r['attendMethod']})')),
                ]),
                Wrap(children: [
                  if (r['status'] == 'pending') ...[
                    TextButton.icon(icon: const Icon(Icons.check), label: const Text('قبول'), onPressed: () => call('/requests/${r['id']}/decision', {'status': 'approved'})),
                    TextButton.icon(icon: const Icon(Icons.close), label: const Text('رفض'), onPressed: () => call('/requests/${r['id']}/decision', {'status': 'rejected'})),
                  ],
                  if (r['status'] == 'approved' && r['attendance'] != 'confirmed')
                    TextButton.icon(icon: const Icon(Icons.how_to_reg), label: const Text('تأكيد الحضور'), onPressed: () => call('/requests/${r['id']}/attendance', {'confirmed': true})),
                  if (r['attendance'] != null)
                    TextButton.icon(icon: const Icon(Icons.undo), label: const Text('إلغاء الحضور'), onPressed: () => call('/requests/${r['id']}/attendance', {'confirmed': false})),
                ]),
              ]),
            ),
          ),
      ]),
    );
  }
}

class ScanPage extends StatefulWidget {
  const ScanPage({super.key});
  @override
  State<ScanPage> createState() => _ScanPageState();
}

class _ScanPageState extends State<ScanPage> {
  bool done = false;
  @override
  Widget build(BuildContext c) => Scaffold(
        appBar: AppBar(title: const Text('امسح رمز العضو')),
        body: MobileScanner(onDetect: (cap) {
          final v = cap.barcodes.isNotEmpty ? cap.barcodes.first.rawValue : null;
          if (v != null && !done) {
            done = true;
            Navigator.pop(c, v);
          }
        }),
      );
}
