# Prompt para Agente IDE - Completar Fix de Archivos Tally

## Contexto del Problema

El proceso "Agentes de Seguridad / Conserje" (ID: `e1fb325d-068b-4dc7-9cb7-29ecd72200b5`) tiene un problema donde los archivos subidos por candidatos vía formulario Tally no aparecen en el ATS.

**Causa raíz identificada y corregida:**
La tabla `attachments` tiene un constraint (`attachments_check`) que no permite tener `candidate_id` y `process_id` ambos no-nulos. El código insertaba ambos, causando el error:
```
new row for relation "attachments" violates check constraint "attachments_check"
```

**Estado actual:**
- 71 candidatos aplicaron vía Tally
- 16 tienen carpeta en Google Drive con archivos (pero no registrados en BD)
- 55 no tienen carpeta Drive (necesitan backfill completo)
- 0 tienen attachments en la BD actualmente

## Lo que YA está hecho (en branch `cursor/fix-tally-file-upload-logging-488d`)

1. ✅ Fix en `supabase/functions/_shared/tallySubmissionFiles.ts` - eliminado `process_id` del insert
2. ✅ Script `scripts/backfill-tally-files.mjs` para recuperar archivos de candidatos existentes
3. ✅ PR #2 abierto: https://github.com/AlvaritoMP/Opalo-ATS/pull/2

## Lo que FALTA hacer

### Paso 1: Deploy de la Edge Function corregida

```bash
supabase functions deploy tally-webhook
```

Si no está linkeado el proyecto:
```bash
supabase link --project-ref afhiiplxqtodqxvmswor
supabase functions deploy tally-webhook
```

### Paso 2: Ejecutar el backfill de archivos

Crear archivo `.env.backfill` en la raíz con estas credenciales:
```
TALLY_API_KEY=<obtener de https://tally.so/settings/api>
GOOGLE_CLIENT_ID=<mismas credenciales de las Edge Functions de Supabase>
GOOGLE_CLIENT_SECRET=<mismas credenciales de las Edge Functions de Supabase>
```

Ejecutar:
```bash
# Primero en modo dry-run para verificar
node --env-file=.env.backfill scripts/backfill-tally-files.mjs --dry-run

# Si todo se ve bien, ejecutar en modo real
node --env-file=.env.backfill scripts/backfill-tally-files.mjs
```

El script hace:
1. Para los 16 candidatos con carpeta Drive: lista archivos de Drive y los registra en BD
2. Para los 55 candidatos sin carpeta: obtiene archivos de Tally API, crea carpeta en Drive, sube archivos, registra en BD

### Paso 3: Verificar que los archivos aparecen en el ATS

Entrar al ATS y verificar que los candidatos del proceso "Agentes de Seguridad / Conserje" ahora muestran sus archivos adjuntos.

### Paso 4: Limpiar scripts temporales

Una vez verificado que todo funciona:
```bash
rm scripts/backfill-tally-files.mjs
rm scripts/check-tally-*.mjs
rm scripts/sync-*.mjs
rm scripts/test-*.mjs
rm scripts/check-constraint.mjs
rm .env.backfill.example
rm PROMPT_PARA_AGENTE_IDE.md
```

### Paso 5: Mergear el PR

Una vez que todo esté funcionando, mergear el PR #2.

## Archivos clave a conocer

- `supabase/functions/tally-webhook/index.ts` - Webhook que recibe submissions de Tally
- `supabase/functions/_shared/tallySubmissionFiles.ts` - Lógica de subir archivos a Drive (AQUÍ ESTÁ EL FIX)
- `scripts/backfill-tally-files.mjs` - Script de backfill para candidatos existentes

## Credenciales necesarias

Las credenciales de Google (CLIENT_ID y CLIENT_SECRET) son las mismas que ya están configuradas como secrets en las Edge Functions de Supabase. Se pueden ver en:
- Supabase Dashboard > Edge Functions > tally-webhook > Secrets

O en Google Cloud Console si tienes acceso.

## Notas importantes

- El form ID de Tally es: `o9ABQ5`
- El webhook URL es: `https://afhiiplxqtodqxvmswor.supabase.co/functions/v1/tally-webhook/ef723767-04db-4d34-a06b-a9529828fc76`
- El refresh token de Google Drive ya está guardado en la tabla `app_settings` (campo `google_drive_config`)
