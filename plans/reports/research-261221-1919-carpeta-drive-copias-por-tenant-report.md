# Carpeta de Google Drive de las copias: nombre por restaurante

Fecha: 2026-12-21 19:40 (Madrid). Fuentes: código (`backend/src/modules/backup/destinations/`), BD de producción (solo lectura), Drive del usuario (solo lectura), logs del backend de producción.

## Resumen

- El nombre está fijo en el código: `DRIVE_FOLDER_NAME = "ChefChek copias"` (`backup-google-drive.service.ts:29`). No lleva el restaurante.
- ChefChek no busca la carpeta por nombre. Guarda su id en `backup_destinations.folderId`. Al reconectar, la reutiliza **solo si** ese id sigue existiendo. Si no, crea otra «ChefChek copias».
- Al desconectar se borra la fila y con ella el `folderId`, así que la siguiente conexión crea otra carpeta.
- Renombrar no rompe nada (el id no cambia), pero ChefChek no reconoce una carpeta que ya no tiene apuntada.

## Qué pasó hoy en producción (hora de Madrid)

| Hora | Hecho |
|---|---|
| 03/12 19:12 | Se crea la carpeta `1iWh…` (hoy «ChefChek-warynessy-copia-seguridad»), en una conexión anterior |
| 04/12 23:16 | Se crea otra «ChefChek copias» (`1JZU…`), sin uso desde entonces |
| 21/12 18:07 | Drive se conecta de cero (fila nueva) → ChefChek crea su carpeta |
| 21/12 18:08 | Renombras `1iWh…` |
| 21/12 18:10 | La copia a Drive FALLA: «No se pudo conectar con Google Drive» (Bunny OK) |
| 21/12 18:50 | Despliegue del backend |
| 21/12 19:16 | Reconectas → el id guardado ya no vale → se crea **otra** «ChefChek copias» (`1mAZS8…`), que es la que usa ahora |

Estado actual en prod: `warynessy | GOOGLE_DRIVE | folderId 1mAZS8… («ChefChek copias»)`. Tu carpeta renombrada no está enlazada.

Sin confirmar: qué carpeta creó la conexión de las 18:07 y por qué falló la copia de las 18:10. Hoy no aparece ninguna carpeta creada a esa hora, así que lo más probable es que se borrara o se moviera a la papelera.

## Propuesta (mínima)

1. Nombre por restaurante: `ChefChek-<slug>-copia-seguridad` (para Warynessy: `ChefChek-warynessy-copia-seguridad`, el que ya elegiste).
2. Al conectar, si no hay un `folderId` válido, **buscar antes de crear**: una carpeta sin borrar con ese nombre exacto que ChefChek pueda ver. Si existe, se reutiliza. Si no, se crea con ese nombre.
3. `storageKey` de Drive con el nombre real de la carpeta, no la constante.
4. Tests jest del servicio: reutiliza el id, encuentra por nombre, crea si no hay.

Límite importante: el permiso `drive.file` solo deja ver las carpetas que creó la propia app de ChefChek. Tu carpeta `1iWh…` la creó ChefChek el 03/12, así que debería encontrarla por nombre si la creó la misma app de Google. Si se creó desde la app de desarrollo, no la verá y creará una nueva con el nombre correcto.

## Después del despliegue

- Reconectar Drive en Herramientas → Copias. Debería quedar enlazada `ChefChek-warynessy-copia-seguridad`.
- Las carpetas «ChefChek copias» `1JZU…` y `1mAZS8…` se pueden borrar a mano. No las borro: el conector de Drive no tiene permiso y prefiero no tocar datos sin tu OK.

## Preguntas abiertas

- ¿Usamos el slug (`warynessy`) o el nombre visible del restaurante? Recomiendo el slug: sin tildes ni espacios y estable.
- ¿Etiquetamos además la carpeta con el id del restaurante (`appProperties`) para reconocerla aunque se renombre después de desconectar? Es poco código, pero hoy no hace falta (YAGNI).
