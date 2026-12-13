/**
 * Script para sincronizar archivos de Tally con Google Drive
 * 
 * Este script:
 * 1. Obtiene los submissions de Tally via API
 * 2. Para cada candidato sin archivos, busca su submission correspondiente
 * 3. Descarga y sube los archivos a Google Drive
 * 
 * Requiere: TALLY_API_KEY en las variables de entorno
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmaGlpcGx4cXRvZHF4dm1zd29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI4Njg4MTYsImV4cCI6MjA3ODQ0NDgxNn0.r9YmrHHajLsd5YHUkPnmD7UazpvmsW0TfqC5jy0_3ZU';

const TALLY_FORM_ID = 'o9ABQ5';
const TALLY_API_KEY = process.env.TALLY_API_KEY;

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function fetchTallySubmissions(page = 1) {
  if (!TALLY_API_KEY) {
    console.error('❌ TALLY_API_KEY no está configurada');
    console.log('\nPara obtener un API key de Tally:');
    console.log('1. Ve a https://tally.so/settings/api');
    console.log('2. Genera un nuevo API key');
    console.log('3. Ejecuta: TALLY_API_KEY="tu-key" node scripts/sync-tally-files.mjs');
    return null;
  }

  const url = `https://api.tally.so/forms/${TALLY_FORM_ID}/submissions?page=${page}&limit=100`;
  
  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${TALLY_API_KEY}`,
      'Content-Type': 'application/json'
    }
  });

  if (!response.ok) {
    const error = await response.text();
    console.error(`❌ Error de Tally API (${response.status}):`, error);
    return null;
  }

  return response.json();
}

function extractFilesFromSubmission(submission, questions) {
  const files = [];
  
  // Encontrar las preguntas de tipo FILE_UPLOAD
  const fileQuestions = questions.filter(q => q.type === 'FILE_UPLOAD');
  
  for (const response of submission.responses || []) {
    const question = fileQuestions.find(q => q.id === response.questionId);
    if (!question) continue;
    
    // answer puede ser un array de archivos o un archivo individual
    let fileList = response.answer;
    if (!fileList) continue;
    
    if (!Array.isArray(fileList)) {
      try {
        fileList = JSON.parse(fileList);
      } catch {
        continue;
      }
    }
    
    if (!Array.isArray(fileList)) fileList = [fileList];
    
    for (const file of fileList) {
      if (file && file.url) {
        files.push({
          name: file.name || 'archivo',
          url: file.url,
          mimeType: file.mimeType || 'application/octet-stream',
          size: file.size || 0,
          fieldLabel: question.title || 'Archivo'
        });
      }
    }
  }
  
  return files;
}

function extractCandidateInfo(submission, questions) {
  const info = { email: null, dni: null, name: null, phone: null };
  
  for (const response of submission.responses || []) {
    const question = questions.find(q => q.id === response.questionId);
    if (!question) continue;
    
    const title = (question.title || '').toLowerCase();
    const answer = response.answer;
    
    if (!answer || typeof answer !== 'string') continue;
    
    if (title.includes('correo') || title.includes('email')) {
      info.email = answer.trim().toLowerCase();
    } else if (title.includes('dni') || title.includes('documento')) {
      info.dni = answer.replace(/\D/g, '');
    } else if (title.includes('nombres') && !title.includes('apellido')) {
      info.name = answer.trim();
    } else if (title.includes('teléfono') || title.includes('telefono') || title.includes('móvil')) {
      info.phone = answer.replace(/\D/g, '');
    }
  }
  
  return info;
}

async function main() {
  const processId = 'e1fb325d-068b-4dc7-9cb7-29ecd72200b5';
  
  console.log('🔄 Iniciando sincronización de archivos de Tally...\n');

  // Paso 1: Obtener candidatos sin archivos
  console.log('📋 Obteniendo candidatos sin archivos...');
  
  const { data: candidates, error: candError } = await supabase
    .from('candidates')
    .select('id, name, email, dni, phone, created_at')
    .eq('process_id', processId)
    .eq('registration_origin', 'formulario')
    .order('created_at', { ascending: false });

  if (candError) {
    console.error('❌ Error obteniendo candidatos:', candError.message);
    return;
  }

  // Obtener candidatos que ya tienen archivos
  const candidateIds = candidates.map(c => c.id);
  const { data: attachments } = await supabase
    .from('attachments')
    .select('candidate_id')
    .in('candidate_id', candidateIds);

  const candidatesWithFiles = new Set(attachments?.map(a => a.candidate_id) || []);
  const candidatesWithoutFiles = candidates.filter(c => !candidatesWithFiles.has(c.id));

  console.log(`   Total candidatos: ${candidates.length}`);
  console.log(`   Con archivos: ${candidatesWithFiles.size}`);
  console.log(`   Sin archivos: ${candidatesWithoutFiles.length}\n`);

  if (candidatesWithoutFiles.length === 0) {
    console.log('✅ Todos los candidatos ya tienen archivos.');
    return;
  }

  // Paso 2: Obtener submissions de Tally
  console.log('📥 Obteniendo submissions de Tally...');
  
  let allSubmissions = [];
  let questions = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    const data = await fetchTallySubmissions(page);
    if (!data) return;
    
    if (page === 1) {
      questions = data.questions || [];
      console.log(`   Questions: ${questions.length}`);
      console.log(`   FILE_UPLOAD questions: ${questions.filter(q => q.type === 'FILE_UPLOAD').length}`);
    }
    
    allSubmissions.push(...(data.submissions || []));
    hasMore = data.hasMore;
    page++;
    
    console.log(`   Página ${page - 1}: ${data.submissions?.length || 0} submissions`);
  }

  console.log(`   Total submissions: ${allSubmissions.length}\n`);

  // Paso 3: Mapear submissions a candidatos
  console.log('🔗 Mapeando submissions a candidatos...');
  
  const submissionMap = new Map();
  
  for (const submission of allSubmissions) {
    const info = extractCandidateInfo(submission, questions);
    const files = extractFilesFromSubmission(submission, questions);
    
    if (files.length === 0) continue;
    
    // Crear múltiples keys para buscar el candidato
    if (info.email) submissionMap.set(`email:${info.email}`, { submission, files, info });
    if (info.dni) submissionMap.set(`dni:${info.dni}`, { submission, files, info });
    if (info.phone) {
      const phone9 = info.phone.slice(-9);
      submissionMap.set(`phone:${phone9}`, { submission, files, info });
    }
  }

  console.log(`   Submissions con archivos mapeados: ${submissionMap.size}\n`);

  // Paso 4: Encontrar archivos faltantes
  console.log('🔍 Buscando archivos faltantes para candidatos...\n');
  
  let matched = 0;
  let notMatched = 0;
  const toProcess = [];

  for (const candidate of candidatesWithoutFiles) {
    const emailKey = candidate.email ? `email:${candidate.email.trim().toLowerCase()}` : null;
    const dniKey = candidate.dni ? `dni:${candidate.dni.replace(/\D/g, '')}` : null;
    const phoneKey = candidate.phone ? `phone:${candidate.phone.replace(/\D/g, '').slice(-9)}` : null;

    let found = null;
    if (emailKey) found = submissionMap.get(emailKey);
    if (!found && dniKey) found = submissionMap.get(dniKey);
    if (!found && phoneKey) found = submissionMap.get(phoneKey);

    if (found) {
      matched++;
      toProcess.push({ candidate, ...found });
      console.log(`   ✅ ${candidate.name}: ${found.files.length} archivo(s) encontrado(s)`);
    } else {
      notMatched++;
      if (notMatched <= 5) {
        console.log(`   ❌ ${candidate.name}: No se encontró submission`);
        console.log(`      Email: ${candidate.email}, DNI: ${candidate.dni}, Phone: ${candidate.phone}`);
      }
    }
  }

  console.log(`\n📊 Resumen de mapeo:`);
  console.log(`   Candidatos mapeados: ${matched}`);
  console.log(`   Candidatos sin mapear: ${notMatched}`);
  console.log(`   Total archivos a procesar: ${toProcess.reduce((sum, p) => sum + p.files.length, 0)}\n`);

  if (toProcess.length === 0) {
    console.log('⚠️ No hay archivos para procesar.');
    return;
  }

  // Mostrar los archivos que se procesarían
  console.log('📋 Archivos que se procesarían:');
  for (const item of toProcess.slice(0, 10)) {
    console.log(`\n   ${item.candidate.name}:`);
    for (const file of item.files) {
      console.log(`      - ${file.name} (${file.mimeType}, ${file.size} bytes)`);
      console.log(`        URL: ${file.url.slice(0, 80)}...`);
    }
  }

  if (toProcess.length > 10) {
    console.log(`\n   ... y ${toProcess.length - 10} candidatos más`);
  }

  console.log('\n⚠️ Este script es de diagnóstico.');
  console.log('Para procesar los archivos, necesitamos crear una Edge Function');
  console.log('que tenga acceso a las credenciales de Google Drive.\n');
}

main().catch(console.error);
