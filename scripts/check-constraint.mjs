/**
 * Script para investigar el constraint de attachments
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmaGlpcGx4cXRvZHF4dm1zd29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI4Njg4MTYsImV4cCI6MjA3ODQ0NDgxNn0.r9YmrHHajLsd5YHUkPnmD7UazpvmsW0TfqC5jy0_3ZU';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  const processId = 'e1fb325d-068b-4dc7-9cb7-29ecd72200b5';
  
  console.log('🔍 Comparando candidatos con y sin attachments...\n');

  // Obtener candidatos CON attachments
  const { data: candidatesWithAttachments } = await supabase
    .from('candidates')
    .select('id, name, google_drive_folder_id, created_at')
    .eq('process_id', processId)
    .not('google_drive_folder_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(5);

  const idsWithFolder = candidatesWithAttachments?.map(c => c.id) || [];
  
  const { data: attachmentCounts } = await supabase
    .from('attachments')
    .select('candidate_id')
    .in('candidate_id', idsWithFolder);

  const countMap = {};
  attachmentCounts?.forEach(a => {
    countMap[a.candidate_id] = (countMap[a.candidate_id] || 0) + 1;
  });

  console.log('📁 Candidatos CON carpeta Drive:');
  for (const c of candidatesWithAttachments || []) {
    const attCount = countMap[c.id] || 0;
    console.log(`   ${c.name}`);
    console.log(`      Creado: ${c.created_at}`);
    console.log(`      Attachments en BD: ${attCount}`);
    console.log(`      Drive folder: ${c.google_drive_folder_id}`);
  }

  // Obtener candidatos SIN carpeta Drive (recientes)
  const { data: candidatesWithoutFolder } = await supabase
    .from('candidates')
    .select('id, name, google_drive_folder_id, created_at')
    .eq('process_id', processId)
    .is('google_drive_folder_id', null)
    .order('created_at', { ascending: false })
    .limit(5);

  console.log('\n📁 Candidatos SIN carpeta Drive (recientes):');
  for (const c of candidatesWithoutFolder || []) {
    console.log(`   ${c.name}`);
    console.log(`      Creado: ${c.created_at}`);
  }

  // Verificar un attachment existente para ver su estructura
  const { data: sampleAttachment } = await supabase
    .from('attachments')
    .select('*')
    .eq('process_id', processId)
    .limit(1)
    .single();

  if (sampleAttachment) {
    console.log('\n📎 Ejemplo de attachment existente:');
    console.log(JSON.stringify(sampleAttachment, null, 2));
  }

  // Intentar insertar SIN comment_id (maybe el constraint requiere uno de los dos?)
  console.log('\n🧪 Probando diferentes combinaciones de insert...');

  const testCandidateId = idsWithFolder[0];
  
  // Test 1: Con uploaded_by
  const test1 = {
    id: crypto.randomUUID(),
    candidate_id: testCandidateId,
    process_id: processId,
    name: 'TEST1.pdf',
    url: 'https://example.com/test.pdf',
    type: 'application/pdf',
    size: 12345,
    uploaded_at: new Date().toISOString(),
    uploaded_by: null,
    app_name: 'Opalo ATS',
  };

  const { error: err1 } = await supabase.from('attachments').insert(test1);
  console.log('   Test sin comment_id ni category:', err1 ? `❌ ${err1.message}` : '✅');
  if (!err1) {
    await supabase.from('attachments').delete().eq('id', test1.id);
  }

  // Test 2: Con valores mínimos
  const test2 = {
    id: crypto.randomUUID(),
    candidate_id: testCandidateId,
    name: 'TEST2.pdf',
    url: 'https://example.com/test.pdf',
    app_name: 'Opalo ATS',
  };

  const { error: err2 } = await supabase.from('attachments').insert(test2);
  console.log('   Test con solo campos requeridos:', err2 ? `❌ ${err2.message}` : '✅');
  if (!err2) {
    await supabase.from('attachments').delete().eq('id', test2.id);
  }

  // Test 3: Sin process_id
  const test3 = {
    id: crypto.randomUUID(),
    candidate_id: testCandidateId,
    name: 'TEST3.pdf',
    url: 'https://example.com/test.pdf',
    type: 'application/pdf',
    size: 12345,
    uploaded_at: new Date().toISOString(),
    comment_id: null,
    app_name: 'Opalo ATS',
  };

  const { error: err3 } = await supabase.from('attachments').insert(test3);
  console.log('   Test sin process_id:', err3 ? `❌ ${err3.message}` : '✅');
  if (!err3) {
    await supabase.from('attachments').delete().eq('id', test3.id);
  }
}

main().catch(console.error);
