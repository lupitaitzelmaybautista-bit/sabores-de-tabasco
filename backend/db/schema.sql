-- ============================================================================
-- SABORES DE TABASCO · Esquema de la base de datos (SQLite)
-- Es la fuente única de verdad: el servidor lo ejecuta al arrancar (todo es
-- "IF NOT EXISTS", así que es seguro correrlo muchas veces).
-- Dinero: SIEMPRE en centavos enteros (ej. $30.00 = 3000) para evitar errores de redondeo.
-- Versión para XAMPP (MySQL) y explicación de las tablas: base_de_datos/LEEME.md
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL DEFAULT '',
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  rol TEXT NOT NULL DEFAULT 'cliente' CHECK (rol IN ('cliente','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  imagen TEXT NOT NULL,
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),
  activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id),
  cambio INTEGER NOT NULL,
  stock_resultante INTEGER NOT NULL,
  motivo TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL, nombre TEXT NOT NULL, apellidos TEXT NOT NULL, telefono TEXT NOT NULL,
  entrega TEXT NOT NULL, direccion TEXT NOT NULL, referencia TEXT NOT NULL DEFAULT '',
  cp TEXT NOT NULL, ciudad TEXT NOT NULL, estado TEXT NOT NULL, nota TEXT NOT NULL DEFAULT '',
  subtotal_cents INTEGER NOT NULL, envio_cents INTEGER NOT NULL, iva_cents INTEGER NOT NULL DEFAULT 0, total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente',
  stripe_session_id TEXT UNIQUE, stripe_payment_intent TEXT,
  metodo TEXT NOT NULL DEFAULT 'tarjeta',   -- tarjeta (Stripe) | paypal | mercadopago
  pago_ref TEXT,                            -- id del pedido/preferencia en PayPal o Mercado Pago
  pago_id TEXT,                             -- id del pago confirmado (captura de PayPal / pago de Mercado Pago)
  created_at TEXT NOT NULL DEFAULT (datetime('now')), paid_at TEXT
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL, nombre TEXT NOT NULL, qty INTEGER NOT NULL, unit_cents INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT (datetime('now'))
);
