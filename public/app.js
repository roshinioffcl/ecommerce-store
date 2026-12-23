const $ = s => document.querySelector(s);
let user = JSON.parse(localStorage.user || 'null'), cart = JSON.parse(localStorage.cart || '{}'), products = [];
const money = c => '$' + (c / 100).toFixed(2);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const say = t => $('#msg').textContent = t;
const save = () => { localStorage.cart = JSON.stringify(cart); localStorage.user = JSON.stringify(user); };

async function api(path, method = 'GET', body) {
  const r = await fetch('/api/' + path, { method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(user && { Authorization: 'Bearer ' + user.token }) } });
  const data = r.status === 204 ? null : await r.json();
  if (r.status === 401 && user) { user = null; save(); nav(); }
  if (!r.ok) throw new Error(data.error);
  return data;
}
function button(label, fn) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = async () => { say(''); try { await fn(); } catch (e) { say(e.message); } };
  return b;
}
function row(html, ...controls) {
  const d = document.createElement('div');
  d.className = 'row'; d.innerHTML = `<div>${html}</div>`;
  d.append(...controls); $('#main').append(d);
}
function nav() {
  $('#nav').replaceChildren(button('Shop', shop), button('Cart', showCart),
    ...(user ? [button('Orders', orders), ...(user.role === 'admin' ? [button('Manage products', manage)] : []),
      button('Log out', () => { user = null; cart = {}; save(); nav(); return shop(); })]
      : [button('Log in', login)]));
}
async function shop() {
  products = await api('products');
  $('#main').replaceChildren();
  if (!products.length) say('No products yet. Log in as admin to add some.');
  for (const p of products) {
    const b = button(p.stock ? 'Add to cart' : 'Sold out', () => {
      cart[p.id] = Math.min((cart[p.id] || 0) + 1, p.stock, 100); save(); say(`${p.name}: ${cart[p.id]} in cart`);
    });
    b.disabled = !p.stock;
    row(`<b>${esc(p.name)}</b><br>${esc(p.description)}<br><span class="price">${money(p.price_cents)}</span> ${p.stock} left`, b);
  }
}
async function showCart() {
  products = await api('products');
  $('#main').replaceChildren();
  let total = 0;
  for (const [id, q] of Object.entries(cart)) {
    const p = products.find(p => p.id == id);
    if (!p) { delete cart[id]; continue; }
    total += p.price_cents * q;
    row(`${esc(p.name)} × ${q}: ${money(p.price_cents * q)}`,
      button('Remove', () => { delete cart[id]; save(); return showCart(); }));
  }
  save();
  if (!total && !Object.keys(cart).length) return row('Your cart is empty.', button('Browse products', shop));
  const address = Object.assign(document.createElement('input'), { placeholder: 'Delivery address' });
  row(`<b>Total ${money(total)}</b> (cash on delivery)`, address, button('Place order', async () => {
    if (!user) return login();
    await api('orders', 'POST', { address: address.value,
      items: Object.entries(cart).map(([id, quantity]) => ({ id: +id, quantity })) });
    cart = {}; save(); await orders(); say('Order placed');
  }));
}
async function orders() {
  const list = await api('orders');
  $('#main').replaceChildren();
  if (!list.length) row('No orders yet.');
  for (const o of list) {
    const next = user.role !== 'admin' ? [] : { pending: ['shipped', 'cancelled'], shipped: ['delivered'] }[o.status] || [];
    row(`<b>Order #${o.id}: ${o.status}</b><br>${esc(o.items)}<br>${money(o.total_cents)}, ${esc(o.address)}<br>${esc(o.email)}`,
      ...next.map(status => button('Mark ' + status, async () => { await api('orders/' + o.id, 'PATCH', { status }); await orders(); })));
  }
}
function form(fields, label, fn) {
  const inputs = fields.map(([placeholder, value = '', type = 'text']) =>
    Object.assign(document.createElement('input'), { placeholder, value, type, ariaLabel: placeholder }));
  row('', ...inputs, button(label, () => fn(inputs.map(i => i.value))));
}
async function manage() {
  products = await api('products');
  $('#main').replaceChildren();
  for (const p of [{}, ...products]) {
    form([['Name', p.name], ['Description', p.description], ['Price', p.id ? p.price_cents / 100 : '', 'number'], ['Stock', p.stock, 'number']],
      p.id ? 'Save' : 'Add product', async ([name, description, price, stock]) => {
        if (price === '' || stock === '') throw new Error('Enter a price and stock');
        await api(p.id ? 'products/' + p.id : 'products', p.id ? 'PUT' : 'POST',
          { name, description, price_cents: Math.round(price * 100), stock: +stock });
        await manage(); say('Product saved');
      });
    if (p.id) $('#main').lastChild.append(button('Delete', async () => { await api('products/' + p.id, 'DELETE'); await manage(); }));
  }
}
function login() {
  $('#main').replaceChildren();
  const go = path => async ([email, password]) => {
    user = await api(path, 'POST', { email, password }); save(); nav(); await shop();
  };
  form([['Email', '', 'email'], ['Password', '', 'password']], 'Log in', go('login'));
  row('New here? Create an account.');
  form([['Email', '', 'email'], ['Password (8+ characters)', '', 'password']], 'Register', go('register'));
}
nav(); shop().catch(e => say(e.message));
