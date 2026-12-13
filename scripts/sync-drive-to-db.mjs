/**
 * Script para sincronizar archivos de Google Drive con la base de datos
 * 
 * Este script busca candidatos que tienen carpeta en Drive pero no tienen
 * attachments en la BD, lista los archivos de Drive y los registra.
 * 
 * NOTA: Este script requiere acceso a la API de Google Drive.
 * Para ejecutarlo, necesitas el GOOGLE_DRIVE_ACCESS_TOKEN.
 * 
 * Por ahora, genera el SQL necesario para hacer el fix manualmente.
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmaGlpcGx4cXRvZHF4dm1zd29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI4Njg4MTYsImV4cCI6MjA3ODQ0NDgxNn0.r9YmrHHajLsd5YHUkPnmD7UazpvmsW0TfqC5jy0_3ZU';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  const processId = 'e1fb325d-068b-4dc7-9cb7-29ecd72200b5';
  const appName = 'Opalo ATS';
  
  console.log('🔍 Buscando candidatos con carpeta Drive pero sin attachments...\n');

  // Obtener candidatos con carpeta Drive
  const { data: candidatesWithFolder } = await supabase
    .from('candidates')
    .select('id, name, google_drive_folder_id, google_drive_folder_name')
    .eq('process_id', processId)
    .not('google_drive_folder_id', 'is', null)
    .order('created_at', { ascending: false });

  if (!candidatesWithFolder?.length) {
    console.log('❌ No se encontraron candidatos con carpeta Drive');
    return;
  }

  // Obtener attachments existentes
  const candidateIds = candidatesWithFolder.map(c => c.id);
  const { data: attachments } = await supabase
    .from('attachments')
    .select('candidate_id')
    .in('candidate_id', candidateIds);

  const candidatesWithAttachments = new Set(attachments?.map(a => a.candidate_id) || []);

  const candidatesNeedingSync = candidatesWithFolder.filter(c => !candidatesWithAttachments.has(c.id));

  console.log(`📊 Resumen:`);
  console.log(`   Total con carpeta Drive: ${candidatesWithFolder.length}`);
  console.log(`   Ya tienen attachments: ${candidatesWithAttachments.size}`);
  console.log(`   Necesitan sincronización: ${candidatesNeedingSync.length}\n`);

  if (candidatesNeedingSync.length === 0) {
    console.log('✅ Todos los candidatos con carpeta Drive ya tienen attachments registrados.');
    return;
  }

  console.log('📁 Candidatos que necesitan sincronización:');
  for (const c of candidatesNeedingSync) {
    console.log(`\n   ${c.name}`);
    console.log(`      ID: ${c.id}`);
    console.log(`      Drive Folder ID: ${c.google_drive_folder_id}`);
    console.log(`      Drive Folder Name: ${c.google_drive_folder_name}`);
    console.log(`      Drive URL: https://drive.google.com/drive/folders/${c.google_drive_folder_id}`);
  }

  console.log('\n' + '='.repeat(60));
  console.log('INSTRUCCIONES PARA SINCRONIZAR:');
  console.log('='.repeat(60));
  console.log(`
Para cada candidato listado arriba:

1. Abre la carpeta de Google Drive usando el link
2. Anota los archivos que contiene (nombre, tipo)
3. Ejecuta el siguiente SQL en Supabase para registrar cada archivo:

INSERT INTO attachments (id, candidate_id, name, url, type, size, uploaded_at, app_name)
VALUES (
  gen_random_uuid(),
  'CANDIDATE_ID_AQUI',
  'NOMBRE_ARCHIVO.pdf',
  'https://drive.google.com/file/d/FILE_ID_AQUI/view',
  'application/pdf',
  0,
  NOW(),
  '${appName}'
);

NOTA: Para obtener el FILE_ID de cada archivo en Drive:
1. Click derecho en el archivo
2. "Obtener enlace" o "Get link"
3. El ID está en la URL: drive.google.com/file/d/[FILE_ID]/view

O mejor aún, despliega la Edge Function actualizada que ya tiene el fix
y los nuevos candidatos se registrarán correctamente.
`);
}

main().catch(console.error);
