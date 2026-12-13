/**
 * Script para diagnosticar el problema de archivos de Tally
 * que no se están guardando para el proceso de Agentes de Seguridad / Conserje
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://afhiiplxqtodqxvmswor.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmaGlpcGx4cXRvZHF4dm1zd29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI4Njg4MTYsImV4cCI6MjA3ODQ0NDgxNn0.r9YmrHHajLsd5YHUkPnmD7UazpvmsW0TfqC5jy0_3ZU';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  console.log('🔍 Buscando procesos relacionados con seguridad/conserje...\n');

  // Buscar procesos que contengan "seguridad" o "conserje" en el título
  const { data: processes, error: processError } = await supabase
    .from('processes')
    .select('id, title, app_name, created_at')
    .or('title.ilike.%seguridad%,title.ilike.%conserje%,title.ilike.%agente%');

  if (processError) {
    console.error('❌ Error buscando procesos:', processError.message);
    return;
  }

  if (!processes?.length) {
    console.log('No se encontraron procesos con "seguridad", "conserje" o "agente" en el título');
    
    // Listar todos los procesos para ver qué hay
    const { data: allProcesses } = await supabase
      .from('processes')
      .select('id, title, app_name')
      .limit(20);
    
    console.log('\n📋 Procesos disponibles:');
    allProcesses?.forEach(p => console.log(`  - ${p.title} (${p.app_name})`));
    return;
  }

  console.log(`📋 Encontrados ${processes.length} proceso(s):\n`);

  for (const process of processes) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`📌 Proceso: ${process.title}`);
    console.log(`   ID: ${process.id}`);
    console.log(`   App: ${process.app_name}`);
    console.log(`${'='.repeat(60)}`);

    // Contar candidatos en este proceso
    const { count: candidateCount } = await supabase
      .from('candidates')
      .select('*', { count: 'exact', head: true })
      .eq('process_id', process.id);

    console.log(`\n👥 Total de candidatos: ${candidateCount || 0}`);

    // Obtener candidatos con sus archivos adjuntos
    const { data: candidates, error: candError } = await supabase
      .from('candidates')
      .select(`
        id,
        name,
        email,
        created_at,
        google_drive_folder_id,
        registration_origin
      `)
      .eq('process_id', process.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (candError) {
      console.error('❌ Error obteniendo candidatos:', candError.message);
      continue;
    }

    // Obtener archivos adjuntos para estos candidatos
    const candidateIds = candidates?.map(c => c.id) || [];
    
    const { data: attachments } = await supabase
      .from('attachments')
      .select('id, candidate_id, name, url, type, size, uploaded_at')
      .in('candidate_id', candidateIds);

    // Crear mapa de archivos por candidato
    const attachmentsByCand = {};
    attachments?.forEach(att => {
      if (!attachmentsByCand[att.candidate_id]) {
        attachmentsByCand[att.candidate_id] = [];
      }
      attachmentsByCand[att.candidate_id].push(att);
    });

    // Contar candidatos con y sin archivos
    let withFiles = 0;
    let withoutFiles = 0;
    let withFolder = 0;
    let withoutFolder = 0;

    const candidatesWithoutFiles = [];

    candidates?.forEach(c => {
      const files = attachmentsByCand[c.id] || [];
      if (files.length > 0) {
        withFiles++;
      } else {
        withoutFiles++;
        candidatesWithoutFiles.push(c);
      }
      
      if (c.google_drive_folder_id) {
        withFolder++;
      } else {
        withoutFolder++;
      }
    });

    console.log(`\n📊 Estadísticas de archivos (últimos ${candidates?.length || 0} candidatos):`);
    console.log(`   ✅ Con archivos adjuntos: ${withFiles}`);
    console.log(`   ❌ Sin archivos adjuntos: ${withoutFiles}`);
    console.log(`   📁 Con carpeta Drive: ${withFolder}`);
    console.log(`   📁 Sin carpeta Drive: ${withoutFolder}`);

    if (candidatesWithoutFiles.length > 0) {
      console.log(`\n⚠️ Candidatos SIN archivos (mostrando hasta 15):`);
      candidatesWithoutFiles.slice(0, 15).forEach(c => {
        console.log(`   - ${c.name || 'Sin nombre'} (${c.email || 'sin email'})`);
        console.log(`     Creado: ${c.created_at}`);
        console.log(`     Origen: ${c.registration_origin || 'desconocido'}`);
        console.log(`     Drive folder: ${c.google_drive_folder_id || 'ninguno'}`);
      });
    }

    // Verificar integración de formularios
    const { data: integrations } = await supabase
      .from('form_integrations')
      .select('id, platform, form_name, webhook_url, field_mapping')
      .eq('process_id', process.id);

    if (integrations?.length) {
      console.log(`\n🔗 Integraciones de formularios:`);
      integrations.forEach(int => {
        console.log(`   - ${int.platform}: ${int.form_name || 'Sin nombre'}`);
        console.log(`     Webhook: ${int.webhook_url?.slice(0, 80)}...`);
        const mapping = typeof int.field_mapping === 'string' 
          ? JSON.parse(int.field_mapping) 
          : int.field_mapping;
        console.log(`     Campos mapeados: ${Object.keys(mapping || {}).length}`);
      });
    }

    // Verificar configuración de Google Drive
    const { data: settings } = await supabase
      .from('app_settings')
      .select('id, google_drive_config')
      .eq('app_name', process.app_name)
      .maybeSingle();

    if (settings?.google_drive_config) {
      const config = typeof settings.google_drive_config === 'string'
        ? JSON.parse(settings.google_drive_config)
        : settings.google_drive_config;
      
      console.log(`\n🔧 Configuración de Google Drive:`);
      console.log(`   Conectado: ${config.connected ? '✅ Sí' : '❌ No'}`);
      console.log(`   Root folder ID: ${config.rootFolderId || config.root_folder_id || 'ninguno'}`);
      console.log(`   Tiene refresh token: ${config.refreshToken || config.refresh_token ? '✅ Sí' : '❌ No'}`);
    } else {
      console.log(`\n⚠️ No hay configuración de Google Drive para ${process.app_name}`);
    }
  }
}

main().catch(console.error);
