/**
 * Script para verificar la integración de Tally y ver el field_mapping
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmaGlpcGx4cXRvZHF4dm1zd29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI4Njg4MTYsImV4cCI6MjA3ODQ0NDgxNn0.r9YmrHHajLsd5YHUkPnmD7UazpvmsW0TfqC5jy0_3ZU';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  const processId = 'e1fb325d-068b-4dc7-9cb7-29ecd72200b5';
  
  console.log('🔍 Verificando integración de Tally para proceso Agentes de Seguridad / Conserje\n');

  // Obtener integración
  const { data: integration, error: intError } = await supabase
    .from('form_integrations')
    .select('*')
    .eq('process_id', processId)
    .maybeSingle();

  if (intError) {
    console.error('❌ Error:', intError.message);
    return;
  }

  if (!integration) {
    console.log('❌ No se encontró integración para este proceso');
    return;
  }

  console.log('📋 Integración encontrada:');
  console.log(`   ID: ${integration.id}`);
  console.log(`   Plataforma: ${integration.platform}`);
  console.log(`   Form Name: ${integration.form_name}`);
  console.log(`   Form ID/URL: ${integration.form_id_or_url}`);
  console.log(`   Webhook URL: ${integration.webhook_url}`);

  // Parsear field_mapping
  let mapping = {};
  if (integration.field_mapping) {
    try {
      mapping = typeof integration.field_mapping === 'string' 
        ? JSON.parse(integration.field_mapping) 
        : integration.field_mapping;
    } catch (e) {
      console.log('   ⚠️ Error parseando field_mapping:', e.message);
    }
  }

  console.log('\n📝 Field Mapping (campos mapeados):');
  Object.entries(mapping).forEach(([key, value]) => {
    console.log(`   ${key}: "${value}"`);
  });

  // Verificar categorías de documentos
  const { data: categories } = await supabase
    .from('document_categories')
    .select('id, name')
    .eq('process_id', processId);

  console.log('\n📁 Categorías de documentos configuradas:');
  if (categories?.length) {
    categories.forEach(cat => {
      console.log(`   - ${cat.name} (${cat.id})`);
    });
  } else {
    console.log('   ⚠️ No hay categorías de documentos configuradas');
  }

  // Verificar algunos candidatos con y sin carpeta Drive
  const { data: withFolder } = await supabase
    .from('candidates')
    .select('id, name, google_drive_folder_id, google_drive_folder_name, created_at')
    .eq('process_id', processId)
    .not('google_drive_folder_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(5);

  console.log('\n👥 Candidatos CON carpeta Drive (últimos 5):');
  if (withFolder?.length) {
    withFolder.forEach(c => {
      console.log(`   - ${c.name}`);
      console.log(`     Folder: ${c.google_drive_folder_name} (${c.google_drive_folder_id})`);
      console.log(`     Creado: ${c.created_at}`);
    });
  } else {
    console.log('   ⚠️ Ningún candidato tiene carpeta Drive');
  }

  // Verificar si hay attachments en la tabla para este proceso
  const { data: attachments, count } = await supabase
    .from('attachments')
    .select('*', { count: 'exact' })
    .eq('process_id', processId)
    .limit(10);

  console.log(`\n📎 Total de attachments en este proceso: ${count || 0}`);
  if (attachments?.length) {
    console.log('   Últimos attachments:');
    attachments.forEach(a => {
      console.log(`   - ${a.name} (${a.type}) - ${a.size} bytes`);
      console.log(`     URL: ${a.url?.slice(0, 60)}...`);
    });
  }

  // Verificar proceso bulk_config
  const { data: process } = await supabase
    .from('processes')
    .select('id, title, is_bulk_process, bulk_config, google_drive_folder_id')
    .eq('id', processId)
    .single();

  console.log('\n⚙️ Configuración del proceso:');
  console.log(`   Es bulk: ${process?.is_bulk_process}`);
  console.log(`   Drive folder: ${process?.google_drive_folder_id || 'ninguno'}`);

  if (process?.bulk_config) {
    const config = typeof process.bulk_config === 'string'
      ? JSON.parse(process.bulk_config)
      : process.bulk_config;
    console.log(`   Custom columns: ${config?.customColumns?.length || 0}`);
  }
}

main().catch(console.error);
