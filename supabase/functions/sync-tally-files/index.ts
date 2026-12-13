/**
 * Edge Function para sincronizar archivos de Tally con Google Drive
 * 
 * Esta función obtiene los submissions de Tally via API y sube los archivos
 * a Google Drive para los candidatos que no tienen archivos.
 * 
 * Requiere: TALLY_API_KEY en los secrets de Supabase
 * 
 * Uso:
 * POST /sync-tally-files
 * Body: { "processId": "...", "appName": "...", "formId": "...", "dryRun": true }
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { storeTallySubmissionFiles } from '../_shared/tallySubmissionFiles.ts'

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

async function fetchTallySubmissions(formId: string, apiKey: string, page = 1): Promise<{
  questions: TallyQuestion[]
  submissions: TallySubmission[]
  hasMore: boolean
} | null> {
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

  return response.json()
}

function extractFilesFromSubmission(
  submission: TallySubmission,
  questions: TallyQuestion[]
): Array<{ fieldLabel: string; files: TallyFile[] }> {
  const result: Array<{ fieldLabel: string; files: TallyFile[] }> = []
  
  const fileQuestions = questions.filter(q => q.type === 'FILE_UPLOAD')
  
  for (const response of submission.responses || []) {
    const question = fileQuestions.find(q => q.id === response.questionId)
    if (!question) continue
    
    let fileList: TallyFile[] = []
    const answer = response.answer
    
    if (!answer) continue
    
    if (Array.isArray(answer)) {
      fileList = answer.filter((f: unknown): f is TallyFile => 
        f != null && typeof f === 'object' && 'url' in f
      )
    } else if (typeof answer === 'string') {
      try {
        const parsed = JSON.parse(answer)
        if (Array.isArray(parsed)) {
          fileList = parsed.filter((f: unknown): f is TallyFile => 
            f != null && typeof f === 'object' && 'url' in f
          )
        }
      } catch {
        // No es JSON válido
      }
    }
    
    if (fileList.length > 0) {
      result.push({
        fieldLabel: question.title || 'Archivo',
        files: fileList
      })
    }
  }
  
  return result
}

function extractCandidateInfo(
  submission: TallySubmission,
  questions: TallyQuestion[]
): { email: string | null; dni: string | null; phone: string | null } {
  const info = { email: null as string | null, dni: null as string | null, phone: null as string | null }
  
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
    }
  }
  
  return info
}

function buildTallyPayloadFromSubmission(
  submission: TallySubmission,
  questions: TallyQuestion[]
): { data: { fields: Array<{ label: string; type: string; value: unknown }> } } {
  const fields = submission.responses.map(response => {
    const question = questions.find(q => q.id === response.questionId)
    return {
      label: question?.title || '',
      type: question?.type || 'INPUT_TEXT',
      value: response.answer
    }
  })
  
  return { data: { fields } }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const { processId, appName, formId, dryRun = true, limit = 50 } = await req.json()

    if (!processId || !appName || !formId) {
      return json({ error: 'processId, appName y formId son requeridos' }, 400)
    }

    const tallyApiKey = Deno.env.get('TALLY_API_KEY')
    if (!tallyApiKey) {
      return json({ 
        error: 'TALLY_API_KEY no está configurado',
        help: 'Configura el secret en Supabase: supabase secrets set TALLY_API_KEY=tu-api-key'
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

    console.log('🔄 Iniciando sincronización de archivos de Tally')
    console.log(`   Proceso: ${processId}`)
    console.log(`   Form: ${formId}`)
    console.log(`   Dry run: ${dryRun}`)

    // Paso 1: Obtener candidatos sin archivos
    const { data: candidates, error: candError } = await supabase
      .from('candidates')
      .select('id, name, email, dni, phone, created_at')
      .eq('process_id', processId)
      .eq('app_name', appName)
      .eq('registration_origin', 'formulario')
      .order('created_at', { ascending: false })
      .limit(limit)

    if (candError) {
      return json({ error: 'Error obteniendo candidatos', details: candError.message }, 500)
    }

    const candidateIds = candidates?.map(c => c.id) || []
    const { data: attachments } = await supabase
      .from('attachments')
      .select('candidate_id')
      .in('candidate_id', candidateIds)

    const candidatesWithFiles = new Set(attachments?.map(a => a.candidate_id) || [])
    const candidatesWithoutFiles = (candidates || []).filter(c => !candidatesWithFiles.has(c.id))

    console.log(`   Candidatos sin archivos: ${candidatesWithoutFiles.length}`)

    // Paso 2: Obtener submissions de Tally
    let allSubmissions: TallySubmission[] = []
    let questions: TallyQuestion[] = []
    let page = 1
    let hasMore = true

    while (hasMore) {
      const data = await fetchTallySubmissions(formId, tallyApiKey, page)
      if (!data) {
        return json({ error: 'Error obteniendo submissions de Tally' }, 500)
      }
      
      if (page === 1) {
        questions = data.questions || []
      }
      
      allSubmissions.push(...(data.submissions || []))
      hasMore = data.hasMore
      page++
      
      if (page > 10) break // Limitar a 1000 submissions máximo
    }

    console.log(`   Submissions de Tally: ${allSubmissions.length}`)

    // Paso 3: Mapear submissions a candidatos
    type SubmissionData = {
      submission: TallySubmission
      files: Array<{ fieldLabel: string; files: TallyFile[] }>
      info: ReturnType<typeof extractCandidateInfo>
    }
    
    const submissionMap = new Map<string, SubmissionData>()
    
    for (const submission of allSubmissions) {
      const info = extractCandidateInfo(submission, questions)
      const fileGroups = extractFilesFromSubmission(submission, questions)
      
      if (fileGroups.length === 0) continue
      
      const data: SubmissionData = { submission, files: fileGroups, info }
      
      if (info.email) submissionMap.set(`email:${info.email}`, data)
      if (info.dni) submissionMap.set(`dni:${info.dni}`, data)
      if (info.phone) {
        const phone9 = info.phone.slice(-9)
        submissionMap.set(`phone:${phone9}`, data)
      }
    }

    // Paso 4: Procesar archivos faltantes
    const results = {
      processed: 0,
      skipped: 0,
      errors: [] as string[],
      details: [] as Array<{
        candidate: string
        files: number
        status: string
      }>
    }

    for (const candidate of candidatesWithoutFiles) {
      const emailKey = candidate.email ? `email:${candidate.email.trim().toLowerCase()}` : null
      const dniKey = candidate.dni ? `dni:${candidate.dni.replace(/\D/g, '')}` : null
      const phoneKey = candidate.phone ? `phone:${candidate.phone.replace(/\D/g, '').slice(-9)}` : null

      let found: SubmissionData | undefined
      if (emailKey) found = submissionMap.get(emailKey)
      if (!found && dniKey) found = submissionMap.get(dniKey)
      if (!found && phoneKey) found = submissionMap.get(phoneKey)

      if (!found) {
        results.skipped++
        continue
      }

      const totalFiles = found.files.reduce((sum, g) => sum + g.files.length, 0)

      if (dryRun) {
        results.details.push({
          candidate: candidate.name || candidate.email || candidate.id,
          files: totalFiles,
          status: 'would_process'
        })
        results.processed++
        continue
      }

      // Construir el payload de Tally y procesar archivos
      const tallyPayload = buildTallyPayloadFromSubmission(found.submission, questions)
      
      try {
        const docResult = await storeTallySubmissionFiles(supabase, {
          tallyData: tallyPayload,
          processId,
          candidateId: candidate.id,
          appName,
          candidateName: candidate.name || 'Candidato',
        })

        results.details.push({
          candidate: candidate.name || candidate.email || candidate.id,
          files: docResult.saved,
          status: docResult.warnings.length > 0 ? `partial: ${docResult.warnings.join('; ')}` : 'success'
        })
        
        if (docResult.saved > 0) {
          results.processed++
        } else {
          results.errors.push(`${candidate.name}: ${docResult.warnings.join(', ')}`)
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        results.errors.push(`${candidate.name}: ${msg}`)
      }
    }

    return json({
      success: true,
      dryRun,
      stats: {
        candidatesWithoutFiles: candidatesWithoutFiles.length,
        submissionsWithFiles: submissionMap.size,
        processed: results.processed,
        skipped: results.skipped,
        errors: results.errors.length
      },
      details: results.details.slice(0, 20),
      errors: results.errors.slice(0, 10)
    })

  } catch (error) {
    console.error('❌ Error:', error)
    return json(
      { error: 'Error interno', message: error instanceof Error ? error.message : String(error) },
      500
    )
  }
})
