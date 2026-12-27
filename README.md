# Gana con Gabriela — Rifa de 1000 números + ruleta de premios

Sistema completo para la rifa de 1000 números de **Gana con Gabriela**:
venta y apartado de números, registro por nombre y teléfono, pago con comprobante por WhatsApp,
confirmación en el panel, ruleta de premios de 6 a 8 segundos, carga de data vieja, base de
compradores y sorteo final entre los números vendidos.

- **Compradora:** `/`
- **Panel de Gabriela:** `/admin`
- **Tecnología:** sitio estático + Functions de Cloudflare Pages + base de datos D1 (SQLite).
- **Base D1 propia:** `rifa-gana-con-gabriela` (separada de la de Alcosto).

## 1. Correr en local

Requisitos: Node 20 o superior y npm.

```bash
npm install
cp .dev.vars.example .dev.vars   # escribe tu clave de administradora en ADMIN_PASSWORD
npm run dev
```

- Compradora en la computadora: `http://localhost:8788/`
- Panel: `http://localhost:8788/admin/`
- Esta copia ya trae un `.dev.vars` local con la clave `gabriela-local-2026` (no se sube al repositorio).
- La base local se crea sola en el primer uso: tablas, 1000 números libres y los premios iniciales.
- Para abrirla en el teléfono, conecta el teléfono a la misma red Wi-Fi y usa la dirección de red que
  muestra Wrangler al arrancar (por ejemplo `http://192.168.100.4:8788/`).
- Para borrar los datos de prueba: detén el servidor y elimina la carpeta `.wrangler/state`.
- En local la app usa el `database_id` de ejemplo de `wrangler.toml`; no hace falta crearlo para probar.

Al entrar por primera vez al panel, ve a **Ajustes** y escribe el premio de la rifa, el precio del
número, los datos de pago y el WhatsApp de Gabriela. Esos datos no se inventaron: quedan pendientes
hasta que los configures.

Prueba rápida: en `/` elige un número libre, aparta, envía el comprobante, confirma el pago en
`/admin` y gira la ruleta desde el celular.

## 2. Flujo y reglas implementadas

- **Cuadrícula de 1000 números:** libre, apartado o vendido. Incluye buscador de número y filtro
  «Ver solo números disponibles».
- **Apartado:** nombre y teléfono (sin cédula). El número queda apartado 30 minutos. Si no se paga a
  tiempo, se libera solo en el servidor. El apartado se valida con un `UPDATE` condicional atómico:
  dos personas no pueden apartar el mismo número a la vez.
- **Pago:** muestra precio, datos de pago y botón para enviar el comprobante por WhatsApp (los tres
  son editables en el panel). La pantalla se actualiza sola cuando Gabriela confirma o rechaza.
- **Confirmación:** al confirmar el pago, el número pasa a vendido y el comprador gana 1 giro por
  cada número comprado. Un número vendido no se puede volver a apartar ni vender.
- **Ruleta:** arranca con fuerza, da 9 a 11 vueltas y frena poco a poco en 6.2 a 7.8 segundos.
  Si cae **Gira otra vez**, suma 1 giro extra (máximo 1 por persona y por día).
- **Premios iniciales (editables):** número gratis en la rifa, número extra si compra otro,
  descuento en el próximo número, producto de ropa, producto de cuidado o maquillaje, descuento en
  línea blanca o crédito del hogar, gira otra vez y sigue participando.
- **Regla fija 2/100:** como máximo 2 premios de «Número gratis» en cualquier grupo de 100 giros.
- **Topes diarios:** cada premio tiene tope diario editable. Al llegar al tope deja de salir y su
  probabilidad pasa a «Sigue participando».
- **Algoritmo por persona:** historial por teléfono. Si no ha ganado nada, sus premios de
  consolación suben un poco por cada giro sin ganar (hasta +45 %). Si ya ganó un premio bueno
  (número gratis o de tienda), su probabilidad de premios buenos baja a la mitad durante 7 días.
- **Premio:** pantalla clara con el premio en grande y botón para reclamar por WhatsApp.
- **Panel de Gabriela:** protegido con clave en la variable secreta `ADMIN_PASSWORD`.
  - Resumen: vendidos, apartados, libres, ingresos, compradores, giros y premios del día.
  - Pagos por confirmar: confirmar o rechazar cada apartado.
  - Números y pagos: búsqueda, filtro por estado, confirmar/rechazar y marcar ventas anteriores.
  - Data vieja: agregar un número vendido uno por uno o importar una lista.
    Formato de importación: `numero, nombre, telefono` (una línea por número; separador coma,
    punto y coma o tabulación). Los números ya vendidos o apartados se omiten y se informan.
  - Sorteo final: elige al azar un número vendido en el servidor y guarda el último resultado.
  - Premios: editar nombre, tipo, peso, tope diario y estado; agregar o eliminar premios.
  - Compradores: lista con edición individual de nombre, teléfono y giros disponibles, y descarga
    en CSV para avisar de la próxima rifa por WhatsApp.
  - Ajustes: marca, sorteo, premio de la rifa, precio del número, datos de pago y WhatsApp.
- **Datos y seguridad:** todo pasa por las Functions. Las sesiones usan cookies firmadas (HMAC),
  `HttpOnly` y `SameSite=Lax`. Las APIs de administradora responden 401 sin sesión. El teléfono y el
  nombre de los compradores no se exponen en la cuadrícula pública.

## 3. Subir el código a su repositorio nuevo de GitHub

Esta copia venía con el remoto de Alcosto; se quitó `origin` para no subir nada a ese proyecto por
error. Crea un repositorio nuevo y vacío en GitHub y luego:

```bash
git add -A
git commit -m "Crea sistema de rifa y ruleta Gana con Gabriela"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/TU-REPO-NUEVO.git
git push -u origin main
```

La copia conserva el historial anterior de Alcosto. Si quieres que el repositorio nuevo empiece
con un historial limpio, antes de lo anterior ejecuta:

```bash
git checkout --orphan gabriela
git add -A
git commit -m "Crea sistema de rifa y ruleta Gana con Gabriela"
git branch -M main
```

## 4. Qué falta para publicarlo en Cloudflare Pages

1. **Crear la base D1 propia** (requiere tener Wrangler con tu cuenta: `npx wrangler login`):

   ```bash
   npx wrangler d1 create rifa-gana-con-gabriela
   ```

   Copia el `database_id` que devuelve el comando y reemplaza
   `database_id = "PENDIENTE-DE-CREAR"` en `wrangler.toml`. Ese es el único dato pendiente de la base.
2. **Aplicar el esquema a la base remota** (opcional: la app también crea las tablas y siembra los
   1000 números y los premios iniciales sola en el primer arranque):

   ```bash
   npm run db:remote
   ```
3. **Crear el proyecto de Cloudflare Pages** conectado al repositorio nuevo de GitHub:
   - Framework preset: *None*
   - Build command: vacío
   - Build output directory: `public` (también está en `wrangler.toml`)
4. **Binding D1** en el proyecto de Pages: **Settings → Bindings → Add → D1 database**,
   nombre de variable `DB`, base `rifa-gana-con-gabriela`.
5. **Secreto de administradora** en **Settings → Variables and Secrets**:
   `ADMIN_PASSWORD` como *Secret* (obligatorio). Opcional: `SESSION_SECRET`.
   Sin `ADMIN_PASSWORD` la app muestra un aviso y no permite entrar al panel ni girar.
6. **Publicar** (cada push a `main` publica solo) y abrir `https://TU-PROYECTO.pages.dev/admin/`,
   entrar con la clave y configurar **Ajustes**. Desde **Código QR** se genera el QR con la dirección
   pública para compartirlo.

Alternativa sin Git: `npm run deploy` (necesita el `database_id` real y las variables configuradas).

## 5. Datos pendientes (no inventados)

Estos datos están vacíos y se editan en **Admin → Ajustes**:

- Premio de la rifa.
- Precio del número (solo el número; no se inventó moneda).
- Datos de pago (banco, cuenta, pago móvil, titular, etc.).
- WhatsApp de Gabriela (para comprobantes y reclamos).

También quedan por confirmar con el negocio:

- Pesos iniciales y topes diarios sugeridos de los premios (2 por tienda y por día; edades y
  probabilidades se cambian en **Premios**).
- Nombre del sorteo final (por defecto «sorteo final de la rifa»).
- No se recibió logo: se usa la marca tipográfica «Gana con Gabriela» con la letra G.
- Aviso legal o de privacidad, si el negocio lo quiere.
- La identidad es solo el teléfono (sin SMS); quien conozca el teléfono de otra persona podría
  apartar con ese número, pero no ve datos ajenos ni puede girar los giros de otro sin su sesión.
- Los números marcados como data vieja no generan giros (son ventas anteriores).

## Estructura

```
public/                 Sitio estático (index.html, admin/index.html, app.js, admin.js, styles.css)
public/vendor/          qrcode.js (qrcode-generator 2.0.4, MIT, Kazuhiko Arase)
functions/api/          Functions públicas: state, numbers, reserve, spin, prizes
functions/api/admin/    Functions del panel: login, logout, session, overview, numbers, prizes,
                        participants, config, export, draw
lib/core.js             Reglas, sesiones, acceso a D1 y algoritmo de premios
schema.sql              Esquema de referencia (la app lo crea sola)
wrangler.toml           Configuración de Cloudflare Pages + binding D1
.dev.vars.example       Ejemplo de variables locales (copia a .dev.vars)
```
