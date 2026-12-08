# ludusales-api

Backend MVP de `ludusales.com`, hecho con Hono para Cloudflare Workers.

El Worker se despliega como `ludusales-api`.

## Base De Datos

El backend usa Cloudflare D1 con Drizzle ORM para los modelos mínimos de autenticación:

- `companies`: empresas visibles en dashboards.
- `users`: usuarios con rol `company` o `superuser` y hash del código de acceso.
- `gamifications`: configuración, fechas, objetivo exacto, ciclo y resultado.
- `prizes`: premios ordenados asociados a una gamificación.
- `participants`: perfiles reutilizables por empresa, con código único y foto compartida.
- `rankings`: relación participante–gamificación, score y valores dinámicos por fila; la posición se calcula al consultar.
- `data_updates` y `participant_results`: publicaciones del ranking y resultados por participante. Cada actualización guarda una versión y conserva el histórico.
- `blog_posts`: artículos públicos en español e inglés. La migración inicial carga los cuatro artículos del sitio.
- `media_deletion_queue`: limpieza reintentable de objetos sustituidos o eliminados de R2.

Los importes se reciben y devuelven como strings decimales. D1 guarda enteros escalados usando
`valuePrecision`, evitando errores de coma flotante. Las imágenes no se guardan en D1: se almacenan
como WebP en el bucket R2 `ludusales-images` y D1 conserva únicamente la clave del objeto.

Para preparar la DB local:

```bash
npm run db:reset:local
```

Datos seed locales:

- Superuser: `OWNER-LOCAL-2026`
- Empresa demo: `DEMO-ACCESS-2026`
- Ludus Sales Beta: `BETA-ACCESS-2026` (una gamificación activa y otra finalizada)
- Ludus Sales Gamma: `GAMMA-ACCESS-2026` (una gamificación activa)

Cada ejecución de la seed restaura Beta y Gamma a esos estados para poder comprobar tanto el
dashboard con datos como el estado vacío desde superuser y desde cada cuenta de empresa.

Los códigos se guardan en DB como `access_code_hash`, no en claro. No guardes usuarios reales ni códigos reales en seeds versionados.

`npm run db:seed:portal` añade una empresa local independiente con los participantes del prototipo. Su código de prueba es `PORTAL-DEMO-2026`. Ejecuta las migraciones locales antes de cargarla.

Con el Worker local en marcha, `npm run db:seed:portal-master` configura la demo y publica tres actualizaciones de ejemplo aplicando las mismas reglas que el Excel maestro. La última sitúa a Marta Ruiz en el puesto 6 con 278 puntos.

## Endpoints

- `GET /blog` devuelve el listado de artículos publicados con el destacado primero.
- `GET /blog/:slug` devuelve un artículo publicado. Los artículos programados y sin fecha de publicación devuelven 404.

### `POST /auth/login`

Inicia sesión con un código de acceso guardado en la tabla `users`.

```json
{
  "accessCode": "DEMO-ACCESS-2026"
}
```

Si el código pertenece a un usuario `company`, responde con la empresa asociada y crea la cookie `ls_session` como `HttpOnly`, `SameSite=Lax`, `Path=/` y `Max-Age=28800`. En producción la cookie usa `Secure`.

Si el código pertenece a un usuario `superuser`, crea una sesión con `role: "superuser"` y devuelve el catálogo de empresas de la tabla `companies`.

### `GET /auth/me`

Lee la cookie `ls_session` y devuelve `role: "company"` con la empresa autenticada, o `role: "superuser"` con la lista de empresas visibles.

### `POST /auth/logout`

Borra la cookie `ls_session`.

### `POST /contact`

Envía dos correos con Resend:

- Un correo interno a `CONTACT_TO_EMAIL` con los datos del formulario.
- Un correo de confirmación al email que ha rellenado el usuario.

```json
{
  "firstName": "Juan",
  "lastName": "Pérez",
  "email": "juan@example.com",
  "company": "Acme",
  "teamSize": "12"
}
```

## API de gamificaciones

Lecturas autenticadas:

- `GET /companies/:companyPublicId/gamifications`
- `GET /companies/:companyPublicId/gamifications/:gamificationPublicId`
- `GET /companies/:companyPublicId/gamifications/:gamificationPublicId/ranking/:participantCode/history`

Una cuenta de empresa solo puede consultar su propia empresa. Un `superuser` puede consultar todas.
Los borradores solo se devuelven a superusuarios.

`GET /companies/:companyPublicId/history` reúne los podios y récords de los retos finalizados. El detalle de cada reto incluye el resultado publicado del cálculo y aplica sus opciones de privacidad.
Todas las operaciones bajo `/superuser` exigen rol `superuser`:

- `POST /superuser/companies/:companyPublicId/gamifications`
- `PATCH|DELETE /superuser/gamifications/:gamificationPublicId`
- `POST /superuser/gamifications/:gamificationPublicId/activate`
- `POST /superuser/gamifications/:gamificationPublicId/deactivate`
- `POST /superuser/gamifications/:gamificationPublicId/prizes`
- `PATCH|DELETE /superuser/prizes/:prizePublicId`
- `PUT|DELETE /superuser/gamifications/:gamificationPublicId/image`
- `PUT|DELETE /superuser/prizes/:prizePublicId/picture`
- `PUT /superuser/gamifications/:gamificationPublicId/ranking` para reemplazo completo mediante `fieldHeaders` y entradas con `participantCode`, `fullName`, `score` y `customFields` opcional.
- `PUT|DELETE /superuser/gamifications/:gamificationPublicId/ranking/:participantCode` para cambios individuales.
- `PUT|DELETE /superuser/gamifications/:gamificationPublicId/ranking/:participantCode/picture` para foto de perfil compartida por empresa.
- `GET /superuser/gamifications/:gamificationPublicId/ranking-publications` para consultar las versiones.
- `POST /superuser/gamifications/:gamificationPublicId/ranking-publications/:publicationId/revert` restaura la versión anterior a la última publicación.
- `GET|PUT /superuser/gamifications/:gamificationPublicId/challenge-settings` para métricas, mapeo, reglas, elegibilidad, misiones, insignias, enfrentamientos y privacidad.
- `GET /superuser/gamifications/:gamificationPublicId/challenge-members` y `PUT /superuser/gamifications/:gamificationPublicId/challenge-members/:code` para participantes y bajas.
- `POST /superuser/gamifications/:gamificationPublicId/master-preview` valida los datos de la hoja y devuelve el ranking previsto y los avisos. `POST /superuser/gamifications/:gamificationPublicId/master-publications` exige el identificador de esa vista previa y, desde el admin, archiva el Excel original validado.
- `GET /superuser/gamifications/:gamificationPublicId/ranking-publications/:publicationId/workbook` descarga el Excel original de una publicación, incluidas las revertidas.
- `POST /superuser/prizes/:prizePublicId/confirm` confirma ganadores tras el cierre del reto. Para premios de tipo sorteo, registra una sola extracción entre los elegibles de la publicación final.
- `POST|DELETE /superuser/gamifications/:gamificationPublicId/tv-link` renueva o revoca el token. `POST /tv/read` recibe el token y devuelve solamente los datos de pantalla de ese reto.

Ejemplo de creación:

```json
{
  "description": "Reto comercial de enero",
  "startAt": "2027-01-01T09:00:00+01:00",
  "endAt": "2027-02-01T18:00:00+01:00",
  "goal": "125.50",
  "valuePrecision": 2,
  "goalUnit": "ventas"
}
```

La posición del ranking se calcula con ranking de competición (`1, 1, 3`). Al desactivar una
gamificación, `outcome` pasa a `achieved` si la suma de puntuaciones alcanza el objetivo; en otro
caso pasa a `missed`. Las inactivas siguen siendo editables y pueden reactivarse. Si su fecha de fin
ya venció, la activación requiere una nueva fecha futura. El cron `*/5 * * * *` desactiva las activas
vencidas y limpia R2.

Las rutas de imagen reciben WebP como cuerpo binario con `Content-Type: image/webp`. Límite:
2 MB y 2400 px por dimensión. `PUT /superuser/block-images` también admite JPEG y PNG; el Worker
los recorta a 128 × 128 px y convierte a WebP (calidad 75, máximo 256 KB) antes de guardarlos en R2.

## Desarrollo Local

1. Instala dependencias:

```bash
npm install
```

2. Crea `.dev.vars` usando `.env.example` como base y añade `RESEND_API_KEY` y `JWT_SECRET`.

3. Prepara la DB local:

```bash
npm run db:reset:local
```

R2 se simula localmente mediante el binding `MEDIA_BUCKET`; no hace falta crear un bucket remoto
para desarrollar o ejecutar tests.

4. Arranca el Worker:

```bash
npm run dev
```

La semilla local crea empresas, gamificaciones activas/finalizadas, premios y participantes compartidos entre rankings:

```bash
npm run db:reset:local
```

El frontend local llama a `http://localhost:8787`.

## Despliegue

Guarda los secretos de Cloudflare:

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put JWT_SECRET
```

Aplica migraciones en la DB remota:

```bash
npx wrangler d1 migrations apply ludusales-db --remote
```

También están disponibles los scripts equivalentes:

```bash
npm run db:migrate:remote
# Atención: borra y recrea el dataset demo remoto.
npm run db:seed:remote
```

Antes del primer despliegue, crea el bucket R2:

```bash
npx wrangler r2 bucket create ludusales-images
```

En Cloudflare, conecta el bucket al dominio personalizado `assets.ludusales.com`, habilita caché y
mantén `r2.dev` limitado a desarrollo. El bucket solo necesita lectura pública; las escrituras se
hacen desde el Worker mediante `MEDIA_BUCKET`.

Después despliega manualmente:

```bash
npm run deploy
```

`RESEND_API_KEY` es obligatorio en el Worker desplegado. Si falta, `/contact` responde:

```json
{ "error": "Email service is not configured." }
```

`RESEND_FROM_EMAIL` debe pertenecer a un dominio verificado en Resend para producción.

## Admin de integración

La migración 0021 añade borradores versionados, equipos por empresa, perfiles de importación y revocación de sesiones. El admin usa GET/PUT /superuser/gamifications/:id/configuration-draft y POST /superuser/gamifications/:id/publish-configuration. Guardar un borrador no cambia el portal; publicar configuración tampoco recalcula resultados. Las reglas se aplican al siguiente Excel. El cierre genera una instantánea final desde métricas acumuladas sin volver a sumar el archivo de periodo.

El script preview:staging aplica migraciones solo a ludusales-db-staging. Conserva el acceso admin existente; STAGING_ADMIN_CODE es obligatorio únicamente en el primer despliegue o para rotarlo explícitamente.
