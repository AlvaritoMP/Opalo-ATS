/**
 * Edge Function para crear carpetas y subir archivos de Tally para candidatos existentes
 * 
 * Esta función:
 * 1. Obtiene candidatos que vinieron de Tally pero no tienen carpeta Drive
 * 2. Busca sus submissions en Tally via API
 * 3. Crea la carpeta en Drive y sube los archivos
 * 4. Registra los archivos en la BD
 * 
 * Requiere: TALLY_API_KEY en los secrets de Supabase
 * 
 * Uso:
 * POST /backfill-tally-files
 * Body: { 
 *   "processId": "...", 
 *   "appName": "...", 
 *   "formId": "...", 
 *   "dryRun": true,
 *   "limit": 10
 * }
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

// ============ TALLY API ============

interface TallyQuestion {
  id: string
  type: string
  title: string
}

interface TallySubmission {
  id: string
  submittedAt: string
  responses: Array<{
    questionId: string
    answer: unknown
  }>
}

interface TallyFile {
  id?: string
  name: string
  url: string
  mimeType?: string
  size?: number
}

async function fetchAllTallySubmissions(formId: string, apiKey: string): Promise<{
  questions: TallyQuestion[]
  submissions: TallySubmission[]
} | null> {
  const allSubmissions: TallySubmission[] = []
  let questions: TallyQuestion[] = []
  let page = 1
  let hasMore = true

  while (hasMore && page <= 20) {
    const url = `https://api.tally.so/forms/${formId}/submissions?page=${page}&limit=100`
    
    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    })

    if (!response.ok) {
      console.error(`❌ Tally API error (${response.status}):`, await response.text())
      return null
    }

    const data = await response.json()
    
    if (page === 1) {
      questions = data.questions || []
    }
    
    allSubmissions.push(...(data.submissions || []))
    hasMore = data.hasMore
    page++
  }

  return { questions, submissions: allSubmissions }
}

function extractCandidateInfo(
  submission: TallySubmission,
  questions: TallyQuestion[]
): { email: string | null; dni: string | null; phone: string | null; name: string | null } {
  const info = { 
    email: null as string | null, 
    dni: null as string | null, 
    phone: null as string | null,
    name: null as string | null
  }
  
  for (const response of submission.responses || []) {
    const question = questions.find(q => q.id === response.questionId)
    if (!question) continue
    
    const title = (question.title || '').toLowerCase()
    const answer = response.answer
    
    if (!answer || typeof answer !== 'string') continue
    
    if (title.includes('correo') || title.includes('email')) {
      info.email = answer.trim().toLowerCase()
    } else if (title.includes('dni') || title.includes('documento')) {
      info.dni = answer.replace(/\D/g, '')
    } else if (title.includes('teléfono') || title.includes('telefono') || title.includes('móvil')) {
      info.phone = answer.replace(/\D/g, '')
    } else if (title.includes('nombres') && !title.includes('apellido')) {
      info.name = answer.trim()
    }
  }
  
  return info
}

function extractFilesFromSubmission(
  submission: TallySubmission,
  questions: TallyQuestion[]
): TallyFile[] {
  const files: TallyFile[] = []
  
  const fileQuestions = questions.filter(q => 
    q.type === 'FILE_UPLOAD' || q.type === 'SIGNATURE'
  )
  
  for (const response of submission.responses || []) {
    const question = fileQuestions.find(q => q.id === response.questionId)
    if (!question) continue
    
    let fileList: TallyFile[] = []
    const answer = response.answer
    
    if (!answer) continue
    
    if (Array.isArray(answer)) {
      fileList = answer.filter((f): f is TallyFile => 
        f != null && typeof f === 'object' && 'url' in f
      )
    } else if (typeof answer === 'string') {
      try {
        const parsed = JSON.parse(answer)
        if (Array.isArray(parsed)) {
          fileList = parsed.filter((f): f is TallyFile => 
            f != null && typeof f === 'object' && 'url' in f
          )
        }
      } catch {
        // No es JSON válido
      }
    }
    
    for (const file of fileList) {
      files.push({
        ...file,
        name: file.name || 'archivo',
        mimeType: file.mimeType || 'application/octet-stream'
      })
    }
  }
  
  return files
}

// ============ GOOGLE DRIVE ============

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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

async function loadDriveSession(supabase: Supa, appName: string): Promise<{
  token: string
  rootFolderId: string
  refreshToken: string
} | null> {
  const { data: settings } = await supabase
    .from('app_settings')
    .select('google_drive_config')
    .eq('app_name', appName)
    .maybeSingle()

  if (!settings?.google_drive_config) return null

  const config = asConfig(settings.google_drive_config)
  const refreshToken = textOf(config.refreshToken) || textOf(config.refresh_token)
  const rootFolderId = textOf(config.rootFolderId) || textOf(config.root_folder_id)
  
  if (!refreshToken) return null
  
  const token = await refreshAccessToken(refreshToken)
  return { token, rootFolderId: rootFolderId || 'root', refreshToken }
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function sanitizeFolderName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_\- áéíóúñÁÉÍÓÚÑ]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 180) || 'Candidato'
}

async function findFolder(
  name: string,
  parentId: string,
  accessToken: string
): Promise<{ id: string; name: string } | null> {
  const q = `name='${escapeDriveQuery(name)}' and '${escapeDriveQuery(parentId)}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
  const url = 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)&pageSize=1&q=' + encodeURIComponent(q)
  
  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  })
  
  if (!response.ok) return null
  const data = await response.json()
  const folder = Array.isArray(data.files) ? data.files[0] : null
  if (!folder?.id) return null
  return { id: String(folder.id), name: textOf(folder.name) || name }
}

async function createFolder(
  name: string,
  parentId: string,
  accessToken: string
): Promise<{ id: string; name: string }> {
  const url = 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name'
  const response = await fetch(url, {
    method: 'POST',
    headers: { 
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  })
  
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`No se pudo crear la carpeta: ${error}`)
  }
  
  const folder = await response.json()
  return { id: String(folder.id), name: textOf(folder.name) || name }
}

async function ensureProcessFolder(
  supabase: Supa,
  processId: string,
  appName: string,
  processTitle: string,
  parentId: string,
  accessToken: string
): Promise<{ id: string; name: string }> {
  // Verificar si ya existe en BD
  const { data: process } = await supabase
    .from('processes')
    .select('google_drive_folder_id, google_drive_folder_name')
    .eq('id', processId)
    .eq('app_name', appName)
    .single()

  if (process?.google_drive_folder_id) {
    return { 
      id: process.google_drive_folder_id, 
      name: process.google_drive_folder_name || processTitle 
    }
  }

  // Buscar o crear en Drive
  let folder = await findFolder(processTitle, parentId, accessToken)
  if (!folder) {
    folder = await createFolder(processTitle, parentId, accessToken)
  }

  // Guardar en BD
  await supabase
    .from('processes')
    .update({
      google_drive_folder_id: folder.id,
      google_drive_folder_name: folder.name,
    })
    .eq('id', processId)
    .eq('app_name', appName)

  return folder
}

async function downloadFile(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const response = await fetch(url, { 
    redirect: 'follow', 
    signal: AbortSignal.timeout(30_000) 
  })
  
  if (!response.ok) {
    throw new Error(`No se pudo descargar el archivo: ${response.status}`)
  }
  
  const contentType = response.headers.get('content-type') || 'application/octet-stream'
  
  if (contentType.includes('text/html')) {
    throw new Error('El enlace del archivo ya no está disponible (expiró)')
  }
  
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length === 0) {
    throw new Error('El archivo llegó vacío')
  }
  
  return { bytes, contentType: contentType.split(';')[0] }
}

async function uploadFile(
  name: string,
  mime: string,
  bytes: Uint8Array,
  folderId: string,
  accessToken: string
): Promise<{ id: string; webViewLink: string }> {
  const boundary = `upload${crypto.randomUUID().replace(/-/g, '')}`
  const metadata = JSON.stringify({ name, parents: [folderId] })
  
  const encoder = new TextEncoder()
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`
  )
  const tail = encoder.encode(`\r\n--${boundary}--`)
  
  const body = new Uint8Array(head.length + bytes.length + tail.length)
  body.set(head, 0)
  body.set(bytes, head.length)
  body.set(tail, head.length + bytes.length)
  
  const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink'
  
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body
  })
  
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`No se pudo subir el archivo: ${error}`)
  }
  
  const file = await response.json()
  return {
    id: file.id,
    webViewLink: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`
  }
}

// ============ MAIN ============

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const { processId, appName, formId, dryRun = true, limit = 10 } = await req.json()

    if (!processId || !appName || !formId) {
      return json({ error: 'processId, appName y formId son requeridos' }, 400)
    }

    const tallyApiKey = Deno.env.get('TALLY_API_KEY')
    if (!tallyApiKey) {
      return json({ 
        error: 'TALLY_API_KEY no está configurado',
        help: 'Configura el secret: supabase secrets set TALLY_API_KEY=tu-api-key'
      }, 500)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !supabaseServiceKey) {
      return json({ error: 'Variables de entorno Supabase faltantes' }, 500)
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    console.log('🔄 Backfill de archivos de Tally')
    console.log(`   Proceso: ${processId}`)
    console.log(`   Form: ${formId}`)
    console.log(`   Dry run: ${dryRun}`)
    console.log(`   Límite: ${limit}`)

    // 1. Cargar sesión de Drive
    const driveSession = await loadDriveSession(supabase, appName)
    if (!driveSession) {
      return json({ error: 'Google Drive no está configurado' }, 500)
    }

    // 2. Obtener info del proceso
    const { data: processData } = await supabase
      .from('processes')
      .select('id, title')
      .eq('id', processId)
      .eq('app_name', appName)
      .single()

    if (!processData) {
      return json({ error: 'Proceso no encontrado' }, 404)
    }

    // 3. Obtener candidatos SIN carpeta Drive
    const { data: candidates, error: candError } = await supabase
      .from('candidates')
      .select('id, name, email, dni, phone')
      .eq('process_id', processId)
      .eq('app_name', appName)
      .eq('registration_origin', 'formulario')
      .is('google_drive_folder_id', null)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (candError) {
      return json({ error: 'Error obteniendo candidatos', details: candError.message }, 500)
    }

    console.log(`   Candidatos sin carpeta: ${candidates?.length || 0}`)

    if (!candidates?.length) {
      return json({ 
        success: true, 
        message: 'No hay candidatos pendientes de procesar',
        stats: { processed: 0, skipped: 0, errors: 0 }
      })
    }

    // 4. Obtener submissions de Tally
    console.log('   Obteniendo submissions de Tally...')
    const tallyData = await fetchAllTallySubmissions(formId, tallyApiKey)
    if (!tallyData) {
      return json({ error: 'Error obteniendo submissions de Tally' }, 500)
    }

    console.log(`   Submissions de Tally: ${tallyData.submissions.length}`)
    console.log(`   Questions FILE_UPLOAD: ${tallyData.questions.filter(q => q.type === 'FILE_UPLOAD').length}`)

    // 5. Crear mapa de submissions por email/dni/phone
    type SubmissionData = {
      submission: TallySubmission
      files: TallyFile[]
      info: ReturnType<typeof extractCandidateInfo>
    }
    
    const submissionMap = new Map<string, SubmissionData>()
    
    for (const submission of tallyData.submissions) {
      const info = extractCandidateInfo(submission, tallyData.questions)
      const files = extractFilesFromSubmission(submission, tallyData.questions)
      
      if (files.length === 0) continue
      
      const data: SubmissionData = { submission, files, info }
      
      if (info.email) submissionMap.set(`email:${info.email}`, data)
      if (info.dni) submissionMap.set(`dni:${info.dni}`, data)
      if (info.phone) {
        const phone9 = info.phone.slice(-9)
        submissionMap.set(`phone:${phone9}`, data)
      }
    }

    console.log(`   Submissions con archivos mapeados: ${submissionMap.size}`)

    // 6. Procesar candidatos
    const results = {
      processed: 0,
      skipped: 0,
      errors: [] as string[],
      details: [] as Array<{
        candidate: string
        status: string
        files?: number
        error?: string
      }>
    }

    // Asegurar carpeta del proceso
    let processFolder: { id: string; name: string } | null = null
    if (!dryRun) {
      processFolder = await ensureProcessFolder(
        supabase,
        processId,
        appName,
        processData.title,
        driveSession.rootFolderId,
        driveSession.token
      )
      console.log(`   Carpeta del proceso: ${processFolder.name} (${processFolder.id})`)
    }

    for (const candidate of candidates) {
      // Buscar submission correspondiente
      const emailKey = candidate.email ? `email:${candidate.email.trim().toLowerCase()}` : null
      const dniKey = candidate.dni ? `dni:${candidate.dni.replace(/\D/g, '')}` : null
      const phoneKey = candidate.phone ? `phone:${candidate.phone.replace(/\D/g, '').slice(-9)}` : null

      let found: SubmissionData | undefined
      if (emailKey) found = submissionMap.get(emailKey)
      if (!found && dniKey) found = submissionMap.get(dniKey)
      if (!found && phoneKey) found = submissionMap.get(phoneKey)

      if (!found) {
        results.skipped++
        results.details.push({
          candidate: candidate.name || candidate.email || candidate.id,
          status: 'no_submission_found'
        })
        continue
      }

      if (dryRun) {
        results.processed++
        results.details.push({
          candidate: candidate.name || candidate.email || candidate.id,
          status: 'would_process',
          files: found.files.length
        })
        continue
      }

      // Crear carpeta del candidato
      try {
        const folderName = sanitizeFolderName(candidate.name || 'Candidato')
        let candidateFolder = await findFolder(folderName, processFolder!.id, driveSession.token)
        
        if (!candidateFolder) {
          candidateFolder = await createFolder(folderName, processFolder!.id, driveSession.token)
        }

        // Guardar folder en BD
        await supabase
          .from('candidates')
          .update({
            google_drive_folder_id: candidateFolder.id,
            google_drive_folder_name: candidateFolder.name,
          })
          .eq('id', candidate.id)

        // Subir archivos
        let filesUploaded = 0
        for (const file of found.files) {
          try {
            const downloaded = await downloadFile(file.url)
            const uploaded = await uploadFile(
              file.name,
              file.mimeType || downloaded.contentType,
              downloaded.bytes,
              candidateFolder.id,
              driveSession.token
            )

            // Registrar en BD
            await supabase.from('attachments').insert({
              id: crypto.randomUUID(),
              candidate_id: candidate.id,
              name: file.name,
              url: uploaded.webViewLink,
              type: file.mimeType || downloaded.contentType,
              size: downloaded.bytes.length,
              uploaded_at: new Date().toISOString(),
              app_name: appName,
            })

            filesUploaded++
          } catch (fileError) {
            const msg = fileError instanceof Error ? fileError.message : String(fileError)
            console.error(`   ❌ Archivo ${file.name}:`, msg)
          }
        }

        results.processed++
        results.details.push({
          candidate: candidate.name || candidate.email || candidate.id,
          status: 'success',
          files: filesUploaded
        })
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        results.errors.push(`${candidate.name}: ${msg}`)
        results.details.push({
          candidate: candidate.name || candidate.email || candidate.id,
          status: 'error',
          error: msg
        })
      }
    }

    return json({
      success: true,
      dryRun,
      stats: {
        totalCandidates: candidates.length,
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
