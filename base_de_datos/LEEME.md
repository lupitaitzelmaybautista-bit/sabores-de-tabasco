# Base de datos de Sabores de Tabasco para XAMPP

Archivo: **`sabores_de_tabasco.sql`** (MariaDB/MySQL, el motor de XAMPP). Crea la base `sabores_de_tabasco` con 7 tablas y tus 13 dulces. Lo probé en MariaDB 10.11 (la familia de XAMPP): se importa sin errores, se puede importar dos veces sin duplicar nada y rechaza datos inválidos.

## Cómo importarla
1. Abre el **Panel de XAMPP** y presiona **Start** en *Apache* y en *MySQL*.
2. Entra a **http://localhost/phpmyadmin**.
3. Arriba, pestaña **Importar** → *Seleccionar archivo* → elige `sabores_de_tabasco.sql` → baja y presiona **Importar**.
4. A la izquierda debe aparecer la base `sabores_de_tabasco` con sus tablas. En `products` verás los 13 dulces.

Si tu archivo es más grande que el límite de phpMyAdmin (este no lo es), usa la pestaña **SQL** y pega el contenido.

## Las tablas
| Tabla | Qué guarda |
|---|---|
| `users` | Clientes y administradores (correo, nombre, rol). La contraseña se guarda **cifrada** (hash Argon2id), nunca en texto. |
| `sessions` | Sesiones abiertas (solo el hash del token) y cuándo vencen. |
| `products` | Los dulces: nombre, imagen, existencias (`stock`) y si están visibles (`activo`). `stock` vacío = sin control de inventario; `0` = agotado. |
| `inventory_movements` | Historial de inventario: qué cambió, cuánto quedó, el motivo y quién lo hizo. |
| `orders` | Pedidos: datos del cliente y de entrega, subtotal, envío, IVA, total, estado y método de pago. |
| `order_items` | Los dulces de cada pedido, con el precio del momento de la compra. |
| `webhook_events` | Avisos de pago ya procesados, para no contar dos veces el mismo pago. |

**Dinero:** todo está en **centavos** (`22040` = $220.40), así no hay errores de redondeo. Para verlo en pesos: `total_cents / 100`.

**Estados de un pedido** (`orders.status`): `pendiente` (esperando pago), `pagado`, `fallido`, `expirado`, `revisar` (el monto no coincidió; revísalo a mano) y `error`.

**Relaciones:** si borras un usuario, sus sesiones se borran y sus pedidos **se conservan** (quedan sin usuario). Si borras un pedido, se borran sus renglones. Un dulce con historial de inventario no se puede borrar (se oculta con `activo = 0`).

## Consultas útiles (pestaña SQL de phpMyAdmin)
```sql
-- Ventas pagadas por día
SELECT DATE(paid_at) AS dia, COUNT(*) AS pedidos, SUM(total_cents)/100 AS pesos
FROM orders WHERE status='pagado' GROUP BY DATE(paid_at) ORDER BY dia DESC;

-- Dulces más vendidos
SELECT i.nombre, SUM(i.qty) AS vendidos
FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status='pagado'
GROUP BY i.nombre ORDER BY vendidos DESC;

-- Pedidos que necesitan atención
SELECT id, created_at, email, total_cents/100 AS total FROM orders WHERE status='revisar';

-- Dulces con pocas existencias
SELECT nombre, stock FROM products WHERE stock IS NOT NULL AND stock <= 5 ORDER BY stock;
```

## Conexión con el sitio
El backend de `backend/` ahora se conecta directamente a esta base MySQL/MariaDB. Importa primero `sabores_de_tabasco.sql` desde phpMyAdmin y deja MySQL iniciado en XAMPP. Después ejecuta `INICIAR-SITIO.bat`; el sitio usa `sabores_de_tabasco` para cuentas, sesiones, productos, pedidos e inventario.

La conexión predeterminada está en `backend/.env`: host `127.0.0.1`, puerto `3306`, base `sabores_de_tabasco`, usuario `root` y contraseña vacía. Si tu XAMPP usa otra contraseña o puerto, actualiza esos valores. Los datos antiguos que se hayan guardado en SQLite no se copian automáticamente a MySQL.

## Seguridad
- Esta base contiene datos de clientes. En XAMPP el usuario `root` viene **sin contraseña**: ponle una (phpMyAdmin → *Cuentas de usuario*) y no abras el puerto 3306 a internet.
- Haz respaldos: phpMyAdmin → *Exportar* → *Rápido* → SQL.
- Para producción usa un usuario de MySQL con permisos solo sobre esta base, no `root`.


