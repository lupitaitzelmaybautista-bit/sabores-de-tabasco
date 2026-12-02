-- ============================================================================
-- SABORES DE TABASCO · Base de datos para XAMPP (MariaDB / MySQL)
-- Cómo importarla: ver base_de_datos/LEEME.md (phpMyAdmin → Importar).
-- Es el mismo diseño que usa el servidor del sitio (backend/db/schema.sql, en SQLite).
-- Dinero: SIEMPRE en centavos enteros ($30.00 = 3000) para evitar errores de redondeo.
-- Seguro de ejecutar varias veces: NO borra datos que ya existan.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS sabores_de_tabasco
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE sabores_de_tabasco;

SET NAMES utf8mb4;

-- Usuarios: clientes y administradores. Nunca se guarda la contraseña, solo su hash (Argon2id).
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email         VARCHAR(254) NOT NULL,
  nombre        VARCHAR(100) NOT NULL DEFAULT '',
  password_hash VARCHAR(255) NULL,                      -- NULL si solo entra con Google
  google_sub    VARCHAR(64)  NULL,                      -- id de la cuenta de Google
  rol           ENUM('cliente','admin') NOT NULL DEFAULT 'cliente',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),                    -- el cotejo utf8mb4_unicode_ci no distingue mayúsculas
  UNIQUE KEY uq_users_google (google_sub)
) ENGINE=InnoDB;

-- Sesiones: solo se guarda el hash del token (el token real vive en la cookie del cliente).
CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  expires_at BIGINT NOT NULL,                           -- milisegundos desde 1970
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token_hash),
  KEY ix_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Dulces. stock NULL = sin control de inventario (siempre disponible); 0 = agotado.
CREATE TABLE IF NOT EXISTS products (
  id     VARCHAR(60)  NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  imagen VARCHAR(200) NOT NULL,
  stock  INT UNSIGNED NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  descripcion TEXT NULL,
  orden  INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

-- Historial de cambios de inventario (ventas, ajustes del administrador).
CREATE TABLE IF NOT EXISTS inventory_movements (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id       VARCHAR(60) NOT NULL,
  cambio           INT NOT NULL,
  stock_resultante INT NOT NULL,
  motivo           VARCHAR(200) NOT NULL DEFAULT '',
  user_id          INT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_mov_product (product_id),
  CONSTRAINT fk_mov_product FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_mov_user    FOREIGN KEY (user_id)    REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Pedidos. status: pendiente | pagado | fallido | expirado | revisar | error
-- metodo: tarjeta (Stripe) | paypal | mercadopago
CREATE TABLE IF NOT EXISTS orders (
  id                    CHAR(36) NOT NULL,              -- UUID
  user_id               INT UNSIGNED NULL,
  email                 VARCHAR(254) NOT NULL,
  nombre                VARCHAR(80)  NOT NULL,
  apellidos             VARCHAR(80)  NOT NULL,
  telefono              VARCHAR(10)  NOT NULL,
  entrega               ENUM('domicilio','paqueteria') NOT NULL,
  direccion             VARCHAR(200) NOT NULL,
  referencia            VARCHAR(200) NOT NULL DEFAULT '',
  cp                    CHAR(5)      NOT NULL,
  ciudad                VARCHAR(100) NOT NULL,
  estado                VARCHAR(100) NOT NULL,
  nota                  VARCHAR(300) NOT NULL DEFAULT '',
  subtotal_cents        INT UNSIGNED NOT NULL,
  envio_cents           INT UNSIGNED NOT NULL,
  iva_cents             INT UNSIGNED NOT NULL DEFAULT 0,
  total_cents           INT UNSIGNED NOT NULL,
  status                VARCHAR(20)  NOT NULL DEFAULT 'pendiente',
  metodo                VARCHAR(20)  NOT NULL DEFAULT 'tarjeta',
  stripe_session_id     VARCHAR(255) NULL,
  stripe_payment_intent VARCHAR(255) NULL,
  pago_ref              VARCHAR(255) NULL,              -- id del pedido/preferencia en PayPal o Mercado Pago
  pago_id               VARCHAR(255) NULL,              -- id del pago confirmado
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at               DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_orders_stripe (stripe_session_id),
  UNIQUE KEY uq_orders_pago_ref (metodo, pago_ref),
  KEY ix_orders_user (user_id),
  KEY ix_orders_status (status),
  KEY ix_orders_created (created_at),
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Renglones de cada pedido. Guarda el nombre y el precio del momento de la compra.
CREATE TABLE IF NOT EXISTS order_items (
  order_id   CHAR(36) NOT NULL,
  product_id VARCHAR(60) NOT NULL,
  nombre     VARCHAR(150) NOT NULL,
  qty        INT UNSIGNED NOT NULL,
  unit_cents INT UNSIGNED NOT NULL,
  KEY ix_items_order (order_id),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Eventos de webhook ya procesados (evita procesar dos veces el mismo aviso de pago).
CREATE TABLE IF NOT EXISTS webhook_events (
  id          VARCHAR(100) NOT NULL,
  type        VARCHAR(100) NOT NULL,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

-- Los 13 dulces de tu catálogo, cada uno con 500 existencias iniciales.
INSERT IGNORE INTO products (id, nombre, imagen, stock) VALUES
  ('coco-negro', 'Dulce de coco negro', 'img/coco-negro.jpg', 500),
  ('coco-blanco', 'Dulce de coco blanco', 'img/coco-blanco.jpg', 500),
  ('cocoyol', 'Dulce de cocoyol', 'img/cocoyol.jpg', 500),
  ('melcocha', 'Dulce de melcocha', 'img/melcocha.jpg', 500),
  ('limon-chichita', 'Dulce de limón chichita', 'img/limon-chichita.jpg', 500),
  ('leche', 'Dulce de leche', 'img/leche.jpg', 500),
  ('limon-real-seco', 'Dulce de limón real seco (azucarado)', 'img/limon-real-seco.jpg', 500),
  ('limon-real-miel', 'Dulce de limón real con miel', 'img/limon-real-miel.jpg', 500),
  ('surtidos', 'Dulces surtidos', 'img/surtidos.jpg', 500),
  ('papaya-grande', 'Dulce de papaya grande', 'img/papaya-grande.jpg', 500),
  ('nance', 'Dulce de nance', 'img/nance.jpg', 500),
  ('papaya-oreja-de-mico', 'Dulce de papaya oreja de mico', 'img/papaya-oreja-de-mico.jpg', 500),
  ('calabaza', 'Dulce de calabaza', 'img/calabaza.jpg', 500);
