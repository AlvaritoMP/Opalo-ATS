// types.ts

import type { ComplementaryFichaData } from './lib/complementaryFicha';

export type StageColorId =
    | 'blue'
    | 'green'
    | 'yellow'
    | 'orange'
    | 'red'
    | 'purple'
    | 'pink'
    | 'cyan'
    | 'indigo'
    | 'slate';

export interface Stage {
    id: string;
    name: string;
    requiredDocuments?: string[]; // IDs de categorías de documentos requeridas para avanzar a esta etapa
    isCritical?: boolean; // Indica si esta etapa es crítica y requiere atención
    color?: StageColorId; // Color para identificar la etapa en la tabla de alta densidad
}

export interface Attachment {
    id: string;
    name: string;
    url: string;
    type: string;
    size: number;
    category?: string; // Categoría del documento (ej: "CV", "DNI", "Contrato", etc.)
    uploadedAt?: string; // Fecha de subida
}

export type ProcessStatus = 'en_proceso' | 'standby' | 'terminado' | 'cancelado' | 'trunco';

export interface DocumentCategory {
    id: string;
    name: string;
    description?: string;
    required: boolean; // Si es requerido para el proceso
}

export interface Client {
    id: string;
    razonSocial: string;
    ruc: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface Process {
    id: string;
    title: string;
    description: string;
    stages: Stage[];
    salaryRange?: string;
    experienceLevel?: string;
    seniority?: string;
    flyerUrl?: string;
    flyerPosition?: string; // Posición del background (ej: "50% 30%", "center top", etc.)
    attachments: Attachment[];
    serviceOrderCode?: string;
    startDate?: string;
    endDate?: string;
    status: ProcessStatus;
    vacancies: number;
    documentCategories?: DocumentCategory[]; // Categorías de documentos definidas para este proceso
    googleDriveFolderId?: string; // ID de la carpeta de Google Drive para este proceso
    googleDriveFolderName?: string; // Nombre de la carpeta (para mostrar)
    publishedDate?: string; // Fecha de publicación de la oferta (para Time to Hire)
    needIdentifiedDate?: string; // Fecha de identificación de necesidad (para Time to Fill)
    clientId?: string; // ID del cliente al que pertenece el proceso
    client?: Client; // Información del cliente (opcional, para cuando se carga con JOIN)
    isBulkProcess?: boolean; // Indica si es un proceso masivo (se gestiona en Procesos Masivos, no en Procesos normal)
    bulkConfig?: BulkProcessConfig; // Configuración específica para procesos masivos
    hiredCandidateIds?: string[]; // IDs de candidatos contratados al cerrar el proceso
    closedAt?: string; // Fecha y hora en que se cerró el proceso
}

/** Cómo usa el informe psicolaboral el valor de la columna al armar “Nombre y apellidos” (si no se indica, se infiere del encabezado). */
export type PsycholaboralReportNamePart =
    | 'given_names'
    | 'paternal_surname'
    | 'maternal_surname'
    | 'surnames_combined';

/** Color y formato de una opción de lista desplegable. */
export interface SelectOptionStyle {
    /** Fondo de la opción, en hex (#RRGGBB). */
    bgColor?: string;
    /** Color del texto, en hex (#RRGGBB). */
    textColor?: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
}

/**
 * Pinta toda la fila del candidato según el valor de la columna.
 * any: cualquier valor no vacío. values: solo los textos listados.
 */
export interface ColumnRowPaint {
    mode: 'any' | 'values';
    /** Fondo de la fila. En mode any, si falta, se usa rojo de alerta. */
    color?: string;
    /** Textos que disparan el pintado cuando mode es values. */
    values?: string[];
}

// Columna personalizada para la tabla de alta densidad en procesos masivos
export interface CustomColumn {
    id: string;
    name: string;
    type: 'text' | 'number' | 'checkbox' | 'date' | 'select' | 'route' | 'route_cost';
    options?: string[];
    /** Estilo visual por texto de opción. La clave es el valor exacto de `options`. */
    optionStyles?: Record<string, SelectOptionStyle>;
    /** Dirección de destino para columnas tipo ruta (transporte público). */
    routeDestination?: string;
    /** ID de columna tipo route de referencia para estimar costo aproximado del tramo. */
    sourceRouteColumnId?: string;
    /**
     * Costo de ruta: solo se consulta Google Maps cuando el usuario lo pide.
     * Siempre true para columnas route_cost; el valor calculado se persiste en BD.
     */
    routeCostOnDemand?: boolean;
    /** Marca explícita para el PDF psicolaboral (opcional). */
    reportNamePart?: PsycholaboralReportNamePart;
    /**
     * Campo semántico para Panel e informes cuando el encabezado no coincide
     * con nombres estándar (p. ej. "¿Cómo se enteró?" → fuente).
     */
    dashboardSemanticField?: DashboardSemanticField;
    /**
     * Si es un checkbox, se marca solo cuando el candidato envía esta prueba.
     * El proceso lo inserta únicamente si quiere monitorear evaluaciones.
     */
    tracksAssessment?: 'barsit' | 'inteligencia' | 'personalidad' | 'riesgo' | 'atencion' | 'esfuerzo';
    /** Pinta toda la fila cuando la celda tiene un valor, o uno de los valores indicados. */
    rowPaint?: ColumnRowPaint;
}

/** Clasificación de columna para gráficos del Panel y agregaciones. */
export type DashboardSemanticField =
    | 'source'
    | 'province'
    | 'district'
    | 'age'
    | 'interview_attendance'
    | 'interview_date';

export const DASHBOARD_SEMANTIC_FIELD_OPTIONS: {
    value: DashboardSemanticField;
    label: string;
    chartHint: string;
}[] = [
    { value: 'source', label: 'Fuente de candidato', chartHint: 'Fuentes de candidatos' },
    { value: 'district', label: 'Distrito', chartHint: 'Candidatos por distrito' },
    { value: 'province', label: 'Provincia', chartHint: 'Panel / filtros' },
    { value: 'age', label: 'Edad', chartHint: 'Distribución por edad' },
    { value: 'interview_attendance', label: 'Asistencia a cita', chartHint: 'Agendamiento · citas con asistencia' },
    { value: 'interview_date', label: 'Fecha de cita', chartHint: 'Agendamiento · agendas registradas' },
];

// --- Informes psicolaborales ---

export type IntellectualLevelId =
    | 'inferior'
    | 'normal_inferior'
    | 'normal_promedio'
    | 'normal_superior'
    | 'superior';

export type PersonalityLevel = 'bajo' | 'promedio' | 'alto';

export type PsycholaboralSuitability = 'apto' | 'no_apto' | 'apto_reservas';

export interface IntellectualLevelDefinition {
    id: IntellectualLevelId;
    name: string;
    scoreRange: string;
    interpretation: string;
}

export interface PersonalityTraitDefinition {
    id: string;
    name: string;
    definition: string;
}

export interface PsycholaboralCompetency {
    id: string;
    name: string;
    definition: string;
    expectedScore: number;
}

export interface PsycholaboralCompetencySet {
    id: string;
    name: string;
    competencies: PsycholaboralCompetency[];
}

export interface ConclusionTemplate {
    id: string;
    name: string;
    template: string;
}

export interface PsycholaboralInventory {
    intellectualLevels: IntellectualLevelDefinition[];
    personalityTraits: PersonalityTraitDefinition[];
    competencySets: PsycholaboralCompetencySet[];
    conclusionTemplates: ConclusionTemplate[];
}

export interface PsycholaboralProcessConfig {
    enabled?: boolean;
    competencySetId?: string;
    competencies?: PsycholaboralCompetency[];
    defaultPositionTitle?: string;
    defaultConclusionTemplateId?: string;
}

export interface PsycholaboralPersonalityRating {
    traitId: string;
    level: PersonalityLevel;
    observations: string;
}

export interface PsycholaboralCompetencyRating {
    competencyId: string;
    obtainedScore: number;
    observations: string;
}

export interface PsycholaboralEvaluation {
    intellectualLevelId: IntellectualLevelId;
    intellectualScore?: number;
    personality: PsycholaboralPersonalityRating[];
    competencies: PsycholaboralCompetencyRating[];
    conclusions: string;
    suitabilityStatus?: PsycholaboralSuitability;
    reportDate?: string;
    evaluatedAt?: string;
    positionApplied?: string;
    /** Datos cargados desde las pruebas del candidato (operativos y básicos). */
    assessmentSource?: {
        profile?: 'operativos' | 'mandos';
        updatedAt?: string;
        personalidad?: boolean;
        inteligencia?: boolean;
    };
}

// Configuración para procesos masivos
export interface BulkProcessConfig {
    killerQuestions?: KillerQuestion[]; // Preguntas automáticas que filtran candidatos
    aiPrompt?: string; // Prompt específico para OpenAI al analizar CVs
    scoreThreshold?: number; // Score mínimo (0-100) para que un candidato aparezca en la vista principal
    whatsappEnabled?: boolean; // Habilitar acceso rápido a WhatsApp
    whatsappMessageTemplate?: string; // Plantilla de mensaje para WhatsApp
    autoFilterEnabled?: boolean; // Activar filtrado automático basado en killer questions y score
    customColumns?: CustomColumn[]; // Columnas personalizadas para la tabla de alta densidad
    hiddenColumns?: string[]; // IDs de columnas ocultas
    columnOrder?: string[]; // Orden de columnas (base + custom_*)
    pinnedColumns?: string[]; // Columnas inmovilizadas al hacer scroll horizontal
    /** Anchos de columna en px (id de columna → ancho). Persistido por proceso. */
    columnWidths?: Record<string, number>;
    /** Colores de etapas por ID (respaldo en JSON del proceso masivo) */
    stageColors?: Record<string, StageColorId>;
    /** Colores de etapas por nombre (respaldo si cambian los IDs) */
    stageColorsByName?: Record<string, StageColorId>;
    /** ID de columna personalizada → nombre (para resolver valores guardados con IDs antiguos) */
    columnKeyAliases?: Record<string, string>;
    psycholaboral?: PsycholaboralProcessConfig;
    /**
     * Jerarquía de la posición para asignar pruebas al candidato.
     * mandos: Barsit + personalidad. operativos: inteligencia figurativa + personalidad.
     */
    assessmentProfile?: 'mandos' | 'operativos';
    /**
     * Suma tres pruebas de conducta al enlace público: riesgo, atención y esfuerzo.
     * Los resultados se ven en la ficha. El evaluador puede incluir el dictamen en las conclusiones del informe; no reemplazan nivel intelectual ni personalidad.
     */
    behavioralAssessments?: boolean;
    /** Perfil ideal para comparar candidatos del proceso masivo */
    idealProfile?: IdealProfileConfig;
    /** Gráficos personalizados del proceso masivo (columna + tipo) */
    customStats?: BulkProcessStatChart[];
    /** Referencias rápidas tipo post-it (título + contenido) visibles en la tabla */
    infoPins?: BulkInfoPin[];
    /** Respuestas rápidas copiables al portapapeles (texto + adjuntos) */
    quickReplies?: BulkQuickReply[];
    /**
     * Botones que copian al portapapeles campos elegidos de los candidatos
     * seleccionados con checkbox en la tabla masiva.
     */
    clipboardFieldPresets?: BulkClipboardFieldPreset[];
    /** Plantillas predefinidas de correo y WhatsApp para contactar candidatos */
    contactMessageTemplates?: BulkContactMessageTemplate[];
    /** Plantillas Word (.docx) para generar documentos por candidato en la tabla masiva */
    documentTemplates?: BulkDocumentTemplate[];
    /**
     * Mapeo campo de ficha complementaria → fuente (`candidate.*` o `custom.<id>`).
     * Permite precargar el formulario público desde columnas personalizadas del proceso.
     */
    complementaryFichaMapping?: Partial<Record<string, string>>;
    /**
     * Campos del formulario público marcados como obligatorios en este proceso
     * (además de los mínimos del sistema: nombres, apellido paterno, documento, correo, teléfono, declaración).
     */
    complementaryFichaRequiredFields?: string[];
    /**
     * Panel flotante de columnas deslizables sobre la tabla (sin scroll horizontal).
     * Por defecto incluye las columnas de fidelización.
     */
    floatingColumnRail?: BulkFloatingColumnRailConfig;
    /** Proceso específico con vista de tabla alta densidad activada al menos una vez */
    highDensityTableEnabled?: boolean;
}

/** Configuración del riel flotante de columnas sobre la tabla masiva */
export interface BulkFloatingColumnRailConfig {
    /** Si el panel flotante está visible */
    enabled?: boolean;
    /** Posición horizontal en px desde el borde izquierdo del contenedor de tabla */
    offsetX?: number;
    /** IDs de columnas mostradas en el panel (p. ej. fidelizPhone, contactPhone, custom_*) */
    columnIds?: string[];
}

export type BulkContactMessageChannel = 'email' | 'whatsapp';

/** Plantilla de mensaje para contactar candidatos (correo o WhatsApp) */
export interface BulkContactMessageTemplate {
    id: string;
    name: string;
    channel: BulkContactMessageChannel;
    /** Solo para canal email */
    subject?: string;
    body: string;
}

/** Formato de plantilla de documentación automática */
export type BulkDocumentTemplateFormat = 'docx' | 'pdf';

/** Plantilla Word o PDF para autogenerar documentos en procesos masivos */
export interface BulkDocumentTemplate {
    id: string;
    name: string;
    /** Por defecto 'docx' (plantillas existentes sin este campo) */
    format?: BulkDocumentTemplateFormat;
    /** Archivo .docx codificado en base64 */
    docxBase64?: string;
    /** Archivo PDF rellenable (AcroForm) codificado en base64 */
    pdfBase64?: string;
    /** Campos detectados: marcadores {{...}} en Word o nombres AcroForm en PDF */
    detectedKeys?: string[];
    /** Mapeo campo de plantilla → fuente de datos ATS (ver lib/bulkDocumentData) */
    fieldMappings?: Record<string, string>;
    /** Solo PDF: tipo de cada campo detectado */
    pdfFieldTypes?: Record<string, 'text' | 'checkbox' | 'radio' | 'dropdown' | 'other'>;
}

export type BulkInfoPinColor = 'yellow' | 'pink' | 'blue' | 'green' | 'purple';

/** Nota de referencia rápida en procesos masivos */
export interface BulkInfoPin {
    id: string;
    title: string;
    content: string;
    color?: BulkInfoPinColor;
    /** PNG en data URL (base64); permite consulta con desplazamiento en el panel flotante */
    imageDataUrl?: string;
    imageFileName?: string;
}

export type BulkQuickReplyAttachmentType = 'image' | 'video' | 'file';

/** Adjunto de una respuesta rápida (imagen, video o archivo embebido o enlace) */
export interface BulkQuickReplyAttachment {
    id: string;
    type: BulkQuickReplyAttachmentType;
    fileName: string;
    mimeType?: string;
    /** Contenido embebido en data URL (base64) */
    dataUrl?: string;
    /** Enlace externo (YouTube, Drive, etc.) */
    url?: string;
}

/** Respuesta rápida copiable al portapapeles en procesos masivos */
export interface BulkQuickReply {
    id: string;
    title: string;
    content: string;
    color?: BulkInfoPinColor;
    attachments?: BulkQuickReplyAttachment[];
}

/** Separador entre campos en una misma fila al copiar candidatos */
export type BulkClipboardFieldSeparator = 'tab' | 'comma' | 'pipe' | 'newline';

/**
 * Preset de copia al portapapeles: elige columnas de la tabla y, al hacer clic,
 * copia esos datos de uno o más candidatos seleccionados con checkbox.
 */
export interface BulkClipboardFieldPreset {
    id: string;
    title: string;
    color?: BulkInfoPinColor;
    /** IDs de columna de la tabla (name, phone, custom_*, …) */
    columnIds: string[];
    /**
     * Cómo unir los campos de un mismo candidato.
     * - tab / comma / pipe → una línea por candidato (ideal Excel / WhatsApp)
     * - newline → un campo por línea; candidatos separados por línea en blanco
     */
    fieldSeparator?: BulkClipboardFieldSeparator;
    /** Incluir fila de encabezados (solo cuando fieldSeparator no es newline) */
    includeHeader?: boolean;
}

/** Tipo de gráfico para estadísticas del proceso masivo */
export type BulkStatChartType = 'bar' | 'horizontalBar' | 'pie' | 'line';

/** Escala del eje numérico */
export type BulkStatAxisScale = 'auto' | 'linear' | 'log';

/** Configuración de un eje del gráfico */
export interface BulkStatAxisConfig {
    label?: string;
    min?: number;
    max?: number;
    scale?: BulkStatAxisScale;
}

/** Serie de datos dentro de un gráfico (permite varias columnas en el mismo gráfico) */
export interface BulkStatSeries {
    id: string;
    columnId: string;
    label?: string;
    color?: string;
}

/** Orden de categorías en el eje X */
export type BulkStatSortBy = 'auto' | 'category' | 'valueDesc' | 'valueAsc';

/** Agrupación temporal para columnas de fecha en el eje X */
export type BulkStatDateGranularity = 'day' | 'week' | 'month' | 'year';

/**
 * Modo al usar varias series:
 * - crossTab: cuántos candidatos cumplen A y B (eje X = A, eje Y = cantidades, leyenda = valores de B)
 * - overlay: superponer conteos de cada columna sobre las mismas etiquetas del eje X
 */
export type BulkStatSeriesMode = 'crossTab' | 'overlay';

/** Configuración de un gráfico personalizado en el proceso masivo */
export interface BulkProcessStatChart {
    id: string;
    /** Columna principal (compatibilidad con gráficos guardados antes de series) */
    columnId: string;
    chartType: BulkStatChartType;
    title?: string;
    /** Varias columnas en el mismo gráfico */
    series?: BulkStatSeries[];
    axisX?: BulkStatAxisConfig;
    axisY?: BulkStatAxisConfig;
    showGrid?: boolean;
    showLegend?: boolean;
    /** Apilar barras cuando hay varias series */
    stacked?: boolean;
    sortBy?: BulkStatSortBy;
    /** Agrupación del eje X cuando la columna es de tipo fecha */
    dateGranularity?: BulkStatDateGranularity;
    /** Cómo combinar varias columnas (cruce vs superposición) */
    seriesMode?: BulkStatSeriesMode;
}

/** Modo de comparación por criterio del perfil ideal */
export type IdealProfileMatchMode =
    | 'exact'
    | 'contains'
    | 'minimum'
    | 'maximum'
    | 'range';

/** Criterio individual del perfil ideal (mapea a una columna del proceso) */
export interface IdealProfileCriterion {
    /** ID de columna: base (p. ej. source) o custom_{uuid} */
    fieldId: string;
    enabled: boolean;
    /** Un valor, o varias opciones (lista) que cumplen en modo OR. */
    idealValue?: string | number | boolean | string[];
    /** Valor o texto que NO debe aparecer. En listas, varias opciones prohibidas. */
    excludeValue?: string | number | boolean | string[];
    /** Valor máximo para modo range o maximum */
    maxValue?: number;
    matchMode?: IdealProfileMatchMode;
    /** Peso relativo en el score total (default 1) */
    weight?: number;
}

/** Configuración del perfil ideal para procesos masivos */
export interface IdealProfileConfig {
    enabled?: boolean;
    criteria: IdealProfileCriterion[];
    /** Umbral verde (>=): default 80 */
    greenThreshold?: number;
    /** Umbral amarillo (>=): default 50 — por debajo es rojo */
    yellowThreshold?: number;
}

// Pregunta "killer" para filtrado automático en procesos masivos
export interface KillerQuestion {
    id: string;
    question: string; // Texto de la pregunta
    type: 'yes_no' | 'multiple_choice'; // Tipo de pregunta
    options?: string[]; // Opciones para multiple_choice
    correctAnswer: string | string[]; // Respuesta(s) correcta(s) que permiten pasar el filtro
    required: boolean; // Si es requerida para pasar
}

export interface CandidateHistory {
    stageId: string;
    movedAt: string;
    movedBy: string;
}

export type CandidateSource = 'LinkedIn' | 'Referral' | 'Website' | 'Other' | string; // Permite strings personalizados desde configuración

export interface PostIt {
    id: string;
    text: string;
    color: 'yellow' | 'pink' | 'blue' | 'green' | 'orange';
    createdBy: string; // userId
    createdAt: string; // ISO date string
}

export interface Comment {
    id: string;
    text: string;
    userId: string; // userId del usuario que hizo el comentario
    createdAt: string; // ISO date string
    attachments?: Attachment[]; // Fotos o capturas de pantalla
}

export interface Candidate {
    id: string;
    /** Nombre completo derivado: nombres + apellidoPaterno + apellidoMaterno. */
    name: string;
    /** Nombres de pila (campo de sistema transversal). */
    nombres?: string;
    apellidoPaterno?: string;
    apellidoMaterno?: string;
    email: string;
    phone?: string;
    phone2?: string; // Segundo número de teléfono
    processId: string;
    stageId: string;
    description?: string;
    history: CandidateHistory[];
    avatarUrl?: string;
    attachments: Attachment[];
    source?: CandidateSource | string;
    salaryExpectation?: string;
    agreedSalary?: string; // Salario acordado con el candidato
    agreedSalaryInWords?: string; // Salario acordado en letras (generado automáticamente)
    age?: number;
    dni?: string;
    linkedinUrl?: string;
    address?: string;
    province?: string; // Provincia del candidato
    district?: string; // Distrito del candidato
    postIts?: PostIt[]; // Post-its para el board
    comments?: Comment[]; // Comentarios/chat sobre el candidato
    archived?: boolean;
    archivedAt?: string;
    discarded?: boolean; // Si el candidato fue descartado del proceso
    discardReason?: string; // Motivo del descarte
    discardedAt?: string; // Fecha de descarte
    hireDate?: string;
    googleDriveFolderId?: string; // Carpeta del candidato en Google Drive (dentro de la carpeta del proceso)
    googleDriveFolderName?: string; // Nombre de la carpeta del candidato
    visibleToClients?: boolean; // Si es visible para usuarios tipo cliente/viewer
    offerAcceptedDate?: string; // Fecha de aceptación de oferta (para Time to Hire)
    applicationStartedDate?: string; // Fecha de inicio de solicitud (para Application Completion Rate)
    applicationCompletedDate?: string; // Fecha de finalización de solicitud (para Application Completion Rate)
    /** Origen de incorporación al proceso masivo: formulario, manual o carga masiva */
    registrationOrigin?: 'formulario' | 'manual' | 'masivo';
    createdBy?: string;
    contactLockUserId?: string;
    contactLockUserName?: string;
    contactLockUntil?: string;
    contactLockReason?: 'upload' | 'success';
    /** Veces que postuló por formulario en este proceso (Tally) */
    applicationCount?: number;
    /** Primera postulación; createdAt refleja la última */
    firstApplicationAt?: string;
    /** Fecha de alta / última actualización del registro en sistema */
    createdAt?: string;
    criticalStageReviewedAt?: string; // Fecha en que un usuario revisó el candidato en etapa crítica (para ocultar alertas)
    metadataIa?: string; // Resumen/metadata generado por IA (OpenAI)
    scoreIa?: number; // Score/puntuación generado por IA
    psycholaboralEvaluation?: PsycholaboralEvaluation;
    /** Valores de columnas personalizadas (procesos masivos / tabla alta densidad) */
    bulkColumnValues?: Record<string, unknown>;
    /** Ficha complementaria enviada por el candidato (formulario público) */
    complementaryData?: ComplementaryFichaData;
    complementaryFilledAt?: string;
    /** Último envío a OpsFlow (marca denormalizada para listados) */
    opsflowSentAt?: string;
    opsflowLastPackageId?: string;
    opsflowDeliveryStatus?: WorkerHandoffDeliveryStatus;
}

export type UserRole = 'admin' | 'recruiter' | 'client' | 'viewer';

// Sistema de permisos por categorías
export type Permission = 
    // Procesos
    | 'processes.view' | 'processes.create' | 'processes.edit' | 'processes.delete'
    // Candidatos
    | 'candidates.view' | 'candidates.create' | 'candidates.edit' | 'candidates.delete' | 'candidates.archive' | 'candidates.export'
    // Calendario
    | 'calendar.view' | 'calendar.create' | 'calendar.edit' | 'calendar.delete'
    // Reportes
    | 'reports.view' | 'reports.export'
    // Usuarios
    | 'users.view' | 'users.create' | 'users.edit' | 'users.delete'
    // Configuración
    | 'settings.view' | 'settings.edit'
    // Cartas/Documentos
    | 'letters.view' | 'letters.create' | 'letters.download'
    // Comparador
    | 'comparator.view' | 'comparator.export'
    // Formularios
    | 'forms.view' | 'forms.edit';

export interface PermissionCategory {
    id: string;
    name: string;
    description?: string;
    permissions: Permission[];
}

export type WorkerHandoffPackageStatus =
    | 'sent'
    | 'received'
    | 'processing'
    | 'completed'
    | 'rejected'
    | 'partially_completed';

export type WorkerHandoffItemStatus = 'pending' | 'accepted' | 'rejected' | 'assigned';

export interface WorkerSnapshotIdentity {
    /** Nombres de pila (sin apellidos). */
    nombres?: string;
    apellidoPaterno?: string;
    apellidoMaterno?: string;
    /** Nombre completo compuesto: nombres + apellidoPaterno + apellidoMaterno. */
    fullName?: string;
    dni?: string;
    email?: string;
    phone?: string;
    phone2?: string;
}

/** Motivo del handoff ATS → OpsFlow. */
export type WorkerHandoffPurpose = 'presentation' | 'hire';

export type ComplementaryHandoffStatus = 'complete' | 'incomplete' | 'missing';

export interface WorkerSnapshot {
    identity: WorkerSnapshotIdentity;
    fields: Record<string, string | number | boolean>;
    /**
     * Ficha complementaria completa (formulario público).
     * OpsFlow la usa en la bandeja de entrevista / presentación.
     */
        complementary?: ComplementaryFichaData;
    meta: {
        sourceCandidateId: string;
        sourceProcessId: string;
        sourceApp: string;
        snapshotVersion: number;
        includedFieldKeys: string[];
        /** Etiquetas legibles para claves de fields (catálogo + columnas del proceso). */
        fieldLabels?: Record<string, string>;
        capturedAt: string;
        /** Por defecto presentation: candidato a entrevista con área usuaria. */
        purpose?: WorkerHandoffPurpose;
        complementaryStatus?: ComplementaryHandoffStatus;
        complementaryFilledAt?: string;
        complementaryMissingFields?: string[];
    };
}

export type WorkerHandoffDeliveryStatus = 'pending' | 'delivered' | 'failed';

export interface WorkerHandoffPackage {
    id: string;
    sourceApp: string;
    targetApp: string;
    status: WorkerHandoffPackageStatus;
    workerCount: number;
    senderNote?: string;
    createdBy?: string;
    createdByName?: string;
    sentAt: string;
    receivedAt?: string;
    completedAt?: string;
    receiverNote?: string;
    payloadVersion: number;
    deliveryStatus?: WorkerHandoffDeliveryStatus;
    opsflowPackageId?: string;
    deliveryError?: string;
    deliveredAt?: string;
    createdAt: string;
    updatedAt: string;
    items?: WorkerHandoffItem[];
}

export interface WorkerHandoffItem {
    id: string;
    packageId: string;
    sourceCandidateId: string;
    sourceProcessId?: string;
    workerName: string;
    workerSnapshot: WorkerSnapshot;
    itemStatus: WorkerHandoffItemStatus;
    createdAt: string;
}

export interface CandidateHandoffHistoryEntry {
    itemId: string;
    packageId: string;
    sentAt: string;
    deliveryStatus?: WorkerHandoffDeliveryStatus;
    createdByName?: string;
    senderNote?: string;
    opsflowPackageId?: string;
    deliveryError?: string;
}

/** Acuerdo de reunión: quién trabaja qué proceso, en qué periodo. No modifica el proceso. */
export interface WorkPlanAssignment {
    id: string;
    processId: string;
    processTitle: string;
    userIds: string[];
    userNames: string[];
    startsAt: string;
    endsAt: string;
    allDay: boolean;
    note?: string;
    createdBy?: string;
    createdByName?: string;
    createdAt: string;
    updatedAt: string;
}

export type ShortlistColumnKey = 'presentacion' | 'entrevista' | 'finalista';
export type ShortlistStatus = 'open' | 'closed';
export type ShortlistMemberStatus = 'active' | 'rejected';
export type ShortlistEventType =
    | 'added'
    | 'comment'
    | 'moved'
    | 'rejected'
    | 'removed'
    | 'closed'
    | 'reopened'
    | 'access';

export interface ShortlistCounts {
    presentacion: number;
    entrevista: number;
    finalista: number;
    rejected: number;
}

export interface Shortlist {
    id: string;
    title: string;
    clientId?: string;
    clientLabel?: string;
    /** Primer DNI autorizado. En el enlace público es el DNI con el que entró esa persona. */
    accessDni: string;
    /** Documentos que pueden abrir la sala. En el enlace público solo figura el que se usó para entrar. */
    accessDnis: string[];
    /** DNI autorizados y el nombre con el que se identifican sus acciones. En el enlace público solo figura quien entró. */
    accessEntries: { dni: string; name: string }[];
    token: string;
    status: ShortlistStatus;
    showDocuments: boolean;
    showAssessments: boolean;
    showProfile: boolean;
    /** Datos que ve el cliente en la ficha. Si no está definido, se usa el conjunto por defecto. */
    clientFields?: ShortlistClientField[];
    /** Columnas de la vista tabla. Si no está definido, se arma con el paso y los datos ya publicados. */
    tableLayout?: ShortlistTableLayout;
    createdBy?: string;
    createdByName?: string;
    closedAt?: string;
    createdAt: string;
    updatedAt: string;
    counts: ShortlistCounts;
}

export interface ShortlistDocument {
    id: string;
    name: string;
    url: string;
    type: string;
}

export interface ShortlistTestSummary {
    id: string;
    name: string;
    summary: string;
}

export type ShortlistFieldKind =
    | 'phone'
    | 'email'
    | 'age'
    | 'location'
    | 'linkedin'
    | 'description'
    | 'salary'
    | 'experience'
    | 'education'
    | 'psychSuitability'
    | 'psychIntellectual'
    | 'psychPersonality'
    | 'psychCompetencies'
    | 'ficha'
    | 'column';

export type ShortlistTableFixedId =
    | 'name'
    | 'step'
    | 'status'
    | 'process'
    | 'stage'
    | 'rejection'
    | 'added'
    | 'marks'
    | 'documents'
    | 'tests';

/** Una columna de la vista tabla, con su orden y el encabezado que ve el cliente. */
export interface ShortlistTableColumnSpec {
    kind: 'fixed' | 'data';
    /** Id de la sala, o nombre del dato del postulante. */
    key: string;
    /** Título visible. Si falta, se usa el nombre del dato. */
    label?: string;
}

/** Columnas visibles de la vista tabla, compartidas por el equipo y el cliente. */
export interface ShortlistTableLayout {
    fixed: ShortlistTableFixedId[];
    /** Nombres de columnas del proceso. El cliente solo recibe estos valores. */
    data: string[];
    /** Orden y encabezados. Si está presente, define la tabla. */
    columns?: ShortlistTableColumnSpec[];
}

/** Un dato que la sala puede mostrar al cliente. La conclusión del informe no es un dato seleccionable. */
export interface ShortlistClientField {
    id: string;
    label: string;
    kind: ShortlistFieldKind;
    /** Nombre de la columna del proceso, cuando kind es column. */
    columnName?: string;
    /** Columnas del proceso que también contienen este dato, además del campo propio del candidato. */
    columnNames?: string[];
    /** Campo escalar de la ficha complementaria, cuando kind es ficha. */
    fichaKey?: string;
}

export interface ShortlistProfileField {
    id: string;
    label: string;
    value: string;
    href?: string;
    wide?: boolean;
}

/** Vista recortada para la sala. No incluye notas internas ni el historial del proceso. */
export interface ShortlistCandidateView {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    age?: number;
    province?: string;
    district?: string;
    description?: string;
    salaryExpectation?: string;
    linkedinUrl?: string;
    avatarUrl?: string;
    city?: string;
    documents: ShortlistDocument[];
    tests: ShortlistTestSummary[];
    profileFields: ShortlistProfileField[];
    /** Valores de las columnas publicadas en la vista tabla. */
    tableFields?: ShortlistProfileField[];
}

export interface ShortlistMember {
    id: string;
    shortlistId: string;
    candidateId: string;
    sourceProcessId?: string;
    sourceProcessTitle?: string;
    sourceStageId?: string;
    sourceStageName?: string;
    sourceClientLabel?: string;
    column: ShortlistColumnKey;
    status: ShortlistMemberStatus;
    rejectionReason?: string;
    rejectedAt?: string;
    addedByName?: string;
    addedAt: string;
    marks?: ShortlistMark[];
    /** Ids de adjuntos que ve el cliente. Null: todavía no hay una elección y se muestran todos. */
    visibleDocumentIds?: string[] | null;
    /** Asistencia por cita. La clave es el id del evento y el puesto del horario. */
    interviewAttendance?: Record<string, boolean>;
    candidate?: ShortlistCandidateView;
}

export type ShortlistMarkKey = 'contratar' | 'interesante' | 'perfil100' | 'perfil50' | 'no_cumple' | 'revisando' | 'descartado';

export interface ShortlistMark {
    key: ShortlistMarkKey;
    actorName: string;
    actorUserId?: string;
    actorType: 'staff' | 'client';
    at: string;
}

export interface ShortlistEvent {
    id: string;
    shortlistId: string;
    memberId?: string;
    candidateId?: string;
    eventType: ShortlistEventType;
    body?: string;
    payload?: Record<string, unknown>;
    actorType: 'staff' | 'client';
    actorName?: string;
    createdAt: string;
}

export interface ShortlistActor {
    actorType: 'staff' | 'client';
    actorName: string;
    actorUserId?: string;
}

export type Section = 
    | 'dashboard' 
    | 'processes' 
    | 'archived' 
    | 'candidates' 
    | 'forms' 
    | 'letters' 
    | 'calendar' 
    | 'planning'
    | 'reports' 
    | 'compare' 
    | 'bulk-import' 
    | 'bulk-processes'
    | 'opsflow-handoffs'
    | 'shortlists'
    | 'intelligence'
    | 'user-activity'
    | 'work-control'
    | 'users' 
    | 'settings';

export interface UserMessage {
    id: string;
    senderId: string;
    recipientId: string;
    text: string;
    readAt?: string;
    createdAt: string;
}

export type UserAlertType =
    | 'new_candidates'
    | 'stale_without_contact'
    | 'lock_expired'
    | 'no_new_in_process'
    | 'shortlist_message';

export type UserAlertSeverity = 'info' | 'warning' | 'urgent';

export interface UserAlert {
    id: string;
    type: UserAlertType;
    severity: UserAlertSeverity;
    title: string;
    message: string;
    processId?: string;
    processTitle?: string;
    shortlistId?: string;
    count?: number;
    candidateNames?: string[];
}

export interface User {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    password?: string;
    avatarUrl?: string;
    permissions?: Permission[]; // Permisos personalizados (sobrescribe los del rol)
    visibleSections?: Section[]; // Secciones visibles en el menú (si no se define, usa las del rol por defecto)
    allowedClientIds?: string[] | null; // IDs de clientes a los que el usuario tiene acceso (null o undefined = acceso a todos si su rol/permisos lo permiten)
    mattermostUserId?: string;
    mattermostUsername?: string;
    /** Control reforzado: pulso diario e informe semanal, por ejemplo trabajo remoto. */
    requiresWorkControl?: boolean;
}

// Basic definitions for unused types to satisfy compiler
export interface Form {
    id: string;
    name: string;
}

export interface Application {
    id: string;
    candidateId: string;
    processId: string;
}

export interface GoogleDriveConfig {
    connected: boolean;
    accessToken?: string;
    refreshToken?: string;
    tokenExpiry?: string;
    userEmail?: string;
    userName?: string;
    rootFolderId?: string; // Carpeta raíz en Google Drive (puede ser "Opalo ATS" o cualquier otra)
    rootFolderName?: string; // Nombre de la carpeta raíz
}

/** Punto de entrevista / sede para generar rutas en transporte público. */
export interface InterviewLocation {
    id: string;
    name: string;
    address: string;
}

/** Tarifa editable de transporte público (Lima Metropolitana). */
export interface TransportFareSetting {
    id: string;
    label: string;
    fare: number;
    formal: boolean;
}

/**
 * Qué avisos de seguimiento quedan apagados.
 * Por defecto todo está encendido: solo se listan clientes o procesos excluidos.
 */
export interface UserAlertSettings {
    disabledClientIds: string[];
    disabledProcessIds: string[];
}

export interface AppSettings {
    database: {
        apiUrl: string;
        apiToken: string;
    };
    fileStorage: {
        provider: string;
        connected: boolean;
    };
    googleDrive?: GoogleDriveConfig;
    currencySymbol: string;
    appName: string;
    logoUrl: string;
    poweredByLogoUrl?: string; // Logo para mostrar en el footer del sidebar con "POWERED BY"
    customLabels: { [key: string]: string };
    dashboardLayout?: string[]; // orden de widgets del dashboard
    templates?: { id: string; name: string; docxBase64: string }[]; // plantillas DOCX guardadas
    reportTheme?: {
        primaryColor?: string; // hex
        accentColor?: string;  // hex
        coverTitle?: string;
        footerText?: string;
        /** Imagen de portada del PDF psicolaboral (URL o data URL). Si no hay, se usa la imagen del proceso masivo o una predeterminada. */
        psycholaboralHeroImageUrl?: string | null;
        /** Texto breve bajo el título del informe (invita a leer; editable en Configuración). */
        psycholaboralIntroText?: string | null;
        /** Frase de cierre del PDF psicolaboral (antes del pie legal). */
        psycholaboralClosingText?: string | null;
    };
    candidateSources?: string[]; // Opciones configurables para el campo "fuentes" de candidatos
    provinces?: string[]; // Opciones configurables para el campo "provincia" de candidatos
    districts?: { [province: string]: string[] }; // Opciones configurables para el campo "distrito" de candidatos, organizadas por provincia
    interviewLocations?: InterviewLocation[]; // Sedes para rutas en transporte público hacia entrevistas
    /** Tarifas aproximadas de transporte público para estimación de costos de ruta. */
    transportFares?: TransportFareSetting[];
    /** Clientes y procesos para los que no se generan avisos de seguimiento. */
    userAlertSettings?: UserAlertSettings;
    psycholaboralInventory?: PsycholaboralInventory;
}

export interface FormIntegration {
    id: string;
    platform: 'Tally' | 'Google Forms' | 'Microsoft Forms' | string;
    formName: string;
    formIdOrUrl: string;
    processId: string;
    webhookUrl: string;
    fieldMapping?: FieldMapping; // Mapeo personalizado de campos
}

// Mapeo de campos: campo de Tally -> campo del candidato
export interface FieldMapping {
    // Campo en Tally (key o label) -> Campo en el candidato
    [tallyField: string]: string;
}

export interface InterviewEvent {
    id: string;
    title: string;
    start: Date;
    end: Date;
    candidateId: string;
    interviewerId: string;
    notes?: string;
    attendeeEmails?: string[]; // Emails de los asistentes a la reunión
}