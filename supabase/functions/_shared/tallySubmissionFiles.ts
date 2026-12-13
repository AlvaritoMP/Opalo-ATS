/**
 * Archivos de un envío de Tally → carpeta del candidato en Drive + fila en attachments.
 * La URL que manda Tally caduca, así que el archivo se baja en el mismo webhook.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

const MAX_FILE_BYTES = 20 * 1024 * 1024

const CV_ALIASES = ['cv', 'curriculum', 'curriculum vitae', 'curriculo', 'hoja de vida', 'resume']

export interface TallyUploadedFile {
  fieldLabel: string
  name: string
  url: string
  mimeType: string
  size: number
}

export interface TallyFileStoreResult {
  saved: number
  skipped: number
  warnings: string[]
}

type DriveFile = {
  id: string
  name: string
  mimeType?: string
  webViewLink?: string
  size?: string
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export function normalizeMatchKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

function isFileUploadType(type: unknown): boolean {
  const normalized = textOf(type).toUpperCase().replace(/[\s-]+/g, '_')
  return normalized === 'FILE_UPLOAD' || normalized === 'FILE' || normalized === 'SIGNATURE'
}

function fileFromValue(value: unknown): Omit<TallyUploadedFile, 'fieldLabel'> | null {
  if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) {
    const url = value.trim()
    let name = 'archivo'
    try {
      const pathName = decodeURIComponent(new URL(url).pathname.split('/').pop() || '')
      if (pathName) name = pathName
    } catch {
      name = 'archivo'
    }
    return { name, url, mimeType: 'application/octet-stream', size: 0 }
  }
  const row = asRecord(value)
  if (!row) return null
  const url = textOf(row.url)
  if (!/^https?:\/\//i.test(url)) return null
  const mimeType = textOf(row.mimeType) || textOf(row.mime_type) || textOf(row.contentType) || 'application/octet-stream'
  const rawName = textOf(row.name) || textOf(row.filename)
  let name = rawName
  if (!name) {
    try {
      const pathName = decodeURIComponent(new URL(url).pathname.split('/').pop() || '')
      name = pathName || 'archivo'
    } catch {
      name = 'archivo'
    }
  }
  const size = typeof row.size === 'number' && Number.isFinite(row.size) ? row.size : 0
  return { name, url, mimeType, size }
}

export function extractTallyUploadedFiles(tallyData: unknown): TallyUploadedFile[] {
  const tally = asRecord(tallyData)
  const data = asRecord(tally?.data)
  const fields = Array.isArray(data?.fields) ? data.fields : Array.isArray(tally?.fields) ? tally.fields : []
  const files: TallyUploadedFile[] = []

  console.log(`📁 Tally: ${fields.length} campos recibidos`)

  const fileTypeFields: string[] = []

  for (const field of fields) {
    const row = asRecord(field)
    if (!row) continue

    const fieldType = textOf(row.type)
    const fieldLabel = textOf(row.label) || textOf(row.title) || 'Campo'

    if (!isFileUploadType(fieldType)) {
      const upperType = fieldType.toUpperCase()
      if (upperType.includes('FILE') || upperType.includes('UPLOAD') || upperType.includes('ATTACH') || upperType.includes('DOCUMENT')) {
        console.log(`⚠️ Tally: Campo "${fieldLabel}" tiene tipo "${fieldType}" no reconocido como archivo`)
        fileTypeFields.push(`${fieldLabel}:${fieldType}`)
      }
      continue
    }

    console.log(`📎 Tally: Campo de archivo encontrado: "${fieldLabel}" (${fieldType})`)

    const values = Array.isArray(row.value) ? row.value : row.value == null ? [] : [row.value]
    console.log(`   └─ ${values.length} archivo(s) en el campo`)

    if (values.length === 0) {
      console.log(`   └─ ℹ️ El postulante no subió archivo en este campo`)
    }

    for (const value of values) {
      const file = fileFromValue(value)
      if (file) {
        console.log(`   └─ Archivo extraído: ${file.name} (${file.size} bytes)`)
        files.push({ ...file, fieldLabel })
      } else {
        console.log(`   └─ ⚠️ No se pudo extraer archivo del valor:`, JSON.stringify(value).slice(0, 200))
      }
    }
  }

  console.log(`📁 Tally: Total de archivos extraídos: ${files.length}`)

  if (files.length === 0 && fields.length > 0) {
    const allTypes = fields.map((f) => {
      const r = asRecord(f)
      return r ? `${textOf(r.label)}:${textOf(r.type)}` : 'unknown'
    })
    console.log(`📋 Tally: Tipos de campos en el formulario: ${allTypes.join(', ')}`)
    if (fileTypeFields.length > 0) {
      console.log(`⚠️ Tally: Campos tipo archivo no reconocidos: ${fileTypeFields.join(', ')}`)
    }
  }

  return files
}

function containsPhrase(haystack: string, needle: string): boolean {
  if (!needle) return false
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(haystack)
}

function isCvKey(value: string): boolean {
  return CV_ALIASES.some((alias) => value === alias || containsPhrase(value, alias))
}

/** La categoría del proceso cuyo nombre coincide con el título de la pregunta. */
export function matchDocumentCategory(
  fieldLabel: string,
  categories: { id: string; name: string }[]
): string | null {
  const label = normalizeMatchKey(fieldLabel)
  if (!label || categories.length === 0) return null

  const exact = categories.find((category) => normalizeMatchKey(category.name) === label)
  if (exact) return exact.id

  const contained = categories
    .map((category) => ({ category, name: normalizeMatchKey(category.name) }))
    .filter((item) => item.name.length >= 2 && containsPhrase(label, item.name))
    .sort((a, b) => b.name.length - a.name.length)
  if (contained[0]) return contained[0].category.id

  if (!isCvKey(label)) return null
  const cv = categories
    .map((category) => ({ category, name: normalizeMatchKey(category.name) }))
    .filter((item) => isCvKey(item.name))
    .sort((a, b) => Number(b.name === 'cv') - Number(a.name === 'cv') || a.name.length - b.name.length)
  return cv[0]?.category.id || null
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim()
  return (cleaned || 'archivo').slice(0, 180)
}

function splitExt(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return { base: name, ext: '' }
  return { base: name.slice(0, dot), ext: name.slice(dot) }
}

function uniqueFileName(name: string, taken: Set<string>): string {
  const clean = safeFileName(name)
  if (!taken.has(clean.toLowerCase())) {
    taken.add(clean.toLowerCase())
    return clean
  }
  const { base, ext } = splitExt(clean)
  let n = 2
  let next = `${base} (${n})${ext}`
  while (taken.has(next.toLowerCase())) {
    n += 1
    next = `${base} (${n})${ext}`
  }
  taken.add(next.toLowerCase())
  return next
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function driveFolderName(name: string): string {
  const sanitized = name.replace(/[^a-zA-Z0-9_\- ]/g, '_').replace(/\s+/g, ' ').trim()
  return (sanitized || 'Candidato').slice(0, 180)
}

function asConfig(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return asRecord(parsed) || {}
    } catch {
      return {}
    }
  }
  return asRecord(value) || {}
}

async function refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID') || ''
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET') || ''
  if (!clientId || !clientSecret) {
    throw new Error('Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en la función.')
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
    throw new Error('No se pudo usar la conexión de Google Drive. Vuelva a conectarla en Configuración.')
  }
  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 3600
  return { accessToken, expiresIn }
}

async function driveFetch(
  url: string,
  accessToken: string,
  renew: () => Promise<string>,
  init?: RequestInit
): Promise<{ response: Response; token: string }> {
  let token = accessToken
  const send = (current: string) => {
    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${current}`)
    return fetch(url, { ...init, headers })
  }
  let response = await send(token)
  if (response.status === 401) {
    token = await renew()
    response = await send(token)
  }
  return { response, token }
}

async function readDriveError(response: Response): Promise<string> {
  const body = await response.text().catch(() => '')
  return body.replace(/\s+/g, ' ').slice(0, 240)
}

async function loadDriveSession(
  supabase: Supa,
  appName: string
): Promise<{ token: string; renew: () => Promise<string>; rootFolderId: string } | null> {
  const settingsQuery = await supabase
    .from('app_settings')
    .select('id, google_drive_config')
    .eq('app_name', appName)
    .maybeSingle()
  if (settingsQuery.error || !settingsQuery.data) return null

  const config = asConfig(settingsQuery.data.google_drive_config)
  const refreshToken = textOf(config.refreshToken) || textOf(config.refresh_token)
  let accessToken = textOf(config.accessToken) || textOf(config.access_token)
  const expiry = Date.parse(textOf(config.tokenExpiry) || textOf(config.token_expiry))
  const fresh = Boolean(accessToken) && Number.isFinite(expiry) && expiry > Date.now() + 60_000
  const rootFolderId = textOf(config.rootFolderId) || textOf(config.root_folder_id)

  const renew = async () => {
    if (!refreshToken) {
      throw new Error('No se pudo usar la conexión de Google Drive. Vuelva a conectarla en Configuración.')
    }
    const refreshed = await refreshAccessToken(refreshToken)
    accessToken = refreshed.accessToken
    await supabase
      .from('app_settings')
      .update({
        google_drive_config: {
          ...config,
          connected: true,
          accessToken,
          refreshToken,
          tokenExpiry: new Date(Date.now() + refreshed.expiresIn * 1000).toISOString(),
        },
      })
      .eq('id', settingsQuery.data.id)
    return accessToken
  }

  if (!fresh) {
    if (!refreshToken) return null
    accessToken = await renew()
  }

  return { token: accessToken, renew, rootFolderId }
}

async function findFolder(
  name: string,
  parentId: string,
  accessToken: string,
  renew: () => Promise<string>
): Promise<{ id: string; name: string; token: string } | null> {
  const q = `name='${escapeDriveQuery(name)}' and '${escapeDriveQuery(parentId)}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
  const url =
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)&pageSize=1&q=' +
    encodeURIComponent(q)
  const { response, token } = await driveFetch(url, accessToken, renew)
  if (!response.ok) throw new Error(`No se pudo buscar la carpeta (${response.status})`)
  const data = await response.json()
  const folder = Array.isArray(data.files) ? data.files[0] : null
  if (!folder?.id) return null
  return { id: String(folder.id), name: textOf(folder.name) || name, token }
}

async function createFolder(
  name: string,
  parentId: string,
  accessToken: string,
  renew: () => Promise<string>
): Promise<{ id: string; name: string; token: string }> {
  const url = 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name'
  const { response, token } = await driveFetch(url, accessToken, renew, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  })
  if (!response.ok) throw new Error(`No se pudo crear la carpeta (${response.status}): ${await readDriveError(response)}`)
  const folder = await response.json()
  return { id: String(folder.id), name: textOf(folder.name) || name, token }
}

async function ensureFolder(
  name: string,
  parentId: string,
  existingId: string,
  accessToken: string,
  renew: () => Promise<string>
): Promise<{ id: string; name: string; created: boolean; token: string }> {
  let token = accessToken
  if (existingId) {
    const url = `https://www.googleapis.com/drive/v3/files/${existingId}?supportsAllDrives=true&fields=id,name,trashed`
    const checked = await driveFetch(url, token, renew)
    token = checked.token
    if (checked.response.ok) {
      const folder = await checked.response.json()
      if (!folder.trashed && folder.id) {
        return { id: String(folder.id), name: textOf(folder.name) || name, created: false, token }
      }
    }
  }

  const found = await findFolder(name, parentId, token, renew)
  if (found) return { ...found, created: false }
  const created = await createFolder(name, parentId, token, renew)
  return { ...created, created: true }
}

async function findFileByName(
  name: string,
  folderId: string,
  accessToken: string,
  renew: () => Promise<string>
): Promise<{ file: DriveFile | null; token: string }> {
  const q = `name='${escapeDriveQuery(name)}' and '${escapeDriveQuery(folderId)}' in parents and trashed=false`
  const url =
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,webViewLink,size)&pageSize=1&q=' +
    encodeURIComponent(q)
  const { response, token } = await driveFetch(url, accessToken, renew)
  if (!response.ok) return { file: null, token }
  const data = await response.json()
  const file = Array.isArray(data.files) ? (data.files[0] as DriveFile) : null
  return { file: file?.id ? file : null, token }
}

function multipartBody(metadata: Record<string, unknown>, bytes: Uint8Array, mime: string): { body: Uint8Array; contentType: string } {
  const boundary = `tally${crypto.randomUUID().replace(/-/g, '')}`
  const encoder = new TextEncoder()
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`
  )
  const tail = encoder.encode(`\r\n--${boundary}--`)
  const body = new Uint8Array(head.length + bytes.length + tail.length)
  body.set(head, 0)
  body.set(bytes, head.length)
  body.set(tail, head.length + bytes.length)
  return { body, contentType: `multipart/related; boundary=${boundary}` }
}

async function uploadBytes(
  name: string,
  mime: string,
  bytes: Uint8Array,
  folderId: string,
  accessToken: string,
  renew: () => Promise<string>
): Promise<{ file: DriveFile; token: string }> {
  const payload = multipartBody({ name, parents: [folderId] }, bytes, mime || 'application/octet-stream')
  const url =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink,size'
  const { response, token } = await driveFetch(url, accessToken, renew, {
    method: 'POST',
    headers: { 'Content-Type': payload.contentType },
    body: payload.body,
  })
  if (!response.ok) throw new Error(`No se pudo subir ${name} (${response.status}): ${await readDriveError(response)}`)
  return { file: (await response.json()) as DriveFile, token }
}

async function downloadTallyFile(file: TallyUploadedFile): Promise<{ bytes: Uint8Array; mime: string }> {
  console.log(`⬇️ Descargando archivo: ${file.name} desde ${file.url.slice(0, 80)}...`)

  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${file.name} supera el tamaño máximo de 20 MB`)
  }

  const response = await fetch(file.url, { redirect: 'follow', signal: AbortSignal.timeout(25_000) })

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '')
    console.error(`❌ Error descargando ${file.name}: HTTP ${response.status}`, errorBody.slice(0, 200))
    throw new Error(`Tally no entregó ${file.name} (${response.status})`)
  }

  const announced = Number(response.headers.get('content-length') || 0)
  if (announced > MAX_FILE_BYTES) throw new Error(`${file.name} supera el tamaño máximo de 20 MB`)

  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  console.log(`   └─ Content-Type: ${contentType}, Content-Length: ${announced}`)

  if (contentType.includes('text/html')) {
    const preview = await response.text().catch(() => '')
    console.error(`❌ El enlace devolvió HTML en lugar del archivo:`, preview.slice(0, 300))
    throw new Error(`El enlace de ${file.name} ya no está disponible`)
  }

  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length === 0) throw new Error(`${file.name} llegó vacío`)
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`${file.name} supera el tamaño máximo de 20 MB`)

  console.log(`   └─ Descargado: ${bytes.length} bytes`)

  const mime = file.mimeType && file.mimeType !== 'application/octet-stream' ? file.mimeType : contentType.split(';')[0] || file.mimeType
  return { bytes, mime: mime || 'application/octet-stream' }
}

export async function storeTallySubmissionFiles(
  supabase: Supa,
  params: {
    tallyData: unknown
    processId: string
    candidateId: string
    appName: string
    candidateName: string
  }
): Promise<TallyFileStoreResult> {
  const result: TallyFileStoreResult = { saved: 0, skipped: 0, warnings: [] }
  const files = extractTallyUploadedFiles(params.tallyData)

  if (files.length === 0) {
    console.log('📁 No se encontraron archivos en el envío de Tally')
    return result
  }

  console.log(`📁 Se encontraron ${files.length} archivo(s) para guardar en Drive`)

  try {
    const session = await loadDriveSession(supabase, params.appName)
    if (!session) {
      result.warnings.push('Google Drive no está conectado. La ficha se creó y los archivos del formulario no se guardaron.')
      return result
    }

    const processQuery = await supabase
      .from('processes')
      .select('id, title, google_drive_folder_id, google_drive_folder_name')
      .eq('id', params.processId)
      .eq('app_name', params.appName)
      .maybeSingle()
    if (processQuery.error || !processQuery.data) {
      result.warnings.push('No se pudo leer el proceso para guardar los archivos.')
      return result
    }

    const processTitle = textOf(processQuery.data.title) || 'Proceso'
    const parentId = session.rootFolderId || 'root'
    let token = session.token
    const processFolder = await ensureFolder(
      processTitle,
      parentId,
      textOf(processQuery.data.google_drive_folder_id),
      token,
      session.renew
    )
    token = processFolder.token
    if (processFolder.created || processFolder.id !== textOf(processQuery.data.google_drive_folder_id)) {
      await supabase
        .from('processes')
        .update({
          google_drive_folder_id: processFolder.id,
          google_drive_folder_name: processFolder.name,
        })
        .eq('id', params.processId)
        .eq('app_name', params.appName)
    }

    const candidateQuery = await supabase
      .from('candidates')
      .select('id, name, google_drive_folder_id')
      .eq('id', params.candidateId)
      .maybeSingle()
    const candidateName = textOf(candidateQuery.data?.name) || params.candidateName || 'Candidato'
    const candidateFolder = await ensureFolder(
      driveFolderName(candidateName),
      processFolder.id,
      textOf(candidateQuery.data?.google_drive_folder_id),
      token,
      session.renew
    )
    token = candidateFolder.token
    if (candidateFolder.id !== textOf(candidateQuery.data?.google_drive_folder_id)) {
      await supabase
        .from('candidates')
        .update({
          google_drive_folder_id: candidateFolder.id,
          google_drive_folder_name: candidateFolder.name,
        })
        .eq('id', params.candidateId)
    }

    const categoriesQuery = await supabase
      .from('document_categories')
      .select('id, name')
      .eq('process_id', params.processId)
      .eq('app_name', params.appName)
    const categories = (categoriesQuery.data || []) as { id: string; name: string }[]

    const existingQuery = await supabase
      .from('attachments')
      .select('name, size')
      .eq('candidate_id', params.candidateId)
      .is('comment_id', null)
      .eq('app_name', params.appName)
    const existing = (existingQuery.data || []) as { name?: string; size?: number }[]
    const taken = new Set(existing.map((row) => textOf(row.name).toLowerCase()).filter(Boolean))

    for (const file of files) {
      const originalName = safeFileName(file.name)
      const sameDocument = (size: number) =>
        existing.some((row) => textOf(row.name).toLowerCase() === originalName.toLowerCase() && Number(row.size) === size)
      if (file.size > 0 && sameDocument(file.size)) {
        result.skipped += 1
        continue
      }

      try {
        const downloaded = await downloadTallyFile(file)
        if (sameDocument(downloaded.bytes.length)) {
          result.skipped += 1
          continue
        }
        let fileName = uniqueFileName(file.name, taken)
        const found = await findFileByName(fileName, candidateFolder.id, token, session.renew)
        token = found.token
        let uploaded = found.file
        const sameBytes = uploaded && Number(uploaded.size || 0) === downloaded.bytes.length
        if (!uploaded || !sameBytes) {
          if (uploaded && !sameBytes) fileName = uniqueFileName(file.name, taken)
          const stored = await uploadBytes(fileName, downloaded.mime, downloaded.bytes, candidateFolder.id, token, session.renew)
          uploaded = stored.file
          token = stored.token
        }

        const url = textOf(uploaded.webViewLink) || `https://drive.google.com/file/d/${uploaded.id}/view`
        const { error } = await supabase.from('attachments').insert({
          id: crypto.randomUUID(),
          candidate_id: params.candidateId,
          process_id: params.processId,
          name: fileName,
          url,
          type: downloaded.mime,
          size: downloaded.bytes.length,
          category: matchDocumentCategory(file.fieldLabel, categories),
          uploaded_at: new Date().toISOString(),
          comment_id: null,
          app_name: params.appName,
        })
        if (error) throw new Error(error.message || 'No se pudo registrar el documento')
        existing.push({ name: fileName, size: downloaded.bytes.length })
        result.saved += 1
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error('❌ Archivo de Tally:', file.name, message)
        result.warnings.push(`${file.fieldLabel}: ${message}`)
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('❌ No se guardaron los archivos de Tally:', message)
    result.warnings.push(message)
  }

  return result
}
