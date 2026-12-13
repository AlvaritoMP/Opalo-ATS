#!/usr/bin/env node
/**
 * Script ONE-TIME para backfill de archivos de Tally
 * 
 * Este script:
 * 1. Para candidatos CON carpeta Drive: sincroniza archivos de Drive -> BD
 * 2. Para candidatos SIN carpeta Drive: obtiene archivos de Tally, crea carpeta, sube a Drive, registra en BD
 * 
 * REQUIERE:
 * - TALLY_API_KEY: API key de Tally (https://tally.so/settings/api)
 * - SUPABASE_SERVICE_ROLE_KEY: Service role key de Supabase (desde Dashboard > Settings > API)
 * - GOOGLE_CLIENT_ID: OAuth client ID de Google
 * - GOOGLE_CLIENT_SECRET: OAuth client secret de Google
 * 
 * Uso:
 *   TALLY_API_KEY="..." SUPABASE_SERVICE_ROLE_KEY="..." GOOGLE_CLIENT_ID="..." GOOGLE_CLIENT_SECRET="..." node scripts/backfill-tally-files.mjs
 * 
 * O con un archivo .env:
 *   node --env-file=.env.backfill scripts/backfill-tally-files.mjs
 */

import { createClient } from '@supabase/supabase-js';

// ============ CONFIGURACIÓN ============

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TALLY_API_KEY = process.env.TALLY_API_KEY;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;

const PROCESS_ID = 'e1fb325d-068b-4dc7-9cb7-29ecd72200b5';
const APP_NAME = 'Opalo ATS';
const TALLY_FORM_ID = 'o9ABQ5';

const DRY_RUN = process.argv.includes('--dry-run');

// ============ VALIDACIÓN DE ENV ============

function validateEnv() {
  const missing = [];
  if (!SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!TALLY_API_KEY) missing.push('TALLY_API_KEY');
  if (!GOOGLE_CLIENT_ID) missing.push('GOOGLE_CLIENT_ID');
  if (!GOOGLE_CLIENT_SECRET) missing.push('GOOGLE_CLIENT_SECRET');
  
  if (missing.length > 0) {
    console.error('❌ Variables de entorno faltantes:', missing.join(', '));
    console.log('\nUso:');
    console.log('  TALLY_API_KEY="..." SUPABASE_SERVICE_ROLE_KEY="..." GOOGLE_CLIENT_ID="..." GOOGLE_CLIENT_SECRET="..." node scripts/backfill-tally-files.mjs');
    console.log('\nO crea un archivo .env.backfill con las variables y ejecuta:');
    console.log('  node --env-file=.env.backfill scripts/backfill-tally-files.mjs');
    console.log('\nPara obtener las credenciales:');
    console.log('  - TALLY_API_KEY: https://tally.so/settings/api');
    console.log('  - SUPABASE_SERVICE_ROLE_KEY: Dashboard > Settings > API > service_role');
    console.log('  - GOOGLE_CLIENT_ID/SECRET: Google Cloud Console > APIs & Services > Credentials');
    process.exit(1);
  }
}

// ============ HELPERS ============

function textOf(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeFolderName(name) {
  return name.replace(/[^a-zA-Z0-9_\- áéíóúñÁÉÍÓÚÑ]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 180) || 'Candidato';
}

function escapeDriveQuery(value) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// ============ TALLY API ============

async function fetchAllTallySubmissions() {
  const allSubmissions = [];
  let questions = [];
  let page = 1;
  let hasMore = true;

  while (hasMore && page <= 20) {
    const url = `https://api.tally.so/forms/${TALLY_FORM_ID}/submissions?page=${page}&limit=100`;
    
    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${TALLY_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      console.error(`❌ Tally API error (${response.status}):`, await response.text());
      return null;
    }

    const data = await response.json();
    
    if (page === 1) {
      questions = data.questions || [];
    }
    
    allSubmissions.push(...(data.submissions || []));
    hasMore = data.hasMore;
    page++;
    
    console.log(`   Tally página ${page - 1}: ${data.submissions?.length || 0} submissions`);
  }

  return { questions, submissions: allSubmissions };
}

function extractCandidateInfo(submission, questions) {
  const info = { email: null, dni: null, phone: null, name: null };
  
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
    } else if (title.includes('teléfono') || title.includes('telefono') || title.includes('móvil')) {
      info.phone = answer.replace(/\D/g, '');
    } else if (title.includes('nombres') && !title.includes('apellido')) {
      info.name = answer.trim();
    }
  }
  
  return info;
}

function extractFilesFromSubmission(submission, questions) {
  const files = [];
  
  const fileQuestions = questions.filter(q => 
    q.type === 'FILE_UPLOAD' || q.type === 'SIGNATURE'
  );
  
  for (const response of submission.responses || []) {
    const question = fileQuestions.find(q => q.id === response.questionId);
    if (!question) continue;
    
    let fileList = [];
    const answer = response.answer;
    
    if (!answer) continue;
    
    if (Array.isArray(answer)) {
      fileList = answer.filter(f => f != null && typeof f === 'object' && 'url' in f);
    } else if (typeof answer === 'string') {
      try {
        const parsed = JSON.parse(answer);
        if (Array.isArray(parsed)) {
          fileList = parsed.filter(f => f != null && typeof f === 'object' && 'url' in f);
        }
      } catch {
        // No es JSON válido
      }
    }
    
    for (const file of fileList) {
      files.push({
        ...file,
        name: file.name || 'archivo',
        mimeType: file.mimeType || 'application/octet-stream',
        fieldLabel: question.title || 'Archivo'
      });
    }
  }
  
  return files;
}

// ============ GOOGLE DRIVE API ============

async function refreshAccessToken(refreshToken) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  
  const data = await response.json().catch(() => ({}));
  const accessToken = textOf(data.access_token);
  
  if (!response.ok || !accessToken) {
    console.error('❌ Error refrescando token de Drive:', data);
    throw new Error('No se pudo refrescar el token de Google Drive');
  }
  
  return accessToken;
}

async function findFolder(name, parentId, accessToken) {
  const q = `name='${escapeDriveQuery(name)}' and '${escapeDriveQuery(parentId)}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const url = 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)&pageSize=1&q=' + encodeURIComponent(q);
  
  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  const folder = Array.isArray(data.files) ? data.files[0] : null;
  if (!folder?.id) return null;
  return { id: String(folder.id), name: textOf(folder.name) || name };
}

async function createFolder(name, parentId, accessToken) {
  const url = 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name';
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
  });
  
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`No se pudo crear la carpeta: ${error}`);
  }
  
  const folder = await response.json();
  return { id: String(folder.id), name: textOf(folder.name) || name };
}

async function listFilesInFolder(folderId, accessToken) {
  const q = `'${escapeDriveQuery(folderId)}' in parents and trashed=false`;
  const url = 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,size,webViewLink)&pageSize=100&q=' + encodeURIComponent(q);
  
  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  });
  
  if (!response.ok) {
    console.error(`Error listando archivos de Drive:`, await response.text());
    return [];
  }
  
  const data = await response.json();
  return data.files || [];
}

async function downloadFile(url) {
  const response = await fetch(url, { 
    redirect: 'follow', 
    signal: AbortSignal.timeout(60_000) 
  });
  
  if (!response.ok) {
    throw new Error(`No se pudo descargar el archivo: ${response.status}`);
  }
  
  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  
  if (contentType.includes('text/html')) {
    throw new Error('El enlace del archivo ya no está disponible (expiró)');
  }
  
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) {
    throw new Error('El archivo llegó vacío');
  }
  
  return { bytes, contentType: contentType.split(';')[0] };
}

async function uploadFile(name, mime, bytes, folderId, accessToken) {
  const boundary = `upload${crypto.randomUUID().replace(/-/g, '')}`;
  const metadata = JSON.stringify({ name, parents: [folderId] });
  
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`
  );
  const tail = encoder.encode(`\r\n--${boundary}--`);
  
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  
  const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink';
  
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body
  });
  
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`No se pudo subir el archivo: ${error}`);
  }
  
  const file = await response.json();
  return {
    id: file.id,
    webViewLink: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`
  };
}

// ============ MAIN ============

async function main() {
  console.log('═'.repeat(60));
  console.log('🔄 BACKFILL DE ARCHIVOS DE TALLY');
  console.log('═'.repeat(60));
  
  if (DRY_RUN) {
    console.log('⚠️  MODO DRY RUN - No se harán cambios reales\n');
  }
  
  validateEnv();
  
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Cargar configuración de Google Drive
  console.log('\n📋 Cargando configuración de Google Drive...');
  
  const { data: settings } = await supabase
    .from('app_settings')
    .select('google_drive_config')
    .eq('app_name', APP_NAME)
    .maybeSingle();

  if (!settings?.google_drive_config) {
    console.error('❌ Google Drive no está configurado en app_settings');
    process.exit(1);
  }

  const driveConfig = typeof settings.google_drive_config === 'string' 
    ? JSON.parse(settings.google_drive_config) 
    : settings.google_drive_config;
    
  const refreshToken = driveConfig.refreshToken || driveConfig.refresh_token;
  const rootFolderId = driveConfig.rootFolderId || driveConfig.root_folder_id || 'root';
  
  if (!refreshToken) {
    console.error('❌ No hay refresh token de Google Drive configurado');
    process.exit(1);
  }

  console.log('   ✅ Configuración cargada');
  console.log(`   Root folder ID: ${rootFolderId}`);

  // 2. Refrescar token de Drive
  console.log('\n🔑 Obteniendo token de acceso de Google Drive...');
  let accessToken;
  try {
    accessToken = await refreshAccessToken(refreshToken);
    console.log('   ✅ Token obtenido');
  } catch (error) {
    console.error('   ❌', error.message);
    process.exit(1);
  }

  // 3. Obtener info del proceso
  const { data: processData } = await supabase
    .from('processes')
    .select('id, title, google_drive_folder_id')
    .eq('id', PROCESS_ID)
    .eq('app_name', APP_NAME)
    .single();

  if (!processData) {
    console.error('❌ Proceso no encontrado');
    process.exit(1);
  }

  console.log(`\n📁 Proceso: ${processData.title}`);

  // 4. Asegurar carpeta del proceso en Drive
  let processFolderId = processData.google_drive_folder_id;
  
  if (!processFolderId) {
    console.log('   Creando carpeta del proceso en Drive...');
    if (!DRY_RUN) {
      let folder = await findFolder(processData.title, rootFolderId, accessToken);
      if (!folder) {
        folder = await createFolder(processData.title, rootFolderId, accessToken);
      }
      processFolderId = folder.id;
      
      await supabase
        .from('processes')
        .update({
          google_drive_folder_id: folder.id,
          google_drive_folder_name: folder.name,
        })
        .eq('id', PROCESS_ID)
        .eq('app_name', APP_NAME);
      
      console.log(`   ✅ Carpeta creada: ${folder.name} (${folder.id})`);
    } else {
      console.log('   [DRY RUN] Se crearía la carpeta del proceso');
      processFolderId = 'DRY_RUN_FOLDER';
    }
  } else {
    console.log(`   ✅ Carpeta existente: ${processFolderId}`);
  }

  // 5. Obtener candidatos
  console.log('\n📋 Obteniendo candidatos...');
  
  const { data: allCandidates } = await supabase
    .from('candidates')
    .select('id, name, email, dni, phone, google_drive_folder_id')
    .eq('process_id', PROCESS_ID)
    .eq('app_name', APP_NAME)
    .eq('registration_origin', 'formulario')
    .order('created_at', { ascending: false });

  const candidatesWithFolder = allCandidates.filter(c => c.google_drive_folder_id);
  const candidatesWithoutFolder = allCandidates.filter(c => !c.google_drive_folder_id);

  console.log(`   Total candidatos de formulario: ${allCandidates.length}`);
  console.log(`   Con carpeta Drive: ${candidatesWithFolder.length}`);
  console.log(`   Sin carpeta Drive: ${candidatesWithoutFolder.length}`);

  // 6. Obtener attachments existentes
  const candidateIds = allCandidates.map(c => c.id);
  const { data: existingAttachments } = await supabase
    .from('attachments')
    .select('candidate_id')
    .in('candidate_id', candidateIds);

  const candidatesWithAttachments = new Set(existingAttachments?.map(a => a.candidate_id) || []);
  console.log(`   Con attachments en BD: ${candidatesWithAttachments.size}`);

  // 7. PARTE A: Sincronizar candidatos CON carpeta Drive pero SIN attachments en BD
  const needsDriveSync = candidatesWithFolder.filter(c => !candidatesWithAttachments.has(c.id));
  
  console.log('\n' + '─'.repeat(60));
  console.log('📂 PARTE A: Sincronizar archivos de Drive existentes');
  console.log('─'.repeat(60));
  console.log(`   Candidatos a sincronizar: ${needsDriveSync.length}`);

  let driveSyncCount = 0;
  let driveSyncErrors = 0;

  for (const candidate of needsDriveSync) {
    try {
      const files = await listFilesInFolder(candidate.google_drive_folder_id, accessToken);
      
      if (files.length === 0) {
        console.log(`   ⚠️ ${candidate.name}: Carpeta vacía`);
        continue;
      }

      console.log(`   📁 ${candidate.name}: ${files.length} archivo(s)`);
      
      if (!DRY_RUN) {
        for (const file of files) {
          const url = file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`;
          
          const { error } = await supabase.from('attachments').insert({
            id: crypto.randomUUID(),
            candidate_id: candidate.id,
            name: file.name,
            url,
            type: file.mimeType || 'application/octet-stream',
            size: parseInt(file.size, 10) || 0,
            uploaded_at: new Date().toISOString(),
            app_name: APP_NAME,
          });
          
          if (error) {
            console.error(`      ❌ Error insertando ${file.name}:`, error.message);
          } else {
            driveSyncCount++;
          }
        }
      } else {
        console.log(`      [DRY RUN] Se insertarían ${files.length} attachments`);
        driveSyncCount += files.length;
      }
    } catch (error) {
      console.error(`   ❌ ${candidate.name}: ${error.message}`);
      driveSyncErrors++;
    }
  }

  console.log(`\n   ✅ Archivos sincronizados de Drive: ${driveSyncCount}`);
  if (driveSyncErrors > 0) {
    console.log(`   ❌ Errores: ${driveSyncErrors}`);
  }

  // 8. PARTE B: Procesar candidatos SIN carpeta Drive
  console.log('\n' + '─'.repeat(60));
  console.log('📥 PARTE B: Crear carpetas y subir archivos de Tally');
  console.log('─'.repeat(60));
  
  if (candidatesWithoutFolder.length === 0) {
    console.log('   ✅ Todos los candidatos ya tienen carpeta Drive');
  } else {
    // Obtener submissions de Tally
    console.log('   Obteniendo submissions de Tally...');
    const tallyData = await fetchAllTallySubmissions();
    
    if (!tallyData) {
      console.error('   ❌ No se pudieron obtener submissions de Tally');
    } else {
      console.log(`   Total submissions: ${tallyData.submissions.length}`);
      console.log(`   FILE_UPLOAD questions: ${tallyData.questions.filter(q => q.type === 'FILE_UPLOAD').length}`);

      // Crear mapa de submissions por email/dni/phone
      const submissionMap = new Map();
      
      for (const submission of tallyData.submissions) {
        const info = extractCandidateInfo(submission, tallyData.questions);
        const files = extractFilesFromSubmission(submission, tallyData.questions);
        
        if (files.length === 0) continue;
        
        const data = { submission, files, info };
        
        if (info.email) submissionMap.set(`email:${info.email}`, data);
        if (info.dni) submissionMap.set(`dni:${info.dni}`, data);
        if (info.phone) {
          const phone9 = info.phone.slice(-9);
          submissionMap.set(`phone:${phone9}`, data);
        }
      }

      console.log(`   Submissions con archivos: ${submissionMap.size}\n`);

      let tallyProcessed = 0;
      let tallySkipped = 0;
      let tallyErrors = 0;

      for (const candidate of candidatesWithoutFolder) {
        // Buscar submission correspondiente
        const emailKey = candidate.email ? `email:${candidate.email.trim().toLowerCase()}` : null;
        const dniKey = candidate.dni ? `dni:${candidate.dni.replace(/\D/g, '')}` : null;
        const phoneKey = candidate.phone ? `phone:${candidate.phone.replace(/\D/g, '').slice(-9)}` : null;

        let found = null;
        if (emailKey) found = submissionMap.get(emailKey);
        if (!found && dniKey) found = submissionMap.get(dniKey);
        if (!found && phoneKey) found = submissionMap.get(phoneKey);

        if (!found) {
          tallySkipped++;
          if (tallySkipped <= 5) {
            console.log(`   ⚠️ ${candidate.name}: No se encontró submission en Tally`);
          }
          continue;
        }

        console.log(`   📄 ${candidate.name}: ${found.files.length} archivo(s)`);

        if (DRY_RUN) {
          console.log(`      [DRY RUN] Se crearía carpeta y subirían ${found.files.length} archivos`);
          tallyProcessed++;
          continue;
        }

        try {
          // Crear carpeta del candidato
          const folderName = sanitizeFolderName(candidate.name || 'Candidato');
          let candidateFolder = await findFolder(folderName, processFolderId, accessToken);
          
          if (!candidateFolder) {
            candidateFolder = await createFolder(folderName, processFolderId, accessToken);
          }

          // Guardar folder en BD
          await supabase
            .from('candidates')
            .update({
              google_drive_folder_id: candidateFolder.id,
              google_drive_folder_name: candidateFolder.name,
            })
            .eq('id', candidate.id);

          // Subir archivos
          let filesUploaded = 0;
          for (const file of found.files) {
            try {
              const downloaded = await downloadFile(file.url);
              const uploaded = await uploadFile(
                file.name,
                file.mimeType || downloaded.contentType,
                downloaded.bytes,
                candidateFolder.id,
                accessToken
              );

              // Registrar en BD
              await supabase.from('attachments').insert({
                id: crypto.randomUUID(),
                candidate_id: candidate.id,
                name: file.name,
                url: uploaded.webViewLink,
                type: file.mimeType || downloaded.contentType,
                size: downloaded.bytes.length,
                uploaded_at: new Date().toISOString(),
                app_name: APP_NAME,
              });

              filesUploaded++;
              console.log(`      ✅ ${file.name}`);
            } catch (fileError) {
              console.error(`      ❌ ${file.name}: ${fileError.message}`);
            }
          }

          if (filesUploaded > 0) {
            tallyProcessed++;
          }
        } catch (error) {
          console.error(`   ❌ ${candidate.name}: ${error.message}`);
          tallyErrors++;
        }

        // Pequeña pausa para no sobrecargar la API
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      if (tallySkipped > 5) {
        console.log(`   ... y ${tallySkipped - 5} candidatos más sin submission`);
      }

      console.log(`\n   ✅ Candidatos procesados de Tally: ${tallyProcessed}`);
      console.log(`   ⚠️ Sin submission encontrado: ${tallySkipped}`);
      if (tallyErrors > 0) {
        console.log(`   ❌ Errores: ${tallyErrors}`);
      }
    }
  }

  // 9. Resumen final
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN FINAL');
  console.log('═'.repeat(60));
  
  if (DRY_RUN) {
    console.log('\n⚠️  MODO DRY RUN - No se hicieron cambios reales');
    console.log('   Ejecuta sin --dry-run para aplicar los cambios.\n');
  } else {
    console.log('\n✅ Backfill completado');
    console.log('   Los archivos deberían estar visibles en el ATS.\n');
  }
}

main().catch(error => {
  console.error('\n❌ Error fatal:', error);
  process.exit(1);
});
