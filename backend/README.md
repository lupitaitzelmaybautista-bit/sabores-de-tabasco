# Sabores de Tabasco · Backend

Servidor Node.js + Express que **entrega tu sitio y la API juntos** y guarda cuentas, pedidos e inventario en MySQL/MariaDB de XAMPP.
Incluye cuentas, sesiones seguras, pagos con tarjeta por Stripe Checkout, inventario y panel de administración.

## Qué hace
- **Cuentas:** registro e inicio de sesión. Contraseñas con Argon2id; la sesión va en una cookie `HttpOnly` (nunca en `localStorage`). Opción "Continuar con Google" verificada en el servidor.
- **Pagos:** el servidor calcula el precio. El navegador solo manda *qué dulces y cuántos*; los precios que mande se ignoran.
  - Menudeo $30 por dulce; desde 20 dulces en total, $15 por dulce a **todo** el pedido (envío gratis).
  - Envío de $100 en menudeo. IVA del 16 % que se **suma** sobre productos + envío.
  - Un pedido pasa a "pagado" **solo** por un webhook de Stripe con firma verificada y el monto exacto.
- **Administración** (`admin.html`): crear/eliminar usuarios y cambiar su rol, inventario (fijar, sumar/restar, ocultar un dulce) y ver pedidos.
- **WhatsApp:** el botón de pedido por WhatsApp sigue funcionando igual.

## Forma fácil
Windows: doble clic en **`INICIAR-SITIO.bat`** (en la carpeta del sitio). Mac/Linux: `./iniciar-sitio.sh`. Instala lo necesario la primera vez, te pide crear el administrador, enciende el servidor y abre el sitio. Deja esa ventana abierta mientras lo uses.

**No pongas el sitio en `htdocs` de XAMPP:** el backend Node.js entrega el sitio en `http://localhost:3000`; XAMPP aporta MySQL y phpMyAdmin. Antes de iniciarlo, importa `base_de_datos/sabores_de_tabasco.sql` en phpMyAdmin y confirma que MySQL esté encendido.

## Instalación manual (una sola vez)
Necesitas [Node.js 22.13 o más nuevo](https://nodejs.org), además de XAMPP con MySQL iniciado. En phpMyAdmin importa `base_de_datos/sabores_de_tabasco.sql`. La conexión predeterminada está en `backend/.env` (`127.0.0.1`, puerto `3306`, base `sabores_de_tabasco`, usuario `root`, contraseña vacía); cambia esos valores si tu XAMPP usa otros.

```bash
cd sitio-html-css/backend
npm install
cp .env.example .env          # en Windows (CMD): copy .env.example .env
npm run crear-admin           # te pide correo, nombre y contraseña del primer administrador
npm start
```
Abre **http://localhost:3000** (no abras los `.html` con doble clic: sin el servidor no hay cuentas ni pagos).
Si `npm install` falla en Windows con errores de compilación, instala las "Herramientas de compilación de Visual Studio" o usa una versión LTS de Node.

El correo del administrador debe usar solo letras sin acentos ni ñ (ej. `dueno@gmail.com`).

## Variables de entorno (`.env`)
Ver `.env.example`. **`.env` nunca se sube a un repositorio ni se comparte.**

| Variable | Para qué |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión del backend con MySQL/MariaDB de XAMPP |
| `MYSQLDUMP_PATH` | Ruta a `mysqldump.exe` si XAMPP no está instalado en `C:\xampp` |
| `BASE_URL` | Dirección pública del sitio (con `https://` en producción) |
| `FRONTEND_ORIGIN` | Solo si el sitio está en otro dominio que la API (CORS) |
| `TRUST_PROXY` | `1` si estás detrás de un proxy (Render, Railway, Nginx) |
| `PRECIO_MENUDEO_MXN`, `PRECIO_MAYOREO_MXN`, `MAYOREO_DESDE`, `ENVIO_MENUDEO_MXN`, `IVA_PORCENTAJE` | Precios, envío e IVA. **Si los cambias aquí, cámbialos también en `js/config.js`** (solo se usan para mostrar) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Pago con tarjeta |
| `PAYPAL_ENV`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | PayPal |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` | Mercado Pago |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Inicio con Google |

Sin las claves de Stripe o de Google el sitio funciona igual, pero esas dos opciones avisan que no están configuradas. **No fingen ningún cobro ni inicio de sesión.**

## Probar el pago con tarjeta (modo de prueba)
1. Crea una cuenta en [stripe.com](https://stripe.com) (gratis) y deja activado el **modo de prueba**.
2. Panel → Developers → API keys → copia la *Secret key* (`sk_test_…`) a `STRIPE_SECRET_KEY`.
3. Instala la [Stripe CLI](https://stripe.com/docs/stripe-cli) y ejecuta en otra terminal:
   `stripe listen --forward-to localhost:3000/api/webhooks/stripe`
   Copia el `whsec_…` que muestra a `STRIPE_WEBHOOK_SECRET` y reinicia el servidor.
4. En el sitio agrega dulces → Finalizar pedido → llena los datos → **Pagar con tarjeta**.
5. En la página de Stripe usa la tarjeta de prueba `4242 4242 4242 4242`, cualquier fecha futura y cualquier CVC.
6. Vuelves a "¡Pago confirmado!" y el pedido aparece como *Pagado* en el panel de administración.

**Métodos de pago:** el cliente elige en `pago.html` entre tarjeta (Stripe), PayPal y Mercado Pago. La página solo deja elegir los que tienen claves en el servidor (`GET /api/metodos-pago`). En los tres casos el cliente paga en la página del proveedor, el servidor calcula el monto, y el pedido pasa a "pagado" solo cuando el servidor confirma el pago directamente con el proveedor (monto y moneda exactos). Una tarjeta de crédito o débito se acepta por su red (Visa, Mastercard, American Express), sin importar el banco o la fintech. Stripe muestra los métodos que actives en su panel; no pude confirmar cuáles ofrece para México, revísalo ahí.

## PayPal (modo de prueba)
1. [developer.paypal.com](https://developer.paypal.com) → *Apps & Credentials* → modo **Sandbox** → crea una app y copia *Client ID* y *Secret*. Lo más fácil: en la carpeta `backend` ejecuta `npm run configurar-paypal`, pega ambos datos y el programa comprueba con PayPal que sean válidos y los guarda en `.env`. (O ponlos a mano en `PAYPAL_CLIENT_ID` y `PAYPAL_CLIENT_SECRET` con `PAYPAL_ENV=sandbox`.) Mientras no estén, la opción PayPal aparece apagada en la página de pago.
2. En *Sandbox → Accounts* hay una cuenta de comprador de prueba para pagar.
3. Reinicia el servidor, elige **PayPal** en el pago, entra con la cuenta de prueba y aprueba. PayPal te regresa al sitio y **el servidor cobra la orden**; la página "Pago confirmado" aparece solo si PayPal confirma.
4. Opcional (recomendado en producción): crea un *webhook* hacia `https://TU-DOMINIO/api/webhooks/paypal` con el evento *Payment capture completed* y pon su ID en `PAYPAL_WEBHOOK_ID`. Sirve si el cliente cierra el navegador antes de volver al sitio. Necesita una dirección pública con https.
5. Para cobrar de verdad: `PAYPAL_ENV=live` con las credenciales de la pestaña *Live* (cuenta PayPal Business verificada).

## Mercado Pago (modo de prueba)
1. [mercadopago.com.mx/developers](https://www.mercadopago.com.mx/developers) → *Tus integraciones* → crea una aplicación (Checkout Pro) → *Credenciales de prueba* → copia el *Access Token* (`TEST-…`) a `MERCADOPAGO_ACCESS_TOKEN`.
2. Crea usuarios de prueba (vendedor y comprador) en el panel de Mercado Pago y paga con la cuenta compradora y las tarjetas de prueba de su documentación.
3. Reinicia el servidor y elige **Mercado Pago**. Al volver al sitio, el servidor le pregunta a Mercado Pago por el pago de ese pedido (no usa lo que diga la dirección de regreso), así que funciona aun en tu computadora.
4. Producción: *Webhooks* → dirección `https://TU-DOMINIO/api/webhooks/mercadopago`, evento *Pagos*; copia la *clave secreta* a `MERCADOPAGO_WEBHOOK_SECRET`. El servidor verifica la firma de cada aviso y luego consulta el pago a Mercado Pago. Usa las credenciales de producción (`APP_USR-…`) cuando todo funcione.
5. Mercado Pago ofrece en su página los medios que tu cuenta tenga activos (tarjetas, saldo, efectivo, etc.); eso se configura en tu cuenta, no aquí.

## Iniciar sesión con Google
1. [Google Cloud Console](https://console.cloud.google.com) → crea un proyecto → *APIs y servicios* → *Pantalla de consentimiento OAuth*.
2. *Credenciales* → Crear → *ID de cliente OAuth* tipo **Aplicación web**.
3. En *URI de redireccionamiento autorizados* pon exactamente `http://localhost:3000/api/auth/google/callback` (y, en producción, `https://TU-DOMINIO/api/auth/google/callback`).
4. Copia ID y secreto a `.env`. El secreto vive solo en el servidor.

## Si no puedes iniciar sesión
1. Enciende el servidor (`INICIAR-SITIO.bat` o `./iniciar-sitio.sh`) y **déjalo abierto**. Sin él no hay cuentas.
2. Abre el sitio en `http://localhost:3000` (no con doble clic en el .html ni desde XAMPP/Apache: ahí no existe el servidor y el inicio de sesión no puede funcionar). La página de inicio de sesión te avisa si detecta esto.
3. ¿Entras como administrador? Crea la cuenta con `npm run crear-admin` (si el correo ya existe como cliente, solo lo convierte en admin y no cambia su contraseña).
4. Si olvidaste la contraseña de un correo, bórralo desde *Administrar → Usuarios* y créalo de nuevo, o crea otro administrador con `crear-admin`.
5. Demasiados intentos fallidos bloquean unos minutos (10 por correo cada 15 min). Espera y reintenta.

## Probar la API sin el navegador
```bash
# Registro (la sesión queda en el archivo cookies.txt)
curl -c cookies.txt -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"nombre":"Ana","email":"ana@example.com","password":"claveSegura123"}' http://localhost:3000/api/auth/register
curl -b cookies.txt http://localhost:3000/api/auth/me
# Disponibilidad de dulces
curl http://localhost:3000/api/productos
# Crear un pago (necesita Stripe configurado; si no, responde 503 sin cobrar)
curl -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -d '{"items":[{"id":"nance","qty":3}],"cliente":{"correo":"ana@example.com","nombre":"Ana","apellidos":"Pérez","telefono":"9141234567","entrega":"domicilio","direccion":"Calle 1 #2","cp":"86000","ciudad":"Cunduacán","estado":"Tabasco"}}' http://localhost:3000/api/checkout
```
Las peticiones que cambian datos y llevan cookie deben mandar `Origin` igual a `BASE_URL` (defensa contra CSRF).

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `POST /api/auth/register` · `/login` · `/logout` | Público | Cuentas y sesión |
| `GET /api/auth/me` | Público | Usuario actual (o `null`) |
| `GET /api/auth/google` · `/google/callback` | Público | Inicio con Google |
| `GET /api/productos` | Público | Qué dulces están activos o agotados (sin cantidades) |
| `POST /api/checkout` | Público | Crea el pedido y el pago (`metodo`: `tarjeta`, `paypal` o `mercadopago`) |
| `GET /api/pedidos/estado?pedido=` o `?session_id=` | Público | Estado del pedido (solo informa) |
| `GET /api/metodos-pago` | Público | Qué métodos de pago están configurados |
| `GET /api/pagos/paypal/retorno` | Cliente (vuelve de PayPal) | Cobra la orden aprobada y confirma el pago |
| `POST /api/webhooks/stripe` · `/paypal` · `/mercadopago` | Proveedor | Confirman pagos (firma obligatoria) |
| `GET/POST /api/admin/usuarios`, `PATCH/DELETE /api/admin/usuarios/:id` | Admin | Usuarios |
| `GET /api/admin/inventario`, `PUT /api/admin/inventario/:id`, `POST …/:id/ajuste` | Admin | Inventario |
| `GET /api/admin/pedidos` | Admin | Últimos 100 pedidos |

## Pruebas automáticas
```bash
npm test      # 62 pruebas: precios e IVA, cuentas, CSRF, CORS, límites de intentos, checkout, webhook, admin, Google, base de datos
```
Usan Stripe, PayPal, Mercado Pago y Google simulados; no cobran ni llaman a servicios reales.

## Seguridad incluida
Argon2id · cookies HttpOnly + SameSite · token de sesión guardado solo como hash · mismo error para correo inexistente o contraseña incorrecta · límite de intentos (por IP y por correo) · validación con Zod en el servidor · CORS limitado a tu dominio · cabeceras de seguridad (Helmet y CSP) · solo se sirven las páginas del sitio (nunca `.env` ni la base de datos) · webhook con firma y sin procesar dos veces el mismo evento · el servidor valida existencias y precios.

## Despliegue en Railway
1. Conecta el repositorio y deja la raíz del proyecto como directorio de despliegue. El `Dockerfile` de la raíz instala las dependencias de `backend/`, incluye las páginas del sitio e inicializa el esquema MySQL antes de arrancar la API.
2. Agrega un servicio MySQL al proyecto. El servidor acepta las variables `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD` y `MYSQLDATABASE` que Railway proporciona; también puedes definir sus equivalentes `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` y `DB_NAME`.
3. Configura `BASE_URL` con el dominio HTTPS de Railway y `TRUST_PROXY=1`. No subas secretos al repositorio; define credenciales de proveedores como variables privadas en Railway.
4. Genera un dominio público para el servicio web. El checkout permanecerá deshabilitado hasta que configures y pruebes las credenciales de pago.

## Para publicar el sitio con pagos reales
1. Usa un servicio Node con **MySQL administrado o persistente** y un dominio con **https**. Una base MySQL en el sistema de archivos del contenedor no es persistente.
2. `BASE_URL=https://tu-dominio.com`, `TRUST_PROXY=1`, y las variables en el panel del servicio (no en archivos).
3. Cuenta de **Stripe verificada** (datos fiscales y cuenta bancaria del negocio), claves `sk_live_…` y un webhook de producción hacia `https://tu-dominio.com/api/webhooks/stripe` con el evento `checkout.session.completed` (y los `async_payment_*` y `expired`).
4. Para Google: agrega el dominio https y su URI de redirección en Google Cloud, y publica la pantalla de consentimiento.
5. Confirma con tu contador si el IVA aplica como lo configuré y cómo facturar. Stripe no emite facturas CFDI.
6. Respaldos: `npm run respaldo` crea una copia de la base de datos en `data/respaldos/`. Contiene datos de clientes; guárdala en un lugar privado.

**Base de datos actual:** MySQL/MariaDB de XAMPP. La base antigua `backend/data/sabores.db`, si existe, se conserva como respaldo, pero sus usuarios y pedidos no se copian automáticamente. Exporta cualquier registro antiguo antes de dejar de usarlo.

## Lo que todavía no existe
- **OXXO y depósito bancario:** necesitan su propia integración (o activarlos dentro de Mercado Pago) y siguen marcados como pendientes.
- **Pagos reales:** PayPal y Mercado Pago están programados y probados con respuestas simuladas, pero **no los he probado contra sus servidores reales** porque faltan tus cuentas y claves. Pruébalos en sandbox antes de cobrar.
- **Tarjetas:** no pude confirmar si Nu o Plata Card funcionan con Stripe; revisa tu panel.
- **Reembolsos y contracargos:** se hacen desde el panel de cada proveedor; el sitio todavía no los refleja en el estado del pedido.
- **PayPal sin dirección de envío:** el pedido guarda la dirección en tu base de datos, pero no se la manda a PayPal; confirma con PayPal si la protección al vendedor la exige para tu caso.

## Supuestos que tomé
- El IVA (16 %) se suma sobre productos + envío; los precios mostrados son **antes** de IVA.
- Cada dulce inicia con 500 existencias (al arrancar el servidor por primera vez, los dulces sin inventario pasan a 500 una sola vez). Cuando quedan `STOCK_POCOS` o menos (50 por defecto, ajustable en `.env`) aparece el aviso "¡Quedan pocos dulces!" en la tienda y la etiqueta "Quedan pocos" en el panel. Un dulce con el campo vacío no lleva control de inventario y siempre está disponible. Con existencia 0 aparece "Agotado".
- El inventario se descuenta solo cuando el pago se confirma, no al agregar al carrito. Dos clientes podrían comprar el último dulce a la vez; el segundo pago se acepta de todos modos y el inventario queda en 0.
- No hay recuperación de contraseña por correo (requeriría un servicio de correos).


