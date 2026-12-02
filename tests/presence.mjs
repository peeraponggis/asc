// tests/presence.mjs — Pi monitor ขั้น 1: ตัวช่วยของสถานะการใช้งานใน docs/asc-cloud.js
//   node tests/presence.mjs
//   โหลด asc-cloud.js ใน vm แบบไม่มี supabase-js (โหมดปิดคลาวด์) แล้วทดสอบฟังก์ชันล้วนที่เปิดไว้ใน AscCloud._presenceUtil
//   + ตรวจข้อความใน supabase/presence.sql ที่ความปลอดภัยพึ่งพา (เติมอีเมลเอง · กันโดเมน · ห้ามเขียนตรง)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../docs/asc-cloud.js', import.meta.url), 'utf8');
const win = { console: { info() {}, warn() {} }, location: { pathname: '/asc/index.html' } };
win.window = win;
vm.runInNewContext(src, win);
const U = win.AscCloud._presenceUtil;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓', name); };

t('ไม่มี supabase-js = ปิดคลาวด์ ไม่เริ่มส่งสถานะ', () => {
  assert.equal(win.AscCloud.enabled, false);
});

t('โปรแกรม + ชื่อหน้าจากที่อยู่', () => {
  assert.deepEqual({ ...U.defaults('/asc/architec/index.html') }, { app: 'ASCA', base: 'ASCA' });
  assert.deepEqual({ ...U.defaults('/asc/studio/') }, { app: 'ASCS', base: 'ASCS · ออกแบบ' });
  assert.deepEqual({ ...U.defaults('/asc/studio/report.html') }, { app: 'ASCS', base: 'ASCS · รายงาน' });
  assert.deepEqual({ ...U.defaults('/asc/') }, { app: 'ASCS', base: 'ASC Enterprise · Dashboard' });
  assert.deepEqual({ ...U.defaults('/asc/index.html') }, { app: 'ASCS', base: 'ASC Enterprise · Dashboard' });
  assert.equal(U.defaults('/asc/asc_design.html').base, 'ASC · ออกแบบ (ASC เดิม)');
  assert.equal(U.defaults('/asc/asc_report.html').base, 'ASC · asc_report');
});

t('ช่องทาง: Capacitor/มือถือ = mobile · อื่น = web', () => {
  assert.equal(U.platform({ Capacitor: {} }), 'mobile');
  assert.equal(U.platform({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' } }), 'mobile');
  assert.equal(U.platform({ navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Edg/130' } }), 'web');
});

t('ป้าย: ยุบช่องว่าง · ไม่เกิน 40 ตัวอักษร', () => {
  assert.equal(U.label('  🔌  ค่าไฟฟ้า \n  '), '🔌 ค่าไฟฟ้า');
  const long = U.label('ก'.repeat(60));
  assert.equal(long.length, 40);
  assert.ok(long.endsWith('…'));
});

// เอกสารจำลอง: querySelector คืนตัวแรกที่ตรงตามรายการ selector ที่ให้ไว้
const doc = (map) => ({ querySelector: (sel) => {
  for (const [k, v] of Object.entries(map)) if (sel.includes(k)) return { textContent: v };
  return null;
} });

t('เมนู: หัวข้อหน้าต่างที่เปิด มาก่อนแท็บ', () => {
  assert.equal(U.detail(doc({ 'dialog[open] h2': '  🌊 ตัวช่วยโซลาร์ลอยน้ำ ', '#tabs button.on': 'โครงการ' })), '🌊 ตัวช่วยโซลาร์ลอยน้ำ');
  assert.equal(U.detail(doc({ '#tabs button.on': 'ผลผลิตไฟฟ้า' })), 'ผลผลิตไฟฟ้า');
  assert.equal(U.detail(doc({})), '');
  assert.equal(U.detail(null), '');
});

const sql = readFileSync(new URL('../supabase/presence.sql', import.meta.url), 'utf8');
t('presence.sql: เติมอีเมลจากบัญชีเอง + กันโดเมน + เขียนผ่านฟังก์ชันเท่านั้น', () => {
  assert.match(sql, /select lower\(u\.email\) into mail from auth\.users u where u\.id = uid/);
  assert.match(sql, /mail not like '%@' \|\| coalesce\(domain, 'proinventive\.co\.th'\)/);
  assert.match(sql, /revoke all on public\.app_presence from anon, authenticated;/);
  assert.match(sql, /where p\.user_id = uid;/);                       // แตะรหัสแท็บของคนอื่นไม่ได้
  assert.match(sql, /with \(security_invoker = true\)/);               // มุมมองใช้สิทธิ์ของคนอ่าน
  assert.match(sql, /report_minutes  int         not null default 10/); // ทุก 10 นาที ตั้งค่าได้
});

const tg = readFileSync(new URL('../supabase/pi-monitor-telegram.sql', import.meta.url), 'utf8');
t('pi-monitor-telegram.sql: token จาก Vault เท่านั้น · ฟังก์ชันปิดจากหน้าเว็บ · ตั้งเวลาทุก 1 นาที', () => {
  assert.doesNotMatch(tg, /\d{8,}:[\w-]{30,}/);                         // ไม่มี token จริงในไฟล์
  assert.match(tg, /where name = 'pi_monitor_bot_token'/);
  for (const fn of ['pi_monitor_token()', 'pi_monitor_tg(text, jsonb)', 'pi_monitor_tick()', 'pi_monitor_text()', 'pi_monitor_alerts(text)',
                    'pi_monitor_find_chat_start()', 'pi_monitor_find_chat_result()', 'pi_monitor_test()', 'pi_monitor_resp(bigint)'])
    assert.ok(tg.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
  assert.match(tg, /cron\.schedule\('pi-monitor-tick', +'\* \* \* \* \*'/);
  assert.match(tg, /'editMessageText'/);                                // แก้ข้อความปักหมุด ไม่ส่งใหม่ทุกรอบ
  assert.match(tg, /split_part\(r\.email, '@', 1\)/);                   // แสดงแค่ชื่อหน้าอีเมล
});

const ing = readFileSync(new URL('../supabase/presence-ingest.sql', import.meta.url), 'utf8');
t('presence-ingest.sql: รับจาก Pi ด้วยรหัสลับ · แตะแถว ASC ไม่ได้ · กันโดเมน', () => {
  assert.match(ing, /if want is null or p_secret is distinct from want then raise exception/);
  assert.match(ing, /where p\.source = 'pi';/);
  assert.match(ing, /left\('pi:' \|\| \(r->>'session_id'\), 64\)/);
  assert.match(ing, /not like '%@' \|\| coalesce\(domain, 'proinventive\.co\.th'\)/);
  assert.match(ing, /grant execute on function public\.presence_ingest\(text, jsonb\) to anon;/);
  assert.match(ing, /revoke all on function public\.presence_ingest\(text, jsonb\) from public, authenticated;/);
});

const dev = readFileSync(new URL('../supabase/presence-device.sql', import.meta.url), 'utf8');
t('presence-device.sql: desktop ผูกเครื่องผ่าน ai_installs · ตรวจรหัสลับ · กันโดเมน · แตะแถวอื่นไม่ได้', () => {
  assert.match(dev, /and i\.secret_hash  = md5\(coalesce\(p_secret, ''\)\)/);
  assert.match(dev, /and i\.revoked_at is null/);
  assert.match(dev, /if uid is null then return 'unlinked'; end if;/);
  assert.match(dev, /not like '%@' \|\| coalesce\(domain, 'proinventive\.co\.th'\)/);
  assert.match(dev, /where p\.user_id = uid and p\.source = 'desktop';/);
  assert.match(dev, /revoke all on function public\.device_user\(text, text\) from public, anon, authenticated;/);
});

// ── Pi monitor ขั้น 5: หน้า Dashboard ผู้ดูแล (docs/asc-pimonitor.js) ──
const pm = {};
vm.runInNewContext(readFileSync(new URL('../docs/asc-pimonitor.js', import.meta.url), 'utf8'), { window: pm, globalThis: pm });
const PM = pm.AscPiMonitor;
const R = (email, app, status, platform, last_seen, page = '') => ({ email, app, status, platform, last_seen, page });
const rowsPM = [
  R('a@proinventive.co.th', 'ASCS', 'idle', 'web', '2026-11-01T03:00:00Z', 'ASCS · ออกแบบ'),
  R('a@proinventive.co.th', 'PI', 'active', 'web', '2026-11-01T03:01:00Z', 'Pi · CRM · 📈 Pipeline'),
  R('b@proinventive.co.th', 'ASCA', 'offline', 'desktop', '2026-11-01T01:00:00Z', 'ASCA · หน้าแรก'),
  R('c@proinventive.co.th', 'ASCA', 'idle', 'desktop', '2026-11-01T02:59:00Z', 'ASCA · ผลผลิตไฟฟ้า'),
];
t('Dashboard: นับคนละครั้ง (สถานะดีที่สุดของคนนั้น) · กรอง · เรียง', () => {
  assert.deepEqual({ ...PM.summarize(rowsPM) }, { active: 1, idle: 1, offline: 1, people: 3, sessions: 4 });
  assert.equal(PM.filterRows(rowsPM, { app: 'ASCA' }).length, 2);
  assert.equal(PM.filterRows(rowsPM, { platform: 'desktop', status: 'idle' }).length, 1);
  assert.equal(PM.filterRows(rowsPM, { q: 'pipeline' }).length, 1);                 // ค้นในหน้า/เมนูด้วย
  assert.deepEqual([...PM.sortRows(rowsPM).map(r => r.status)], ['active', 'idle', 'idle', 'offline']);  // [...] = อาร์เรย์ของ realm นี้ (vm คนละ realm)
  assert.equal(PM.sortRows(rowsPM)[1].email, 'a@proinventive.co.th');               // idle ล่าสุดมาก่อน
});
t('Dashboard: เวลา "ที่แล้ว" · เวลาไทย · ตรวจค่าตั้ง', () => {
  const now = Date.parse('2026-11-01T03:10:00Z');
  assert.equal(PM.ago('2026-11-01T03:09:40Z', now), 'เมื่อสักครู่');
  assert.equal(PM.ago('2026-11-01T03:00:00Z', now), '10 นาทีที่แล้ว');
  assert.equal(PM.ago('2026-11-01T01:05:00Z', now), '2 ชม. 5 นาทีที่แล้ว');
  assert.match(PM.timeTh('2026-11-01T03:10:00Z'), /10:10/);                          // UTC+7
  assert.equal(PM.checkSettings({ report_minutes: 10, idle_minutes: 10, offline_minutes: 3 }), '');
  assert.match(PM.checkSettings({ report_minutes: 0, idle_minutes: 10, offline_minutes: 3 }), /1–1440/);
  assert.match(PM.checkSettings({ report_minutes: 10, idle_minutes: 10, offline_minutes: 1 }), /2–60/);
});
t('Dashboard: เมนูเฉพาะผู้ดูแล · หน้าไม่ใช้ innerHTML กับข้อมูลดิบ', () => {
  const idx = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.match(idx, /key: 'pi_monitor',.*adminOnly: true/);
  assert.match(idx, /if \(m && m\.adminOnly\) return !!SESSION && !!SESSION\.isAdmin;/);
  const page = readFileSync(new URL('../docs/pi-monitor.html', import.meta.url), 'utf8');
  assert.match(page, /if \(!user\.isAdmin\) \{ gate\('หน้านี้สำหรับผู้ดูแลระบบเท่านั้น'\)/);
  assert.match(page, /<td>\$\{esc\(r\.email\)\}<\/td>/);                              // ข้อมูลจากฐานข้อมูลผ่าน esc เสมอ
  assert.match(page, /<td class="page">\$\{esc\(r\.page\)\}<\/td>/);
});

// ── ทะเบียนโปรแกรม (ลุงพีสั่ง 2 พ.ย. 2569: เพิ่ม Project Plan) ──
t('ทะเบียน: Project Plan (repo aisolar2) = PLAN · หน้าอื่นของ ASC ไม่เปลี่ยน', () => {
  assert.deepEqual({ ...U.defaults('/aisolar2/project_plan_spa.html') }, { app: 'PLAN', base: 'Project Plan' });
  assert.deepEqual({ ...U.defaults('/AISOLAR2/Project_Plan_SPA.html') }, { app: 'PLAN', base: 'Project Plan' });
  assert.equal(U.defaults('/aisolar2/site-survey.html').app, 'ASCS');          // หน้าอื่นใน aisolar2 ยังไม่ได้ลงทะเบียน
  assert.equal(U.defaults('/asc/pi-monitor.html').base, 'ASC Enterprise · Pi monitor');
});
t('Dashboard: ชื่อโปรแกรมจากทะเบียน presence_apps · โปรแกรมใหม่ขึ้นในตัวกรองเอง', () => {
  assert.equal(PM.APP_LABEL.PLAN, 'Project Plan');
  const list = PM.setAppLabels([{ code: 'PLAN', label: 'Project Plan' }, { code: 'NEWX', label: 'โปรแกรมใหม่' }]);
  assert.equal(PM.APP_LABEL.NEWX, 'โปรแกรมใหม่');
  assert.deepEqual([...list.map(a => a.code)], ['ASCA', 'ASCS', 'NEWX', 'PI', 'PLAN']);
  assert.equal(PM.filterRows([R('d@proinventive.co.th', 'PLAN', 'active', 'web', '2026-11-02T03:00:00Z')], { app: 'PLAN' }).length, 1);
  const page = readFileSync(new URL('../docs/pi-monitor.html', import.meta.url), 'utf8');
  assert.match(page, /from\('presence_apps'\)\.select\('code,label'\)/);
  assert.match(page, /<option value="\$\{esc\(a\.code\)\}">\$\{esc\(a\.label\)\}<\/option>/);   // ชื่อจากฐานข้อมูลผ่าน esc
});
const apps = readFileSync(new URL('../supabase/presence-apps.sql', import.meta.url), 'utf8');
t('presence-apps.sql: ทะเบียนครบ 4 โปรแกรม · เปลี่ยนเงื่อนไขเดิมเป็น foreign key · อ่านได้อย่างเดียว', () => {
  for (const [c, l] of [['ASCS', 'ASC Studio'], ['ASCA', 'ASC Architect'], ['PI', 'Pi-System'], ['PLAN', 'Project Plan']])
    assert.match(apps, new RegExp(`\\('${c}', +'${l}'\\)`));
  assert.match(apps, /pg_get_constraintdef\(oid\) like '%ASCS%'/);
  assert.match(apps, /foreign key \(app\) references public\.presence_apps \(code\)/);
  assert.match(apps, /revoke all on public\.presence_apps from anon, authenticated;\s+grant select on public\.presence_apps to authenticated;/);
});

t('asc-cloud.js: ไม่มีพิกัด/IP · ออกจากระบบแจ้งก่อน', () => {
  assert.doesNotMatch(src, /geolocation/);
  assert.match(src, /await presenceSend\(true\);\s+\/\/ แจ้งออกจากระบบ/);
});

const guests = readFileSync(new URL('../supabase/presence-users.sql', import.meta.url), 'utf8');
t('presence-users.sql: นับผู้ใช้ภายนอก เข้า-ออก = 1 ครั้ง · ยอดสะสมไม่ถูกล้าง · อ่านได้เฉพาะผู้ดูแล', () => {
  assert.match(guests, /create table if not exists public\.guest_presence/);
  assert.match(guests, /create table if not exists public\.presence_user_stats/);
  assert.match(guests, /visits\s+= u\.visits \+ case when v_new then 1 else 0 end/);   // แท็บเดิม ping ซ้ำ ไม่เพิ่มครั้ง
  assert.match(guests, /last_minutes\s+= greatest\(0, floor\(extract\(epoch from now\(\) - coalesce\(v_from/);
  assert.match(guests, /v_team := mail like '%@' \|\| coalesce\(domain, 'proinventive\.co\.th'\)/);
  assert.match(guests, /if v_team then\s+insert into public\.app_presence/);            // ทีมงาน = พฤติกรรมเดิม
  assert.match(guests, /else\s+insert into public\.guest_presence/);                    // คนนอก = ไม่แตะตารางสด
  assert.match(guests, /return case when v_team then 'ok' else 'guest' end;/);
  for (const tb of ['guest_presence', 'presence_user_stats'])
    assert.match(guests, new RegExp(`create policy ${tb}_select on public\\.${tb}\\s+for select to authenticated using \\(public\\.is_admin\\(\\)\\)`));
  assert.match(guests, /delete from public\.guest_presence g/);                          // ล้างแท็บเก่าของคนนอก
  assert.doesNotMatch(guests, /delete from public\.presence_user_stats/);                // ยอดสะสมห้ามลบ
  const tbl = guests.match(/create table if not exists public\.guest_presence[\s\S]*?\);/)[0];
  assert.doesNotMatch(tbl, /^\s+(page|ip|lat|lng|lon|location)\s/m);                                       // ไม่เก็บ IP/ที่ตั้ง/ชื่อหน้าของคนนอก
});

t('Pi monitor: ทนช่วง deploy · ตารางผู้ใช้ภายนอก', () => {
  const page = readFileSync(new URL('../docs/pi-monitor.html', import.meta.url), 'utf8');
  for (const f of ['asc-theme.js', 'supabase-config.js', 'asc-cloud.js', 'asc-pimonitor.js'])
    assert.match(page, new RegExp(`src="${f.replace('.', '\\.')}\\?v=\\d+\\.\\d+\\.\\d+"`));  // กันแคชช่วง deploy
  assert.doesNotMatch(page, /const AC = window\.AscCloud/);                              // ห้ามอ่านค่าตอน parse
  assert.match(page, /need\('AscPiMonitor', 'asc-pimonitor\.js\?v=/);                   // รอ/โหลดซ้ำถ้าสคริปต์ยังไม่มา
  assert.match(page, /ยังไม่ได้รัน supabase\/presence\.sql/);                            // ข้อความผิดพลาดเฉพาะกรณีที่ตารางหาย
  assert.match(page, /from\('presence_guests'\)/);
  assert.match(page, /dateTimeTh\(r\.last_seen\)/);                                      // ยอดสะสมข้ามวัน ต้องเห็นวันเดือนปี
  assert.equal(PM.dateTimeTh('2026-11-15T14:12:00Z'), '15 พ.ย. 2569 21:12 น.');
  assert.equal(PM.dateTimeTh('ไม่ใช่เวลา'), '—');
  assert.match(page, /ยังไม่ได้รัน supabase\/presence-users\.sql/);
});

t('Pi monitor: คอลัมน์แพ็กเกจของผู้ใช้ภายนอก (4.13.2)', () => {
  const names = { pro: 'Pro', trial: 'ทดลอง 7 วัน' }, today = '2026-12-02';
  const PL = (...x) => JSON.parse(JSON.stringify(PM.packageLabel(...x)));   // วัตถุจาก vm อยู่คนละ realm
  assert.deepEqual(PL(undefined, names, today), { text: '—', tone: 'none' });
  assert.deepEqual(PL({ use_package: false }, names, today), { text: '—', tone: 'none' });
  const pro = PL({ use_package: true, package_code: 'pro', status: 'active', valid_to: '2027-01-02' }, names, today);
  assert.equal(pro.tone, 'ok'); assert.match(pro.text, /^Pro · ถึง .*2570$/);
  assert.deepEqual(PL({ use_package: true, package_code: 'trial', status: 'active', valid_to: '2026-12-01' }, names, today), { text: 'ทดลอง 7 วัน · หมดอายุ', tone: 'warn' });
  assert.deepEqual(PL({ use_package: true, package_code: 'pro', status: 'suspended', valid_to: '2027-01-02' }, names, today), { text: 'Pro · พักสิทธิ์', tone: 'warn' });
  assert.equal(PL({ use_package: true, package_code: 'x9', status: 'active' }, names, today).text, 'x9');
  assert.match(PL({ use_package: false, grace_until: '2026-12-20' }, names, today).text, /^บัญชีเดิม · ถึง/);
  const page = readFileSync(new URL('../docs/pi-monitor.html', import.meta.url), 'utf8');
  assert.match(page, /<th>ผู้ใช้<\/th><th>แพ็กเกจ<\/th><th>จำนวนครั้ง<\/th>/);
});

console.log(`\nผ่าน ${n} ข้อ`);
