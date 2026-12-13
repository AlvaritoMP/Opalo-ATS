/**
 * Script para probar la extracción de archivos de un payload de Tally
 */

// Importar la función de extracción (versión simplificada)
function textOf(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function isFileUploadType(type) {
  const normalized = textOf(type).toUpperCase().replace(/[\s-]+/g, '_');
  return normalized === 'FILE_UPLOAD' || normalized === 'FILE' || normalized === 'SIGNATURE';
}

function fileFromValue(value) {
  if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) {
    const url = value.trim();
    let name = 'archivo';
    try {
      const pathName = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      if (pathName) name = pathName;
    } catch {
      name = 'archivo';
    }
    return { name, url, mimeType: 'application/octet-stream', size: 0 };
  }
  const row = asRecord(value);
  if (!row) return null;
  const url = textOf(row.url);
  if (!/^https?:\/\//i.test(url)) return null;
  const mimeType = textOf(row.mimeType) || textOf(row.mime_type) || textOf(row.contentType) || 'application/octet-stream';
  const rawName = textOf(row.name) || textOf(row.filename);
  let name = rawName;
  if (!name) {
    try {
      const pathName = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      name = pathName || 'archivo';
    } catch {
      name = 'archivo';
    }
  }
  const size = typeof row.size === 'number' && Number.isFinite(row.size) ? row.size : 0;
  return { name, url, mimeType, size };
}

function extractTallyUploadedFiles(tallyData) {
  const tally = asRecord(tallyData);
  const data = asRecord(tally?.data);
  const fields = Array.isArray(data?.fields) ? data.fields : Array.isArray(tally?.fields) ? tally.fields : [];
  const files = [];

  console.log(`📁 Tally: ${fields.length} campos recibidos`);

  for (const field of fields) {
    const row = asRecord(field);
    if (!row) continue;

    const fieldType = textOf(row.type);
    const fieldLabel = textOf(row.label) || textOf(row.title) || 'Campo';

    console.log(`   Campo: "${fieldLabel}" - Tipo: "${fieldType}"`);

    if (!isFileUploadType(fieldType)) {
      continue;
    }

    console.log(`   📎 Campo de archivo encontrado: "${fieldLabel}" (${fieldType})`);

    const values = Array.isArray(row.value) ? row.value : row.value == null ? [] : [row.value];
    console.log(`      └─ ${values.length} archivo(s) en el campo`);

    for (const value of values) {
      const file = fileFromValue(value);
      if (file) {
        console.log(`      └─ Archivo extraído: ${file.name} (${file.size} bytes)`);
        files.push({ ...file, fieldLabel });
      } else {
        console.log(`      └─ ⚠️ No se pudo extraer archivo:`, JSON.stringify(value).slice(0, 100));
      }
    }
  }

  console.log(`📁 Total de archivos extraídos: ${files.length}`);
  return files;
}

// Payload de ejemplo de Tally con archivo
const examplePayload = {
  "eventId": "test-123",
  "eventType": "FORM_RESPONSE",
  "data": {
    "formId": "o9ABQ5",
    "formName": "Agente de Seguridad / Conserje",
    "fields": [
      {
        "key": "question_nombres",
        "label": "Nombres",
        "type": "INPUT_TEXT",
        "value": "Juan Carlos"
      },
      {
        "key": "question_apellido",
        "label": "Apellido Paterno",
        "type": "INPUT_TEXT",
        "value": "Pérez"
      },
      {
        "key": "question_cv",
        "label": "Adjunta tu CV",
        "type": "FILE_UPLOAD",
        "value": [
          {
            "id": "abc123",
            "name": "CV_Juan_Perez.pdf",
            "url": "https://storage.tally.so/private/abc123/CV_Juan_Perez.pdf?accessToken=xxx&signature=yyy",
            "mimeType": "application/pdf",
            "size": 125000
          }
        ]
      }
    ]
  }
};

// Payload sin campos de archivo
const payloadWithoutFiles = {
  "eventId": "test-456",
  "eventType": "FORM_RESPONSE",
  "data": {
    "formId": "o9ABQ5",
    "formName": "Agente de Seguridad / Conserje",
    "fields": [
      {
        "key": "question_nombres",
        "label": "Nombres",
        "type": "INPUT_TEXT",
        "value": "María"
      },
      {
        "key": "question_apellido",
        "label": "Apellido Paterno",
        "type": "INPUT_TEXT",
        "value": "García"
      }
    ]
  }
};

// Payload con campo de archivo vacío
const payloadWithEmptyFile = {
  "eventId": "test-789",
  "eventType": "FORM_RESPONSE",
  "data": {
    "formId": "o9ABQ5",
    "formName": "Agente de Seguridad / Conserje",
    "fields": [
      {
        "key": "question_nombres",
        "label": "Nombres",
        "type": "INPUT_TEXT",
        "value": "Pedro"
      },
      {
        "key": "question_cv",
        "label": "Adjunta tu CV",
        "type": "FILE_UPLOAD",
        "value": []
      }
    ]
  }
};

console.log('=' .repeat(60));
console.log('TEST 1: Payload con archivo');
console.log('=' .repeat(60));
const result1 = extractTallyUploadedFiles(examplePayload);
console.log('Resultado:', result1);

console.log('\n' + '=' .repeat(60));
console.log('TEST 2: Payload sin campo de archivo');
console.log('=' .repeat(60));
const result2 = extractTallyUploadedFiles(payloadWithoutFiles);
console.log('Resultado:', result2);

console.log('\n' + '=' .repeat(60));
console.log('TEST 3: Payload con campo de archivo vacío');
console.log('=' .repeat(60));
const result3 = extractTallyUploadedFiles(payloadWithEmptyFile);
console.log('Resultado:', result3);
