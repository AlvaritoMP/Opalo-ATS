/**
 * Script para probar la inserción en la tabla attachments
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmaGlpcGx4cXRvZHF4dm1zd29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI4Njg4MTYsImV4cCI6MjA3ODQ0NDgxNn0.r9YmrHHajLsd5YHUkPnmD7UazpvmsW0TfqC5jy0_3ZU';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  const processId = 'e1fb325d-068b-4dc7-9cb7-29ecd72200b5';
  const appName = 'Opalo ATS';
  
  console.log('🔍 Verificando estructura de tabla attachments...\n');

  // Obtener un candidato de prueba que tenga carpeta Drive
  const { data: candidate } = await supabase
    .from('candidates')
    .select('id, name, google_drive_folder_id')
    .eq('process_id', processId)
    .not('google_drive_folder_id', 'is', null)
    .limit(1)
    .single();

  if (!candidate) {
    console.log('❌ No se encontró un candidato con carpeta Drive');
    return;
  }

  console.log('👤 Candidato de prueba:', candidate.name);
  console.log('   ID:', candidate.id);
  console.log('   Drive folder:', candidate.google_drive_folder_id);

  // Verificar si tiene attachments
  const { data: existingAttachments, error: fetchError } = await supabase
    .from('attachments')
    .select('*')
    .eq('candidate_id', candidate.id);

  if (fetchError) {
    console.log('\n❌ Error al consultar attachments:', fetchError.message);
    console.log('   Code:', fetchError.code);
    console.log('   Details:', fetchError.details);
  } else {
    console.log('\n📎 Attachments existentes:', existingAttachments?.length || 0);
    if (existingAttachments?.length) {
      existingAttachments.forEach(a => {
        console.log(`   - ${a.name} (${a.type})`);
      });
    }
  }

  // Intentar insertar un attachment de prueba (sin URL real)
  console.log('\n🧪 Probando inserción de attachment...');
  
  const testAttachment = {
    id: crypto.randomUUID(),
    candidate_id: candidate.id,
    process_id: processId,
    name: 'TEST_DELETE_ME.pdf',
    url: 'https://example.com/test.pdf',
    type: 'application/pdf',
    size: 12345,
    category: null,
    uploaded_at: new Date().toISOString(),
    comment_id: null,
    app_name: appName,
  };

  console.log('   Datos a insertar:', JSON.stringify(testAttachment, null, 2));

  const { data: insertResult, error: insertError } = await supabase
    .from('attachments')
    .insert(testAttachment)
    .select();

  if (insertError) {
    console.log('\n❌ Error al insertar:', insertError.message);
    console.log('   Code:', insertError.code);
    console.log('   Details:', insertError.details);
    console.log('   Hint:', insertError.hint);
  } else {
    console.log('\n✅ Inserción exitosa:', insertResult);
    
    // Eliminar el registro de prueba
    console.log('\n🗑️ Eliminando registro de prueba...');
    const { error: deleteError } = await supabase
      .from('attachments')
      .delete()
      .eq('id', testAttachment.id);
    
    if (deleteError) {
      console.log('❌ Error eliminando:', deleteError.message);
    } else {
      console.log('✅ Registro eliminado');
    }
  }

  // Verificar las columnas de la tabla
  console.log('\n📋 Intentando obtener estructura de la tabla...');
  const { data: sampleRow, error: sampleError } = await supabase
    .from('attachments')
    .select('*')
    .limit(1);

  if (sampleError) {
    console.log('❌ Error:', sampleError.message);
  } else if (sampleRow?.length) {
    console.log('   Columnas encontradas:', Object.keys(sampleRow[0]).join(', '));
  } else {
    console.log('   No hay registros en la tabla para mostrar estructura');
  }
}

main().catch(console.error);
