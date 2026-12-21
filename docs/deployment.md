# Deployment

## Platform: Dokploy (self-hosted, VPS Hostinger)

- Dokploy project: **ChefChek** (`projectId=vOooiS94CZcGzma9KZvmj`), environment `production`.
- VPS: Hostinger `srv2058713.hstgr.cloud`, IP `72.60.89.213`, dedicado a ChefChek. Panel de Dokploy en `https://srv2058713.hstgr.cloud` (el puerto 3000 directo está cerrado). El registro `@` raíz de `chefchek.com` apunta a otro servidor, `2.57.91.91` — no confundir.
- Servidor anterior (`72.62.183.215`, panel `panel.eneweb.es`): desde el 2026-10-13 solo aloja Warynessy. Ver "Migración de servidor" más abajo.

## Servicios

| App | Repo path | Dockerfile | Puerto | Dominio |
|---|---|---|---|---|
| `backend` | `backend/` | `backend/Dockerfile` | 3001 | `api.chefchek.com` |
| `frontend` | `frontend/` | `frontend/Dockerfile` | 3000 | `app.chefchek.com` |
| `ocr-microservice` | `backend/ocr-microservice/` | `backend/ocr-microservice/Dockerfile` | 8000 | ninguno (solo red interna del project) |
| `chefchek-db` | — | Postgres 18 gestionado | 5432 | interno |

Las 3 apps apuntan al repo `nemesiovillena/ChefChek`, branch `main`, con `buildPath=/` y el `dockerfile`/`dockerContextPath` apuntando al subdirectorio real (Dokploy resuelve `dockerfile` relativo a la raíz del repo, no al `buildPath`). Auto-deploy activo en push a `main`, `watchPaths` scoped por servicio para no reconstruir los 3 en cada push.

`OCR_SERVICE_URL` en `backend` apunta al hostname interno de `ocr-microservice` dentro de la red Docker del project (Dokploy resuelve apps del mismo project por su `appName`). El microservicio OCR no tiene ninguna API key propia: el backend le pasa la key de IA del tenant por request.

## Deploy Command

Vía Dokploy MCP/dashboard: `application-deploy` por app, o push a `main` (auto-deploy). No hay un `docker-compose` único de producción — cada app se construye desde su propio Dockerfile/contexto.

## Environment Variables

Definidas en Dokploy (no en el repo): `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `FRONTEND_URL`, `APP_URL`, `APP_NAME`, `OCR_SERVICE_URL`, `OCR_PROVIDER`, `OCR_MIN_CONFIDENCE`, `OCR_ENABLE_FALLBACK`, `CONFIG_ENCRYPTION_KEY` (backend); `NODE_ENV`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BACKEND_URL` + build arg `BACKEND_URL` (frontend); `OCR_LANGUAGE`, `OCR_USE_GPU`, `OCR_CONFIDENCE_THRESHOLD` (ocr-microservice).

## Custom Domain

DNS en Hostinger: registros `A` para `api` y `app` → `72.60.89.213` (IP real del servidor Dokploy). SSL: Let's Encrypt vía Traefik (gestionado por Dokploy).

**Estado (2026-07-20): primer deploy completo y funcionando.**

Historial de lo que hizo falta resolver (por si se repite):
1. DNS apuntaba a la IP equivocada (`2.57.91.91`, otro servidor Hostinger) — corregido a `72.62.183.215`. Causaba `TLS alert internal error`.
2. Tras el DNS correcto, Traefik seguía sirviendo `TRAEFIK DEFAULT CERT` (no reintentaba ACME solo) — se resolvió borrando y recreando el `domain` en Dokploy + `application-reload`.
3. Con HTTPS ya real, el backend daba `502 Bad Gateway`: `PrismaClientInitializationError` en runtime — `binaryTargets` en `schema.prisma` apuntaba a `linux-arm64-openssl-1.1.x` (para Mac Apple Silicon) pero el VPS de Hostinger es **amd64**. Fix: añadir `debian-openssl-1.1.x` a `binaryTargets`.
4. `main` estaba ~110 commits por detrás de `develop` (Dokploy se activó antes de que hubiera un merge real a producción) — se hizo merge completo `develop → main` tras arreglar el fix de Prisma, un lockfile desincronizado y 2 tests preexistentes rotos (no relacionados) en CI.

Verificado: `https://api.chefchek.com/health` → `{"status":"ok"}`, `https://app.chefchek.com` → 200, ambos con certificado Let's Encrypt real. Login end-to-end probado y funcionando desde el navegador.

Dos bugs más encontrados al probar el login real (no bastaba con `curl`, que ignora CORS y no compila el bundle):

5. **CORS**: el backend usa `ALLOWED_ORIGINS` (no `FRONTEND_URL`) para `app.enableCors()`; sin esa env var, caía al default `localhost:3000/3001` y el navegador bloqueaba la petición (`curl` no lo detecta porque no aplica CORS). Fix: añadir `ALLOWED_ORIGINS=https://app.chefchek.com` en Dokploy.
6. **`NEXT_PUBLIC_*` no llegaban al bundle**: Next.js inlinea las env vars `NEXT_PUBLIC_*` en el JS del cliente **en build time**, no en runtime — configurarlas como env var normal en Dokploy no tiene efecto. El navegador llamaba a `localhost:3001` (fallback hardcodeado). Fix: añadir `ARG`/`ENV` para `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_APP_URL`/`NEXT_PUBLIC_BACKEND_URL` en `frontend/Dockerfile` y pasarlas como `buildArgs` en Dokploy (no como `env`).

## Migración de servidor (2026-10-13)

Producción se movió de `72.62.183.215` a `72.60.89.213` con ~3,5 min de parada. Procedimiento que funcionó:

1. Recrear proyecto, Postgres 18 y las 3 apps en el Dokploy nuevo con autoDeploy apagado. Env copiadas tal cual salvo los hostnames internos, que Dokploy genera distintos: `DATABASE_URL`, `OCR_SERVICE_URL` y el build arg `BACKEND_URL` del frontend. `JWT_SECRET` y `CONFIG_ENCRYPTION_KEY` **idénticos** (la segunda cifra las claves de IA de los tenants).
2. Ensayo con dominios temporales (`app-nuevo`/`api-nuevo`): el frontend inlinea `NEXT_PUBLIC_*` en build, así que hay que reconstruirlo con las URL temporales y añadir el origen a `ALLOWED_ORIGINS`; revertir ambos antes del corte.
3. Corte: parar backend+frontend viejos → `pg_dump -Fc | pg_restore --no-owner --clean --if-exists` (BD de 27 MB: 4 s) → `tar` del volumen `chefchek-uploads` → comparar conteo de filas por tabla → arrancar backend nuevo → cambiar DNS → crear los dominios reales en Dokploy **después** de que el DNS apunte (Let's Encrypt emitió a la primera).
4. Restaurar la BD **antes** de arrancar el backend: su arranque ejecuta `prisma migrate deploy`.

Incidencia: el VPS creado con la plantilla Dokploy de Hostinger deja el registro del primer administrador abierto en el puerto 3000. Un bot lo registró antes que nosotros (~50 min tras crear el VPS) y lanzó un escáner desde el servidor; hubo que reinstalar. **Al crear un Dokploy nuevo: cerrar el 3000 en `DOCKER-USER` y registrar el administrador de inmediato** (ufw no filtra los puertos publicados por Docker).

## Seguridad y copias del servidor

- `ufw` activo: solo 22, 80 y 443. El 3000 del panel se cierra con una regla en la cadena `DOCKER-USER`, reaplicada en cada arranque por `close-dokploy-panel-port.service`.
- Copia de la BD cada 6 h (03:30, 09:30, 15:30 y 21:30 UTC): `/usr/local/sbin/chefchek-db-backup.sh` (cron en `/etc/cron.d/chefchek-db-backup`). Volcado `pg_dump -Fc` en `/var/backups/chefchek` (14 días) + subida a la zona de backups de Bunny, carpeta `server-pg-dumps/`. Log en `/var/log/chefchek-db-backup.log`.
- Vigilancia de esa copia (solo en producción): el backend revisa `server-pg-dumps/` cada hora (minuto 45). Avisa en la campana, solo a OWNER/ADMIN, si faltan copias, la última supera 8 h o pesa menos del 70 % de la mediana de las 7 anteriores de tamaño normal, o si Bunny no responde en 3 revisiones seguidas; y otra vez al recuperarse. Estado en Configuración y en la página Copias de seguridad, a la que lleva el aviso; historial solo para SUPERADMIN. No comprueba que la copia se pueda restaurar.
  - Si la BD se reduce de verdad más de un 30 %, la alerta sigue hasta revisar el criterio en `server-backup-status.util.ts`: no se acepta sola, para no dar por buena una copia incompleta.
  - `BACKUP_MONITOR_FAIL_URL` (opcional, secreta, https): vigilante externo al que se avisa si la copia falta, es antigua o es anómala. El backend no puede avisar de una caída de todo el servidor; para eso, el script envía una señal de éxito a ese vigilante tras cada subida confirmada por Bunny (`/etc/chefchek-backup-monitor.curl`); el control del vigilante debe llevar el mismo horario que el cron.
- Los tipos de `MANAGER_ONLY_ALERT_TYPES` son solo para OWNER/ADMIN. `Alert` es común a todo el restaurante: cualquier lector nuevo de la tabla debe excluirlos para los demás.
- Restaurar: `docker exec -i <contenedor chefchek-db> pg_restore -U chefchek -d chefchek --no-owner --clean --if-exists < fichero.dump` con el backend parado.
- Último ensayo de recuperación: 2026-12-01, correcto, en un `postgres:18.6` aislado. Ensayar siempre en un contenedor aislado, nunca sobre producción, y borrar después los datos.
- Copia manual desde la app: `.json.gz` (también se aceptan los `.json` antiguos). Restaurar bloquea las escrituras mientras dura y se cancela sin cambios si la copia no incluye datos que se perderían. Al crear una tabla sin `tenantId` hay que añadir su regla en `CHILD_SCOPE_RULES`; `backup-coverage.spec.ts` falla si falta.
- Copias en la cuenta de cada restaurante (Herramientas → Copias de Seguridad, solo OWNER/ADMIN): cada noche a las 05:15 (Madrid), y con «Copiar ahora», se exporta una vez, se cifra con `age` para la clave pública del restaurante y se sube a cada sitio que el restaurante tenga conectado (Bunny, Google Drive o varios a la vez). Si falla uno, los demás siguen; al desconectar uno, sus copias ya subidas se quedan allí. ChefChek no guarda la clave privada. Para descifrar sin ChefChek: `age -d -i clave.txt copia.json.gz.age | gunzip > copia.json`.
  - Imágenes y adjuntos: en la misma copia se sube aparte `…_archivos.json.gz.age`, con los archivos a los que apuntan los datos de ese restaurante (CDN de ChefChek y adjuntos privados `<categoría>/<tenantId>/…`; las URL externas no). Solo se sube si cambió algo desde la última vez y nunca se borra uno anterior. Por encima de 200 MB no se copian y se avisa. Se recuperan desde el mismo «Restaurar copia cifrada»: solo vuelven los que falten, sin sobrescribir ninguno.
  - Google Drive necesita `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET` y `GOOGLE_DRIVE_REDIRECT_URI` (`https://<dominio>/dashboard/backups/google-drive`). Sin ellas, la opción aparece como no disponible. En Google Cloud: activar Drive API, pantalla de consentimiento «Externo» publicada «En producción» (en «Pruebas» el permiso caduca a los 7 días), permiso único `drive.file` y cliente OAuth «Aplicación web» con esa dirección de vuelta. El secreto va solo en el entorno del servidor.
  - Dropbox necesita `DROPBOX_CLIENT_ID` (App key), `DROPBOX_CLIENT_SECRET` (App secret) y `DROPBOX_REDIRECT_URI` (`https://<dominio>/dashboard/backups/dropbox`). En el App Console de Dropbox: API «Scoped access», acceso «App folder» (solo su carpeta en Aplicaciones), permisos `account_info.read`, `files.content.write` y `files.content.read`, esa dirección de vuelta y la app en producción para más de 50 usuarios. Las copias van a `/copias` dentro de la carpeta de la app; se sube por bloques y se compara el `content_hash` de Dropbox.
  - Almacenamiento compatible con S3 (Cloudflare R2, Backblaze B2, Amazon S3, Wasabi, Hetzner, Scaleway, DigitalOcean Spaces): no necesita variables. El restaurante escribe proveedor, región, bucket y una clave de acceso; ChefChek solo llama al host oficial de ese proveedor (nada de direcciones escritas a mano) y firma con AWS Signature V4 el hash del contenido. Las copias van a `chefchek-copias/<año-mes>/` del bucket; la prueba de conexión deja un archivo en `chefchek-prueba-conexion/` y no borra nada, así que vale una clave sin permiso para borrar.
  - El permiso de Google se guarda cifrado con `CONFIG_ENCRYPTION_KEY`. Las copias van a la carpeta «ChefChek-<slug>-copia-seguridad» de su Drive (al reconectar se reutiliza la guardada, aunque se haya renombrado, o la que tenga ese nombre); ChefChek solo ve los archivos que crea. Si Google retira el permiso, la copia falla, se avisa y hay que volver a conectar.

## Datos iniciales de producción

Tenant real `warynessy` + admin (OWNER) + superadmin creados a mano vía script Node ejecutado en la terminal del contenedor `backend` (sin exec/SSH disponible por MCP, se hizo pegando un script en base64). Catálogo de alérgenos UE-1169 (14) poblado igual. El seed de desarrollo (`prisma/seed.ts`) **no se usó** — crea un tenant demo y contraseñas públicas, no apto para producción.

## Pendiente

- [ ] Nada bloqueante. Login y flujo básico verificados end-to-end.

## Rollback

Desde el dashboard de Dokploy: cada app mantiene historial de deployments (`applicationId` → pestaña Deployments), rollback a un build anterior con un clic. Postgres es un servicio separado, no se ve afectado por rollback de una app.

## Avisos en el móvil (web push)

Variables del backend (ver `backend/.env.example`):

| Variable | Uso |
|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Se generan juntas con `bunx web-push generate-vapid-keys`. Si cambian, hay que volver a activar los avisos en cada dispositivo |
| `VAPID_SUBJECT` | URL `https:` de la app |
| `PUSH_ALERTS_ENABLED` | `true` enciende los avisos automáticos. Con `false` solo funciona la prueba manual |

- Sin las tres `VAPID_*`, los avisos quedan sin configurar; el resto de la app no cambia.
- El rol no basta: cada persona necesita en `configurations` la clave `pushAlerts.allowed.{userId}` = `true`, además de ser OWNER o ADMIN con cuenta personal. Se comprueba antes de cada envío.
- Para cortar los envíos: `PUSH_ALERTS_ENABLED=false` y reiniciar el backend.
- Las suscripciones se cifran con `CONFIG_ENCRYPTION_KEY` y no se incluyen en las copias de ChefChek. Sí están en los volcados completos de PostgreSQL. Tras restaurar una copia de ChefChek, puede que haya que volver a activar los avisos.
