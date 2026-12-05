import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express'; import helmet from 'helmet'; import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit'; import bcrypt from 'bcryptjs'; import jwt from 'jsonwebtoken';
import Database from 'better-sqlite3'; import { z } from 'zod'; import { sendToOdoo, odooConfigured } from './odoo.js';

const SECRET = process.env.JWT_SECRET; if (!SECRET || SECRET.length < 16) throw new Error('Define JWT_SECRET en .env');
const db = new Database(process.env.DB_PATH || 'rutasica.db'); db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'cliente');
CREATE TABLE IF NOT EXISTS places(id INTEGER PRIMARY KEY, kind TEXT, name TEXT, district TEXT, description TEXT, lat REAL, lng REAL);
CREATE TABLE IF NOT EXISTS businesses(id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT, category TEXT, district TEXT, description TEXT,
  dish TEXT, price TEXT, hours TEXT, address TEXT, whatsapp TEXT, promo TEXT, lat REAL, lng REAL, approved INTEGER DEFAULT 0, active INTEGER DEFAULT 1, views INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, title TEXT, company TEXT, district TEXT, description TEXT, requirements TEXT,
  schedule TEXT, published TEXT, deadline TEXT, contact TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY, job_id INTEGER, user_id INTEGER, name TEXT, contact TEXT, message TEXT, created TEXT, UNIQUE(job_id, contact));
CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY, sig TEXT UNIQUE, tag TEXT, stage TEXT DEFAULT 'Nuevo / Por revisar', name TEXT, district TEXT, phone TEXT, email TEXT,
  extra TEXT, created TEXT, odoo_id INTEGER, odoo_demo INTEGER);
`);
// Coordenadas REFERENCIALES: verifícalas antes de publicar.
if (!db.prepare('SELECT 1 FROM places').get()) {
  const ins = db.prepare('INSERT INTO places(kind,name,district,description,lat,lng) VALUES(?,?,?,?,?,?)');
  [['sitio','Laguna de Huacachina','Huacachina','Oasis rodeado de dunas.',-14.0875,-75.7633],
   ['sitio','Plaza de Armas de Ica','Ica','Centro histórico y casonas.',-14.0678,-75.7286],
   ['sitio','Reserva Nacional de Paracas','Paracas','Desierto y costa protegidos.',-13.9000,-76.2800],
   ['sitio','Embarcadero de Paracas (Islas Ballestas)','Paracas','Salida a las Islas Ballestas.',-13.8350,-76.2500],
   ['ruta','Inicio ruta del pisco y el vino','Ica','Valle de Ica, bodegas familiares.',-14.0950,-75.7000]].forEach(p => ins.run(...p));
}
const admin = process.env.ADMIN_EMAIL;
if (admin && process.env.ADMIN_PASSWORD && !db.prepare('SELECT 1 FROM users WHERE email=?').get(admin))
  db.prepare('INSERT INTO users(email,hash,role) VALUES(?,?,?)').run(admin, bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12), 'admin');

const app = express(); app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com'], scriptSrcAttr: ["'unsafe-inline'"], fontSrc: ['https://fonts.gstatic.com'],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'], imgSrc: ["'self'", 'data:', 'https://*.tile.openstreetmap.org', 'https://cdnjs.cloudflare.com'] } } }));
app.use(express.json({ limit: '100kb' })); app.use(cookieParser());
const limiter = rateLimit({ windowMs: 15 * 60e3, limit: 20, standardHeaders: true });
app.use(express.static('public'));

const auth = (roles) => (req, res, next) => {
  try { req.user = jwt.verify(req.cookies.token, SECRET); } catch { return res.status(401).json({ error: 'Inicia sesión' }); }
  if (roles && !roles.includes(req.user.role)) return res.status(403).json({ error: 'Sin permiso' }); next();
};
const optAuth = (req, _res, next) => { try { req.user = jwt.verify(req.cookies.token, SECRET); } catch {} next(); };
const setToken = (res, u) => res.cookie('token', jwt.sign({ id: u.id, email: u.email, role: u.role }, SECRET, { expiresIn: '7d' }),
  { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 864e5 });
const parse = (schema, req, res) => { const r = schema.safeParse(req.body); if (!r.success) { res.status(400).json({ error: 'Datos inválidos', detalle: r.error.flatten().fieldErrors }); return null; } return r.data; };

// ---- Autenticación
const cred = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(100) });
app.post('/api/register', limiter, (req, res) => {
  const d = parse(cred.extend({ role: z.enum(['cliente', 'propietario']).default('cliente') }), req, res); if (!d) return;
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(d.email)) return res.status(409).json({ error: 'Correo ya registrado' });
  const id = db.prepare('INSERT INTO users(email,hash,role) VALUES(?,?,?)').run(d.email, bcrypt.hashSync(d.password, 12), d.role).lastInsertRowid;
  setToken(res, { id, email: d.email, role: d.role }); res.status(201).json({ email: d.email, role: d.role });
});
app.post('/api/login', limiter, (req, res) => {
  const d = parse(cred, req, res); if (!d) return; const u = db.prepare('SELECT * FROM users WHERE email=?').get(d.email);
  if (!u || !bcrypt.compareSync(d.password, u.hash)) return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
  setToken(res, u); res.json({ email: u.email, role: u.role });
});
app.post('/api/logout', (_q, res) => res.clearCookie('token').json({ ok: true }));
app.get('/api/me', auth(), (req, res) => res.json(req.user));

// ---- Público
app.get('/api/places', (req, res) => {
  const biz = db.prepare('SELECT id,name,category,district,description,dish,price,hours,address,whatsapp,promo,lat,lng FROM businesses WHERE approved=1 AND active=1 AND lat IS NOT NULL').all();
  res.json({ places: db.prepare('SELECT * FROM places').all(), businesses: biz });
});
app.get('/api/businesses', (_q, res) => res.json(db.prepare('SELECT id,name,category,district,description,dish,price,hours,address,whatsapp,promo,lat,lng FROM businesses WHERE approved=1 AND active=1').all()));
app.post('/api/businesses/:id/view', (req, res) => { db.prepare('UPDATE businesses SET views=views+1 WHERE id=? AND approved=1').run(req.params.id); res.json({ ok: true }); });
app.get('/api/jobs', (_q, res) => res.json(db.prepare("SELECT * FROM jobs WHERE active=1 AND deadline>=date('now')").all()));
app.post('/api/jobs/:id/apply', optAuth, limiter, (req, res) => {
  const d = parse(z.object({ name: z.string().min(2).max(100), contact: z.string().min(5).max(120), message: z.string().max(1000).optional() }), req, res); if (!d) return;
  if (!db.prepare('SELECT 1 FROM jobs WHERE id=? AND active=1').get(req.params.id)) return res.status(404).json({ error: 'Vacante no disponible' });
  try { db.prepare('INSERT INTO applications(job_id,user_id,name,contact,message,created) VALUES(?,?,?,?,?,?)').run(req.params.id, req.user?.id ?? null, d.name, d.contact, d.message ?? '', new Date().toISOString()); }
  catch { return res.status(409).json({ error: 'Ya postulaste a esta vacante' }); } res.status(201).json({ ok: true });
});

// ---- Contáctanos → Odoo (con protección contra duplicados)
const base = { name: z.string().min(2).max(120), district: z.string().min(2).max(60), phone: z.string().min(6).max(30), email: z.string().email(), consent: z.literal(true) };
const contactSchema = z.discriminatedUnion('reason', [
  z.object({ ...base, reason: z.literal('afiliacion'), extra: z.object({ businessName: z.string().min(2), category: z.string(), description: z.string().min(5), hours: z.string() }) }),
  z.object({ ...base, reason: z.literal('empleo'), extra: z.object({ title: z.string().min(2), schedule: z.string(), requirements: z.string().min(3), availability: z.string(), applyVia: z.string() }) }),
  z.object({ ...base, reason: z.literal('sugerencia'), extra: z.object({ related: z.string().min(2), detail: z.string().min(5), improvement: z.string().min(3) }) })]);
const TAG = { afiliacion: 'Afiliación', empleo: 'Empleo', sugerencia: 'Sugerencia' };
app.post('/api/contact', limiter, async (req, res) => {
  const d = parse(contactSchema, req, res); if (!d) return;
  const sig = crypto.createHash('sha256').update(JSON.stringify([d.reason, d.email, d.extra])).digest('hex');
  if (db.prepare('SELECT 1 FROM contacts WHERE sig=?').get(sig)) return res.status(409).json({ error: 'Esta solicitud ya fue enviada' });
  const created = new Date().toISOString(); let odoo = { demo: true, id: null };
  try { odoo = await sendToOdoo({ tag: TAG[d.reason], name: d.name, email: d.email, phone: d.phone, district: d.district, extra: d.extra, created }); }
  catch (e) { console.error('Odoo:', e.message); return res.status(502).json({ error: 'No se pudo registrar en Odoo. Intenta más tarde.' }); }
  db.prepare('INSERT INTO contacts(sig,tag,name,district,phone,email,extra,created,odoo_id,odoo_demo) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(sig, TAG[d.reason], d.name, d.district, d.phone, d.email, JSON.stringify(d.extra), created, odoo.id, odoo.demo ? 1 : 0);
  res.status(201).json({ ok: true, tag: TAG[d.reason], estado: 'Nuevo / Por revisar', odoo: odoo.demo ? 'demostración' : 'registrado' });
});

// ---- Propietario (solo sus propios recursos)
const bizSchema = z.object({ name: z.string().min(2).max(120), category: z.string(), district: z.string(), description: z.string().max(800), dish: z.string().max(200).optional(),
  price: z.string().max(40).optional(), hours: z.string().max(100).optional(), address: z.string().max(200).optional(), whatsapp: z.string().regex(/^\d{8,15}$/).optional(),
  promo: z.string().max(200).optional(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(), active: z.boolean().optional() });
const owner = auth(['propietario', 'admin']);
app.get('/api/my/businesses', owner, (req, res) => res.json(db.prepare('SELECT * FROM businesses WHERE owner_id=?').all(req.user.id)));
app.post('/api/my/businesses', owner, (req, res) => { const d = parse(bizSchema, req, res); if (!d) return;
  const id = db.prepare('INSERT INTO businesses(owner_id,name,category,district,description,dish,price,hours,address,whatsapp,promo,lat,lng) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(req.user.id, d.name, d.category, d.district, d.description, d.dish ?? '', d.price ?? '', d.hours ?? '', d.address ?? '', d.whatsapp ?? '', d.promo ?? '', d.lat ?? null, d.lng ?? null).lastInsertRowid;
  res.status(201).json({ id, estado: 'Pendiente de aprobación' }); });
app.put('/api/my/businesses/:id', owner, (req, res) => { const d = parse(bizSchema.partial(), req, res); if (!d) return;
  const b = db.prepare('SELECT * FROM businesses WHERE id=? AND owner_id=?').get(req.params.id, req.user.id); if (!b) return res.status(404).json({ error: 'No encontrado' });
  const m = { ...b, ...d, active: d.active === undefined ? b.active : +d.active };
  db.prepare('UPDATE businesses SET name=?,category=?,district=?,description=?,dish=?,price=?,hours=?,address=?,whatsapp=?,promo=?,lat=?,lng=?,active=? WHERE id=?')
    .run(m.name, m.category, m.district, m.description, m.dish, m.price, m.hours, m.address, m.whatsapp, m.promo, m.lat, m.lng, m.active, b.id); res.json({ ok: true }); });
const jobSchema = z.object({ title: z.string().min(2), company: z.string().min(2), district: z.string(), description: z.string().max(1000), requirements: z.string().max(1000),
  schedule: z.string(), deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), contact: z.string().max(150) });
app.get('/api/my/jobs', owner, (req, res) => res.json(db.prepare('SELECT * FROM jobs WHERE owner_id=?').all(req.user.id).map(j => ({ ...j, applications: db.prepare('SELECT name,contact,message,created FROM applications WHERE job_id=?').all(j.id) }))));
app.post('/api/my/jobs', owner, (req, res) => { const d = parse(jobSchema, req, res); if (!d) return;
  const id = db.prepare('INSERT INTO jobs(owner_id,title,company,district,description,requirements,schedule,published,deadline,contact) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(req.user.id, d.title, d.company, d.district, d.description, d.requirements, d.schedule, new Date().toISOString().slice(0, 10), d.deadline, d.contact).lastInsertRowid; res.status(201).json({ id }); });
app.patch('/api/my/jobs/:id', owner, (req, res) => { const r = db.prepare('UPDATE jobs SET active=? WHERE id=? AND owner_id=?').run(+!!req.body.active, req.params.id, req.user.id); res.status(r.changes ? 200 : 404).json({ ok: !!r.changes }); });

// ---- Administrador
const adm = auth(['admin']);
app.get('/api/admin/stats', adm, (_q, res) => { const n = (q) => db.prepare(q).get().n; res.json({
  negocios: n('SELECT COUNT(*) n FROM businesses'), pendientes: n('SELECT COUNT(*) n FROM businesses WHERE approved=0'), empleos: n('SELECT COUNT(*) n FROM jobs'),
  postulaciones: n('SELECT COUNT(*) n FROM applications'), sitios: n("SELECT COUNT(*) n FROM places WHERE kind='sitio'"), rutas: n("SELECT COUNT(*) n FROM places WHERE kind='ruta'"),
  solicitudes: n('SELECT COUNT(*) n FROM contacts'), sugerenciasPendientes: n("SELECT COUNT(*) n FROM contacts WHERE tag='Sugerencia' AND stage='Nuevo / Por revisar'") }); });
app.get('/api/admin/pending', adm, (_q, res) => res.json(db.prepare('SELECT * FROM businesses WHERE approved=0').all()));
app.post('/api/admin/businesses/:id/approve', adm, (req, res) => { db.prepare('UPDATE businesses SET approved=1 WHERE id=?').run(req.params.id); res.json({ ok: true }); });
app.get('/api/admin/contacts', adm, (_q, res) => res.json(db.prepare('SELECT * FROM contacts ORDER BY created DESC').all()));

app.get('/health', (_q, res) => { db.prepare('SELECT 1').get(); res.json({ ok: true }); });
app.use((_q, res) => res.status(404).json({ error: 'No encontrado' }));
app.listen(process.env.PORT || 3000, () => console.log(`RutasIca en puerto ${process.env.PORT || 3000} · Odoo: ${odooConfigured ? 'REAL' : 'DEMOSTRACIÓN'}`));
