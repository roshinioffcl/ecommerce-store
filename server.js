import express from 'express';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'node:fs';

const { DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, PORT = 3000 } = process.env;
if (!JWT_SECRET) throw new Error('Set JWT_SECRET in .env');
const db = new pg.Pool({ connectionString: DATABASE_URL });
await db.query(readFileSync('schema.sql', 'utf8'));
if (ADMIN_EMAIL && ADMIN_PASSWORD)
  await db.query(`INSERT INTO users(email,password_hash,role) VALUES($1,$2,'admin') ON CONFLICT DO NOTHING`,
    [ADMIN_EMAIL.toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 12)]);

const app = express();
app.use(express.json(), express.static('public'));
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const auth = role => (req, res, next) => {
  try { req.user = jwt.verify(req.headers.authorization?.split(' ')[1], JWT_SECRET); }
  catch { fail(401, 'Please log in'); }
  if (role && req.user.role !== role) fail(403, 'Admins only');
  next();
};
const session = u => ({ role: u.role, email: u.email,
  token: jwt.sign({ id: u.id, role: u.role }, JWT_SECRET, { expiresIn: '8h' }) });

app.post('/api/register', async (req, res) => {
  const { email, password } = req.body || {};
  if (!/^\S+@\S+\.\S+$/.test(email) || typeof password !== 'string' || password.length < 8)
    fail(400, 'Enter a valid email and a password of 8+ characters');
  const { rows } = await db.query(
    'INSERT INTO users(email,password_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING *',
    [email.toLowerCase(), await bcrypt.hash(password, 12)]);
  if (!rows[0]) fail(409, 'That email is already registered');
  res.status(201).json(session(rows[0]));
});
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  const u = (await db.query('SELECT * FROM users WHERE email=$1', [String(email).toLowerCase()])).rows[0];
  if (!u || !await bcrypt.compare(String(password), u.password_hash)) fail(401, 'Wrong email or password');
  res.json(session(u));
});

app.get('/api/products', async (req, res) =>
  res.json((await db.query('SELECT * FROM products WHERE active ORDER BY id')).rows));
function productValues(b = {}) {
  const { name, description = '', price_cents, stock } = b;
  if (!name?.trim() || ![price_cents, stock].every(n => Number.isInteger(n) && n >= 0 && n < 2e9))
    fail(400, 'Name, price and stock are required');
  return [name.trim(), String(description), price_cents, stock];
}
app.post('/api/products', auth('admin'), async (req, res) =>
  res.status(201).json((await db.query(
    'INSERT INTO products(name,description,price_cents,stock) VALUES($1,$2,$3,$4) RETURNING *',
    productValues(req.body))).rows[0]));
app.put('/api/products/:id', auth('admin'), async (req, res) => {
  const { rows } = await db.query(
    'UPDATE products SET name=$1,description=$2,price_cents=$3,stock=$4 WHERE id=$5 AND active RETURNING *',
    [...productValues(req.body), req.params.id]);
  rows[0] ? res.json(rows[0]) : fail(404, 'Product not found');
});
app.delete('/api/products/:id', auth('admin'), async (req, res) => {
  await db.query('UPDATE products SET active=FALSE WHERE id=$1', [req.params.id]);
  res.sendStatus(204);
});

async function transaction(work) {
  const c = await db.connect();
  try { await c.query('BEGIN'); const out = await work(c); await c.query('COMMIT'); return out; }
  catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { c.release(); }
}
// Prices and stock come from the database, never from the browser.
app.post('/api/orders', auth(), async (req, res) => {
  const { items, address } = req.body || {};
  if (!address?.trim() || !Array.isArray(items) || !items.length ||
      !items.every(i => Number.isInteger(i?.id) && Number.isInteger(i.quantity) && i.quantity > 0 && i.quantity <= 100))
    fail(400, 'Add items (up to 100 of each) and a delivery address');
  const id = await transaction(async c => {
    const order = (await c.query('INSERT INTO orders(user_id,address) VALUES($1,$2) RETURNING id',
      [req.user.id, address.trim()])).rows[0].id;
    let total = 0;
    for (const item of [...items].sort((a, b) => a.id - b.id)) {
      const p = (await c.query(
        'UPDATE products SET stock=stock-$1 WHERE id=$2 AND active AND stock>=$1 RETURNING price_cents',
        [item.quantity, item.id])).rows[0];
      if (!p) fail(409, 'An item is out of stock or unavailable');
      await c.query('INSERT INTO order_items VALUES($1,$2,$3,$4)', [order, item.id, item.quantity, p.price_cents]);
      total += p.price_cents * item.quantity;
    }
    await c.query('UPDATE orders SET total_cents=$1 WHERE id=$2', [total, order]);
    return order;
  });
  res.status(201).json({ id });
});
app.get('/api/orders', auth(), async (req, res) => {
  const admin = req.user.role === 'admin';
  const { rows } = await db.query(
    `SELECT o.*, u.email, string_agg(p.name || ' × ' || i.quantity, ', ') AS items
     FROM orders o JOIN users u ON u.id=o.user_id
     JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
     ${admin ? '' : 'WHERE o.user_id=$1'} GROUP BY o.id,u.email ORDER BY o.id DESC`,
    admin ? [] : [req.user.id]);
  res.json(rows);
});
app.patch('/api/orders/:id', auth('admin'), async (req, res) => {
  const { status } = req.body || {};
  const from = { shipped: 'pending', delivered: 'shipped', cancelled: 'pending' }[status];
  if (!from) fail(400, 'Invalid status');
  await transaction(async c => {
    const r = await c.query('UPDATE orders SET status=$1 WHERE id=$2 AND status=$3',
      [status, req.params.id, from]);
    if (!r.rowCount) fail(409, `Only ${from} orders can be marked ${status}`);
    if (status === 'cancelled') await c.query(
      'UPDATE products p SET stock=p.stock+i.quantity FROM order_items i WHERE i.product_id=p.id AND i.order_id=$1',
      [req.params.id]);
  });
  res.sendStatus(204);
});

app.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
});
app.listen(PORT, () => console.log(`Store running at http://localhost:${PORT}`));
