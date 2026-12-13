/**
 * Edge Function para sincronizar archivos de Google Drive con la base de datos
 * 
 * Esta función lee los archivos de las carpetas de candidatos en Drive
 * y los registra en la tabla attachments si no existen.
 * 
 * Uso:
 * POST /sync-drive-attachments
 * Body: { "processId": "...", "appName": "...", "dryRun": true, "limit": 50 }
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asConfig(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

async function refreshAccessToken(refreshToken: string): Promise<string> {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID') || ''
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET') || ''
  if (!clientId || !clientSecret) {
    throw new Error('Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET')
  }
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const data = await response.json().catch(() => ({}))
  const accessToken = textOf(data.access_token)
  if (!response.ok || !accessToken) {
    throw new Error('No se pudo refrescar el token de Google Drive')
  }
  return accessToken
}

interface DriveFile {
  id: string
  name: string
  mimeType: string
  size?: string
  webViewLink?: string
}

async function listFilesInFolder(folderId: string, accessToken: string): Promise<DriveFile[]> {
  const q = `'${folderId}' in parents and trashed=false`
  const url =
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true' +
    '&fields=files(id,name,mimeType,size,webViewLink)&pageSize=100&q=' +
    encodeURIComponent(q)
  
  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  })
  
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Error listando archivos de Drive: ${response.status} - ${error}`)
  }
  
  const data = await response.json()
  return (data.files || []) as DriveFile[]
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

async function loadDriveToken(supabase: Supa, appName: string): Promise<string | null> {
  const { data: settings } = await supabase
    .from('app_settings')
    .select('google_drive_config')
    .eq('app_name', appName)
    .maybeSingle()

  if (!settings?.google_drive_config) return null

  const config = asConfig(settings.google_drive_config)
  const refreshToken = textOf(config.refreshToken) || textOf(config.refresh_token)
  
  if (!refreshToken) return null
  
  return refreshAccessToken(refreshToken)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const { processId, appName, dryRun = true, limit = 50 } = await req.json()

    if (!processId || !appName) {
      return json({ error: 'processId y appName son requeridos' }, 400)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !supabaseServiceKey) {
      return json({ error: 'Variables de entorno Supabase faltantes' }, 500)
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    console.log('🔄 Sincronizando archivos de Drive con BD')
    console.log(`   Proceso: ${processId}`)
    console.log(`   App: ${appName}`)
    console.log(`   Dry run: ${dryRun}`)

    // Obtener token de Drive
    const accessToken = await loadDriveToken(supabase, appName)
    if (!accessToken) {
      return json({ error: 'Google Drive no está configurado o el token es inválido' }, 500)
    }

    // Obtener candidatos con carpeta Drive
    const { data: candidates, error: candError } = await supabase
      .from('candidates')
      .select('id, name, google_drive_folder_id')
      .eq('process_id', processId)
      .eq('app_name', appName)
      .not('google_drive_folder_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (candError) {
      return json({ error: 'Error obteniendo candidatos', details: candError.message }, 500)
    }

    // Obtener attachments existentes
    const candidateIds = candidates?.map(c => c.id) || []
    const { data: existingAttachments } = await supabase
      .from('attachments')
      .select('candidate_id, name')
      .in('candidate_id', candidateIds)

    // Crear mapa de attachments por candidato
    const attachmentMap = new Map<string, Set<string>>()
    existingAttachments?.forEach(a => {
      if (!attachmentMap.has(a.candidate_id)) {
        attachmentMap.set(a.candidate_id, new Set())
      }
      attachmentMap.get(a.candidate_id)!.add(a.name.toLowerCase())
    })

    const results = {
      processed: 0,
      skipped: 0,
      errors: [] as string[],
      details: [] as Array<{
        candidate: string
        filesInDrive: number
        filesInDb: number
        newFiles: number
        status: string
      }>
    }

    for (const candidate of candidates || []) {
      try {
        // Listar archivos en la carpeta de Drive
        const driveFiles = await listFilesInFolder(candidate.google_drive_folder_id, accessToken)
        
        // Filtrar archivos que no están en la BD
        const existingNames = attachmentMap.get(candidate.id) || new Set()
        const newFiles = driveFiles.filter(f => 
          !f.mimeType.includes('folder') && 
          !existingNames.has(f.name.toLowerCase())
        )

        results.details.push({
          candidate: candidate.name,
          filesInDrive: driveFiles.filter(f => !f.mimeType.includes('folder')).length,
          filesInDb: existingNames.size,
          newFiles: newFiles.length,
          status: dryRun ? 'would_sync' : 'syncing'
        })

        if (newFiles.length === 0) {
          results.skipped++
          continue
        }

        if (dryRun) {
          results.processed++
          continue
        }

        // Insertar nuevos attachments
        for (const file of newFiles) {
          const url = file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`
          
          const { error: insertError } = await supabase.from('attachments').insert({
            id: crypto.randomUUID(),
            candidate_id: candidate.id,
            name: file.name,
            url,
            type: file.mimeType,
            size: parseInt(file.size || '0', 10),
            uploaded_at: new Date().toISOString(),
            app_name: appName,
          })

          if (insertError) {
            results.errors.push(`${candidate.name}/${file.name}: ${insertError.message}`)
          }
        }

        results.processed++
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        results.errors.push(`${candidate.name}: ${msg}`)
      }
    }

    return json({
      success: true,
      dryRun,
      stats: {
        totalCandidates: candidates?.length || 0,
        processed: results.processed,
        skipped: results.skipped,
        errors: results.errors.length
      },
      details: results.details,
      errors: results.errors.slice(0, 20)
    })

  } catch (error) {
    console.error('❌ Error:', error)
    return json(
      { error: 'Error interno', message: error instanceof Error ? error.message : String(error) },
      500
    )
  }
})
