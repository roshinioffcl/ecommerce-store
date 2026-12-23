CREATE TABLE IF NOT EXISTS users(
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')));
CREATE TABLE IF NOT EXISTS products(
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  price_cents INT NOT NULL CHECK (price_cents>=0), stock INT NOT NULL CHECK (stock>=0),
  active BOOLEAN NOT NULL DEFAULT TRUE);
CREATE TABLE IF NOT EXISTS orders(
  id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id),
  address TEXT NOT NULL, total_cents BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','shipped','delivered','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS order_items(
  order_id INT REFERENCES orders(id), product_id INT REFERENCES products(id),
  quantity INT NOT NULL CHECK (quantity>0), price_cents INT NOT NULL,
  PRIMARY KEY(order_id,product_id));
