import { supabase } from '../supabase';
import { APP_NAME } from '../appConfig';
import { isMissingColumnError, isMissingTableError } from '../supabaseColumnErrors';
import { toUuidOrNull } from '../uuid';
import {
    accessDniIsAllowed,
    assertAccessEntries,
    canMoveShortlistColumn,
    clientVisibleDocuments,
    createShortlistToken,
    normalizeAccessDni,
    parseStoredAccessEntries,
    serializeAccessEntries,
} from '../shortlists';
import { composeWorkerFullName, identityFromDbRow } from '../candidateIdentity';
import { buildLegacyColumnIdToName, normalizeColumnNameKey } from '../bulkTableColumns';
import { normalizeImportTextCase } from '../importTextCase';
import {
    columnField,
    defaultShortlistClientFields,
    parseShortlistClientFields,
    resolveShortlistProfile,
    SHORTLIST_CANDIDATE_COLUMNS,
    type ShortlistProcessContext,
} from '../shortlistClientFields';
import { dataColumnNamesForShortlist, parseShortlistTableLayout } from '../shortlistTable';
import { mergePsycholaboralInventory } from '../psycholaboralUtils';
import { parseShortlistMarks, toggleShortlistMark } from '../shortlistPeople';
import type {
    Shortlist,
    ShortlistActor,
    ShortlistCandidateView,
    ShortlistClientField,
    ShortlistColumnKey,
    ShortlistCounts,
    ShortlistDocument,
    ShortlistEvent,
    ShortlistEventType,
    ShortlistMarkKey,
    ShortlistMember,
    ShortlistTableLayout,
    ShortlistTestSummary,
    UserAlert,
    BulkProcessConfig,
    CustomColumn,
} from '../../types';

const EMPTY_COUNTS: ShortlistCounts = { presentacion: 0, entrevista: 0, finalista: 0, rejected: 0 };
const SHORTLIST_COLUMNS =
    'id, title, client_id, client_label, access_dni, token, status, show_documents, show_assessments, show_profile, client_fields, created_by, created_by_name, closed_at, created_at, updated_at';
const SHORTLIST_MEMBER_COLUMNS =
    'id, shortlist_id, candidate_id, source_process_id, source_process_title, source_stage_id, source_stage_name, source_client_label, column_key, status, rejection_reason, rejected_at, added_by_name, added_at';
const SHORTLIST_EVENT_COLUMNS =
    'id, shortlist_id, member_id, candidate_id, event_type, body, payload, actor_type, actor_name, created_at';

const TEST_LABELS: Record<string, string> = {
    barsit: 'BARSIT',
    inteligencia: 'Inteligencia',
    personalidad: 'Personalidad',
    riesgo: 'Riesgo',
    atencion: 'Atención',
    esfuerzo: 'Esfuerzo',
};

const CANDIDATE_SELECTS = [
    'id, process_id, name, nombres, apellido_paterno, apellido_materno, email, phone, age, dni, source, address, province, district, description, salary_expectation, linkedin_url, avatar_url, assessment_results, psycholaboral_evaluation, complementary_data, bulk_column_values',
    'id, name, nombres, apellido_paterno, apellido_materno, email, phone, age, dni, source, address, province, district, description, salary_expectation, linkedin_url, avatar_url, bulk_column_values',
    'id, name, email, phone, age, dni, source, address, province, district, description, salary_expectation, linkedin_url, avatar_url, assessment_results, psycholaboral_evaluation, complementary_data, bulk_column_values',
    'id, name, email, phone, age, dni, province, district, description, salary_expectation, linkedin_url, avatar_url',
];

export class ShortlistSchemaError extends Error {
    constructor() {
        super('Falta crear las tablas de shortlists. En Supabase, ejecute MIGRATION_ADD_SHORTLISTS.sql.');
        this.name = 'ShortlistSchemaError';
    }
}

function throwIfMissing(error: { message?: string; code?: string; status?: number } | null): void {
    if (isMissingTableError(error)) throw new ShortlistSchemaError();
}

function asObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
}

function textOf(value: unknown): string {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return typeof value === 'string' ? value.trim() : '';
}

function clientNotice(row: { event_type?: unknown; body?: unknown; payload?: unknown }): { title: string; body: string } {
    const payload = asObject(row.payload);
    const name = textOf(payload.candidateName) || 'un candidato';
    const eventType = textOf(row.event_type);
    if (eventType === 'moved') {
        const step = payload.to === 'finalista' ? 'Finalista' : payload.to === 'entrevista' ? 'Entrevista' : 'el siguiente paso';
        return { title: 'Decisión en shortlist', body: `Pasó a ${name} a ${step}.` };
    }
    if (eventType === 'rejected') {
        const reason = textOf(row.body);
        return { title: 'Rechazo en shortlist', body: reason ? `Rechazó a ${name}: ${reason}` : `Rechazó a ${name}.` };
    }
    if (payload.kind === 'interview') {
        return { title: 'Disponibilidad en shortlist', body: 'Marcó la disponibilidad de la sala para entrevistas.' };
    }
    const body = textOf(row.body);
    if (payload.scope === 'room') {
        return { title: 'Mensaje en shortlist', body: body || 'Comentó en la sala.' };
    }
    return { title: 'Mensaje en shortlist', body: body || `Comentó sobre ${name}.` };
}

function bulkValue(bulk: Record<string, unknown>, keys: string[]): string {
    const wanted = new Set(keys);
    for (const [key, value] of Object.entries(bulk)) {
        const bare = key.startsWith('__name__') ? key.slice('__name__'.length) : key;
        const norm = normalizeColumnNameKey(bare).replace(/_/g, ' ');
        if (!wanted.has(norm)) continue;
        const text = textOf(value);
        if (text) return text;
    }
    return '';
}

function displayNameFromRow(row: Record<string, unknown>): string {
    const identity = identityFromDbRow(row);
    const bulk = asObject(row.bulk_column_values);
    const nombres = identity.nombres || bulkValue(bulk, ['nombres', 'nombre']);
    const apellidoPaterno = identity.apellidoPaterno || bulkValue(bulk, ['apellido paterno', 'ap paterno']);
    const apellidoMaterno = identity.apellidoMaterno || bulkValue(bulk, ['apellido materno', 'ap materno']);
    const composed = composeWorkerFullName(nombres, apellidoPaterno, apellidoMaterno);
    const legacy = textOf(row.name);
    if (!composed) return legacy || 'Sin nombre';
    if (!legacy) return composed;
    return composed.split(/\s+/).length >= legacy.split(/\s+/).length ? composed : legacy;
}

async function loadProcessContexts(ids: string[]): Promise<{ byProcess: Map<string, ShortlistProcessContext>; allColumns: { id: string; name: string }[] }> {
    const byProcess = new Map<string, ShortlistProcessContext>();
    const allColumns: { id: string; name: string }[] = [];
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return { byProcess, allColumns };
    const { data, error } = await supabase
        .from('processes')
        .select('id, bulk_config')
        .in('id', unique)
        .eq('app_name', APP_NAME);
    if (error || !data) return { byProcess, allColumns };
    const seen = new Set<string>();
    for (const row of data) {
        const config = asObject(typeof row.bulk_config === 'string' ? safeJson(row.bulk_config) : row.bulk_config);
        const columns = Array.isArray(config.customColumns) ? config.customColumns : [];
        const psych = asObject(config.psycholaboral);
        const competencies = Array.isArray(psych.competencies) ? psych.competencies : [];
        const parsed: CustomColumn[] = columns.flatMap(item => {
            const column = asObject(item);
            const id = textOf(column.id);
            const name = textOf(column.name);
            const type = textOf(column.type);
            const columnType: CustomColumn['type'] = type === 'number' || type === 'checkbox' || type === 'date' || type === 'select' || type === 'route' || type === 'route_cost'
                ? type
                : 'text';
            return id && name ? [{ id, name, type: columnType }] : [];
        });
        for (const column of parsed) {
            if (seen.has(column.id)) continue;
            seen.add(column.id);
            allColumns.push(column);
        }
        byProcess.set(String(row.id), {
            columns: parsed,
            competencies: competencies.flatMap(item => {
                const competency = asObject(item);
                const id = textOf(competency.id);
                const name = textOf(competency.name);
                return id && name ? [{ id, name }] : [];
            }),
            legacyIdToName: buildLegacyColumnIdToName(config as BulkProcessConfig, parsed),
        });
    }
    return { byProcess, allColumns };
}

async function loadPsychInventory() {
    const { data, error } = await supabase
        .from('app_settings')
        .select('psycholaboral_inventory')
        .eq('app_name', APP_NAME)
        .maybeSingle();
    if (error || !data?.psycholaboral_inventory) return mergePsycholaboralInventory(null);
    const raw = typeof data.psycholaboral_inventory === 'string'
        ? safeJson(data.psycholaboral_inventory)
        : data.psycholaboral_inventory;
    return mergePsycholaboralInventory(raw as never);
}

function safeJson(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function clientFieldsOf(shortlist: Shortlist): ShortlistClientField[] {
    return shortlist.showProfile ? (shortlist.clientFields ?? defaultShortlistClientFields()) : [];
}

async function loadCandidateViews(
    ids: string[],
    shortlist: Shortlist,
    sourceProcessByCandidate: Map<string, string> = new Map(),
): Promise<Record<string, ShortlistCandidateView>> {
    const [rows, documents, inventory] = await Promise.all([
        loadCandidateRows(ids),
        loadDocuments(ids),
        loadPsychInventory(),
    ]);
    const processIds = [
        ...rows.map(row => textOf(row.process_id)),
        ...ids.map(id => sourceProcessByCandidate.get(id) || ''),
    ];
    const { byProcess, allColumns } = await loadProcessContexts(processIds);
    const fields = clientFieldsOf(shortlist);
    const views: Record<string, ShortlistCandidateView> = {};
    for (const row of rows) {
        const id = String(row.id);
        const own = byProcess.get(textOf(row.process_id));
        const source = byProcess.get(sourceProcessByCandidate.get(id) || '');
        const process = own && source && own !== source
            ? {
                columns: [...own.columns, ...source.columns],
                competencies: [...own.competencies, ...source.competencies],
                legacyIdToName: { ...(source.legacyIdToName || {}), ...(own.legacyIdToName || {}) },
            }
            : (own || source);
        const profile = resolveShortlistProfile(row, fields, process, inventory, allColumns);
        const tableColumnFields = dataColumnNamesForShortlist(shortlist).map(name => columnField(name));
        const tableProfile = tableColumnFields.length
            ? resolveShortlistProfile(row, tableColumnFields, process, inventory, allColumns)
            : { profileFields: [] };
        views[id] = {
            id,
            name: displayNameFromRow(row),
            age: profile.age,
            province: profile.province,
            district: profile.district,
            city: profile.city,
            avatarUrl: textOf(row.avatar_url) || undefined,
            documents: shortlist.showDocuments ? documents[id] || [] : [],
            tests: shortlist.showAssessments ? summarizeTests(row.assessment_results) : [],
            profileFields: profile.profileFields,
            tableFields: tableProfile.profileFields,
        };
    }
    void persistCorrectedProse(rows, allColumns);
    return views;
}

function persistCorrectedProse(
    rows: Record<string, unknown>[],
    columns: { id: string; name: string }[],
): void {
    const nameById = new Map(columns.map(column => [column.id, column.name]));
    const writes: PromiseLike<unknown>[] = [];
    for (const row of rows) {
        const id = textOf(row.id);
        if (!id) continue;
        const description = textOf(row.description);
        if (description) {
            const fixed = normalizeImportTextCase(description, { field: 'description' });
            if (fixed !== description) {
                writes.push(
                    supabase.from('candidates').update({ description: fixed }).eq('id', id).eq('app_name', APP_NAME)
                );
            }
        }
        const bulk = asObject(row.bulk_column_values);
        const next: Record<string, unknown> = { ...bulk };
        let bulkChanged = false;
        for (const [key, value] of Object.entries(bulk)) {
            if (typeof value !== 'string' || !value.trim()) continue;
            const field = key.startsWith('__name__') ? key.slice('__name__'.length) : nameById.get(key);
            if (!field) continue;
            const fixed = normalizeImportTextCase(value, { field });
            if (fixed === value) continue;
            next[key] = fixed;
            bulkChanged = true;
        }
        if (bulkChanged) {
            writes.push(
                supabase.from('candidates').update({ bulk_column_values: next }).eq('id', id).eq('app_name', APP_NAME)
            );
        }
    }
    if (writes.length === 0) return;
    void Promise.all(writes).catch(() => undefined);
}

function dbToShortlist(row: Record<string, unknown>, counts: ShortlistCounts = EMPTY_COUNTS): Shortlist {
    const accessEntries = parseStoredAccessEntries(textOf(row.access_dni));
    const accessDnis = accessEntries.map(entry => entry.dni);
    return {
        id: String(row.id),
        title: textOf(row.title),
        clientId: textOf(row.client_id) || undefined,
        clientLabel: textOf(row.client_label) || undefined,
        accessDni: accessDnis[0] || normalizeAccessDni(textOf(row.access_dni)),
        accessDnis,
        accessEntries,
        token: textOf(row.token),
        status: row.status === 'closed' ? 'closed' : 'open',
        showDocuments: row.show_documents !== false,
        showAssessments: row.show_assessments !== false,
        showProfile: row.show_profile !== false,
        clientFields: parseShortlistClientFields(row.client_fields),
        tableLayout: parseShortlistTableLayout(row.table_columns),
        createdBy: textOf(row.created_by) || undefined,
        createdByName: textOf(row.created_by_name) || undefined,
        closedAt: textOf(row.closed_at) || undefined,
        createdAt: textOf(row.created_at),
        updatedAt: textOf(row.updated_at),
        counts,
    };
}

function parseInterviewAttendance(row: Record<string, unknown>): Record<string, boolean> {
    if (!Object.prototype.hasOwnProperty.call(row, 'interview_attendance')) return {};
    let raw = row.interview_attendance;
    if (typeof raw === 'string') {
        try {
            raw = JSON.parse(raw);
        } catch {
            return {};
        }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const marks: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (value === true && key.trim()) marks[key] = true;
    }
    return marks;
}

function parseVisibleDocumentIds(row: Record<string, unknown>): string[] | null {
    if (!Object.prototype.hasOwnProperty.call(row, 'visible_document_ids')) return null;
    const raw = row.visible_document_ids;
    if (raw == null) return null;
    if (typeof raw === 'string') {
        try {
            return parseVisibleDocumentIds({ visible_document_ids: JSON.parse(raw) });
        } catch {
            return null;
        }
    }
    if (!Array.isArray(raw)) return null;
    return raw.filter((id): id is string => typeof id === 'string' && id.trim() !== '').map(id => id.trim());
}

function dbToMember(row: Record<string, unknown>): ShortlistMember {
    const column = textOf(row.column_key);
    return {
        id: String(row.id),
        shortlistId: String(row.shortlist_id),
        candidateId: String(row.candidate_id),
        sourceProcessId: textOf(row.source_process_id) || undefined,
        sourceProcessTitle: textOf(row.source_process_title) || undefined,
        sourceStageId: textOf(row.source_stage_id) || undefined,
        sourceStageName: textOf(row.source_stage_name) || undefined,
        sourceClientLabel: textOf(row.source_client_label) || undefined,
        column: column === 'entrevista' || column === 'finalista' ? column : 'presentacion',
        status: row.status === 'rejected' ? 'rejected' : 'active',
        rejectionReason: textOf(row.rejection_reason) || undefined,
        rejectedAt: textOf(row.rejected_at) || undefined,
        addedByName: textOf(row.added_by_name) || undefined,
        addedAt: textOf(row.added_at),
        marks: parseShortlistMarks(row.marks),
        visibleDocumentIds: parseVisibleDocumentIds(row),
        interviewAttendance: parseInterviewAttendance(row),
    };
}

function dbToEvent(row: Record<string, unknown>): ShortlistEvent {
    const payload = asObject(row.payload);
    return {
        id: String(row.id),
        shortlistId: String(row.shortlist_id),
        memberId: textOf(row.member_id) || undefined,
        candidateId: textOf(row.candidate_id) || undefined,
        eventType: textOf(row.event_type) as ShortlistEventType,
        body: textOf(row.body) || undefined,
        payload: Object.keys(payload).length ? payload : undefined,
        actorType: row.actor_type === 'client' ? 'client' : 'staff',
        actorName: textOf(row.actor_name) || undefined,
        createdAt: textOf(row.created_at),
    };
}

function summarizeTests(raw: unknown): ShortlistTestSummary[] {
    const tests = asObject(asObject(raw).tests);
    return Object.entries(tests).map(([id, value]) => {
        const state = asObject(value);
        const interpretation = asObject(state.interpretation);
        const title = textOf(interpretation.title);
        let summary = 'Pendiente';
        if (state.status === 'completed') {
            const score = typeof state.score === 'number' ? state.score : null;
            const max = typeof state.maxScore === 'number' ? state.maxScore : null;
            summary = title || (score !== null ? `Resultado ${score}${max !== null ? `/${max}` : ''}` : 'Realizada');
        } else if (state.status === 'in_progress' || typeof state.startedAt === 'string') {
            summary = 'En curso';
        }
        return { id, name: TEST_LABELS[id] || id, summary };
    });
}

async function loadCandidateRows(ids: string[]): Promise<Record<string, unknown>[]> {
    if (ids.length === 0) return [];
    let lastError: { message?: string; code?: string } | null = null;
    for (const fields of CANDIDATE_SELECTS) {
        const { data, error } = await supabase
            .from('candidates')
            .select(fields)
            .in('id', ids)
            .eq('app_name', APP_NAME);
        if (!error) return (data || []) as unknown as Record<string, unknown>[];
        lastError = error;
        if (!isMissingColumnError(error)) break;
    }
    if (lastError) console.error('[shortlists] candidatos', lastError);
    return [];
}

async function loadDocuments(ids: string[]): Promise<Record<string, ShortlistDocument[]>> {
    const grouped: Record<string, ShortlistDocument[]> = {};
    if (ids.length === 0) return grouped;
    const select = 'id, candidate_id, name, url, type';
    let result = await supabase
        .from('attachments')
        .select(select)
        .in('candidate_id', ids)
        .is('comment_id', null);
    if (result.error && isMissingColumnError(result.error)) {
        result = await supabase.from('attachments').select(select).in('candidate_id', ids);
    }
    if (result.error) {
        result = await supabase
            .from('attachments')
            .select(select)
            .in('candidate_id', ids)
            .is('comment_id', null)
            .eq('app_name', APP_NAME);
        if (result.error && isMissingColumnError(result.error)) {
            result = await supabase.from('attachments').select(select).in('candidate_id', ids).eq('app_name', APP_NAME);
        }
    }
    if (result.error) {
        console.error('[shortlists] documentos', result.error);
        return grouped;
    }
    for (const row of result.data || []) {
        const candidateId = textOf((row as { candidate_id?: string }).candidate_id);
        if (!candidateId) continue;
        const url = textOf((row as { url?: string }).url);
        const doc: ShortlistDocument = {
            id: String((row as { id: string }).id),
            name: textOf((row as { name?: string }).name) || 'Documento',
            url,
            type: textOf((row as { type?: string }).type),
        };
        if (!doc.url && !doc.name) continue;
        grouped[candidateId] = grouped[candidateId] || [];
        grouped[candidateId].push(doc);
    }
    return grouped;
}

async function attachViews(shortlist: Shortlist, members: ShortlistMember[]): Promise<ShortlistMember[]> {
    const sourceProcessByCandidate = new Map(members.map(member => [member.candidateId, member.sourceProcessId || '']));
    const views = await loadCandidateViews(members.map(member => member.candidateId), shortlist, sourceProcessByCandidate);
    return members.map(member => ({ ...member, candidate: views[member.candidateId] }));
}

async function insertEvent(input: {
    shortlistId: string;
    memberId?: string;
    candidateId?: string;
    eventType: ShortlistEventType;
    body?: string;
    payload?: Record<string, unknown>;
    actor: ShortlistActor;
}): Promise<void> {
    const { error } = await supabase.from('shortlist_events').insert({
        app_name: APP_NAME,
        shortlist_id: input.shortlistId,
        member_id: input.memberId || null,
        candidate_id: input.candidateId || null,
        event_type: input.eventType,
        body: input.body || null,
        payload: input.payload || null,
        actor_type: input.actor.actorType,
        actor_name: input.actor.actorName,
        actor_user_id: toUuidOrNull(input.actor.actorUserId) || null,
    });
    throwIfMissing(error);
    if (error) throw new Error(error.message);
}

async function requireOpen(shortlistId: string): Promise<void> {
    const { data, error } = await supabase
        .from('shortlists')
        .select('status')
        .eq('id', shortlistId)
        .eq('app_name', APP_NAME)
        .maybeSingle();
    throwIfMissing(error);
    if (error) throw new Error(error.message);
    if (!data || data.status !== 'open') throw new Error('Esta sala está cerrada.');
}

const MEMBER_SELECTS = [
    `${SHORTLIST_MEMBER_COLUMNS}, marks, visible_document_ids, interview_attendance`,
    `${SHORTLIST_MEMBER_COLUMNS}, marks, visible_document_ids`,
    `${SHORTLIST_MEMBER_COLUMNS}, marks`,
    SHORTLIST_MEMBER_COLUMNS,
];

async function loadRoom(shortlist: Shortlist): Promise<{ members: ShortlistMember[]; events: ShortlistEvent[] }> {
    const memberRows: Record<string, unknown>[] = [];
    let selectIndex = 0;
    for (let from = 0; from < 200; from += 50) {
        const page = await supabase
            .from('shortlist_members')
            .select(MEMBER_SELECTS[selectIndex])
            .eq('shortlist_id', shortlist.id)
            .eq('app_name', APP_NAME)
            .order('added_at', { ascending: true })
            .range(from, from + 49);
        if (page.error && isMissingColumnError(page.error) && selectIndex < MEMBER_SELECTS.length - 1) {
            selectIndex += 1;
            from = -50;
            memberRows.length = 0;
            continue;
        }
        throwIfMissing(page.error);
        if (page.error) throw new Error(page.error.message);
        const rows = (page.data || []) as unknown as Record<string, unknown>[];
        memberRows.push(...rows);
        if (rows.length < 50) break;
    }
    const eventsResult = await supabase
        .from('shortlist_events')
        .select(SHORTLIST_EVENT_COLUMNS)
        .eq('shortlist_id', shortlist.id)
        .eq('app_name', APP_NAME)
        .order('created_at', { ascending: false })
        .limit(50);
    throwIfMissing(eventsResult.error);
    if (eventsResult.error) throw new Error(eventsResult.error.message);
    const members = await attachViews(
        shortlist,
        memberRows.map(dbToMember)
    );
    const events = ((eventsResult.data || []) as unknown as Record<string, unknown>[]).map(dbToEvent);
    return { members, events };
}

export interface CreateShortlistInput {
    title: string;
    clientId?: string;
    clientLabel?: string;
    accessEntries: { dni: string; name: string }[];
    showDocuments: boolean;
    showAssessments: boolean;
    showProfile: boolean;
    clientFields?: ShortlistClientField[];
    actor: ShortlistActor;
}

export interface AddShortlistMemberInput {
    shortlistId: string;
    candidateId: string;
    candidateName: string;
    sourceProcessId?: string;
    sourceProcessTitle?: string;
    sourceStageId?: string;
    sourceStageName?: string;
    sourceClientId?: string;
    sourceClientLabel?: string;
    actor: ShortlistActor;
}

async function fetchShortlistRows(build: (columns: string) => PromiseLike<{ data: unknown; error: { message?: string; code?: string; status?: number } | null }>): Promise<unknown> {
    const withTable = `${SHORTLIST_COLUMNS}, table_columns`;
    const first = await build(withTable);
    throwIfMissing(first.error);
    const missingTable = first.error && isMissingColumnError(first.error) && (first.error.message || '').includes('table_columns');
    if (missingTable) {
        const second = await build(SHORTLIST_COLUMNS);
        throwIfMissing(second.error);
        if (second.error) throw new Error(second.error.message);
        return second.data;
    }
    if (first.error) throw new Error(first.error.message);
    return first.data;
}

export const shortlistsApi = {
    async list(): Promise<Shortlist[]> {
        const data = await fetchShortlistRows(columns => supabase
            .from('shortlists')
            .select(columns)
            .eq('app_name', APP_NAME)
            .order('created_at', { ascending: false })
            .limit(50));
        const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
        const counts = new Map<string, ShortlistCounts>();
        const ids = rows.map(row => String(row.id));
        if (ids.length > 0) {
            const members = await supabase
                .from('shortlist_members')
                .select('shortlist_id, column_key, status')
                .in('shortlist_id', ids)
                .eq('app_name', APP_NAME);
            throwIfMissing(members.error);
            if (members.error) throw new Error(members.error.message);
            for (const row of members.data || []) {
                const id = String(row.shortlist_id);
                const current = counts.get(id) || { ...EMPTY_COUNTS };
                if (row.status === 'rejected') current.rejected += 1;
                else if (row.column_key === 'entrevista') current.entrevista += 1;
                else if (row.column_key === 'finalista') current.finalista += 1;
                else current.presentacion += 1;
                counts.set(id, current);
            }
        }
        return rows.map(row => dbToShortlist(row, counts.get(String(row.id)) || { ...EMPTY_COUNTS }));
    },

    async create(input: CreateShortlistInput): Promise<Shortlist> {
        const title = input.title.trim();
        const entries = assertAccessEntries(input.accessEntries);
        if (!title) throw new Error('Escriba un nombre para la sala.');
        const inserted = await supabase
            .from('shortlists')
            .insert({
                app_name: APP_NAME,
                title,
                client_id: toUuidOrNull(input.clientId) || null,
                client_label: input.clientLabel?.trim() || null,
                access_dni: serializeAccessEntries(entries),
                token: createShortlistToken(),
                status: 'open',
                show_documents: input.showDocuments,
                show_assessments: input.showAssessments,
                show_profile: input.showProfile,
                client_fields: input.clientFields ?? defaultShortlistClientFields(),
                created_by: toUuidOrNull(input.actor.actorUserId) || null,
                created_by_name: input.actor.actorName,
            })
            .select('id')
            .single();
        throwIfMissing(inserted.error);
        if (isMissingColumnError(inserted.error) && (inserted.error.message || '').includes('client_fields')) {
            throw new Error('Falta la columna de datos del cliente. En Supabase, ejecute el ALTER de client_fields en MIGRATION_ADD_SHORTLISTS.sql.');
        }
        if (inserted.error) throw new Error(inserted.error.message);
        const data = await fetchShortlistRows(columns => supabase
            .from('shortlists')
            .select(columns)
            .eq('id', inserted.data.id)
            .single());
        return dbToShortlist(data as Record<string, unknown>);
    },

    async update(id: string, input: Omit<CreateShortlistInput, 'actor'>): Promise<Shortlist> {
        const title = input.title.trim();
        const entries = assertAccessEntries(input.accessEntries);
        if (!title) throw new Error('Escriba un nombre para la sala.');
        const updated = await supabase
            .from('shortlists')
            .update({
                title,
                client_id: toUuidOrNull(input.clientId) || null,
                client_label: input.clientLabel?.trim() || null,
                access_dni: serializeAccessEntries(entries),
                show_documents: input.showDocuments,
                show_assessments: input.showAssessments,
                show_profile: input.showProfile,
                client_fields: input.clientFields ?? defaultShortlistClientFields(),
                updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .eq('app_name', APP_NAME)
            .select('id');
        throwIfMissing(updated.error);
        if (isMissingColumnError(updated.error) && (updated.error.message || '').includes('client_fields')) {
            throw new Error('Falta la columna de datos del cliente. En Supabase, ejecute el ALTER de client_fields en MIGRATION_ADD_SHORTLISTS.sql.');
        }
        if (updated.error) throw new Error(updated.error.message);
        if (!updated.data?.length) throw new Error('No se pudo guardar la sala.');
        const data = await fetchShortlistRows(columns => supabase
            .from('shortlists')
            .select(columns)
            .eq('id', id)
            .eq('app_name', APP_NAME)
            .single());
        return dbToShortlist(data as Record<string, unknown>);
    },

    async updateTableLayout(id: string, layout: ShortlistTableLayout): Promise<void> {
        const { error } = await supabase
            .from('shortlists')
            .update({
                table_columns: layout,
                updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .eq('app_name', APP_NAME);
        throwIfMissing(error);
        if (error && isMissingColumnError(error) && (error.message || '').includes('table_columns')) {
            throw new Error('Falta la columna de la vista tabla. En Supabase, ejecute el ALTER de table_columns en MIGRATION_ADD_SHORTLISTS.sql.');
        }
        if (error) throw new Error(error.message);
    },

    async remove(id: string): Promise<void> {
        const { data, error } = await supabase
            .from('shortlists')
            .delete()
            .eq('id', id)
            .eq('app_name', APP_NAME)
            .select('id');
        throwIfMissing(error);
        if (error) throw new Error(error.message);
        if (!data?.length) throw new Error('No se pudo eliminar la sala.');
    },

    async listClientColumns(shortlistId?: string): Promise<string[]> {
        const names = new Map<string, string>();
        const add = (name: string) => {
            const clean = name.trim();
            const key = normalizeColumnNameKey(clean);
            if (!key || names.has(key)) return;
            names.set(key, clean);
        };
        for (const column of SHORTLIST_CANDIDATE_COLUMNS) add(column.label);
        const sorted = () => [...names.values()].sort((a, b) => a.localeCompare(b, 'es'));
        if (!shortlistId) return sorted();
        const { data: members, error: membersError } = await supabase
            .from('shortlist_members')
            .select('candidate_id, source_process_id')
            .eq('shortlist_id', shortlistId)
            .eq('app_name', APP_NAME);
        if (membersError || !members?.length) return sorted();
        const candidateIds = members.map(row => textOf(row.candidate_id)).filter(Boolean);
        const processIds = new Set(members.map(row => textOf(row.source_process_id)).filter(Boolean));
        if (candidateIds.length > 0) {
            const { data: candidates } = await supabase
                .from('candidates')
                .select('process_id')
                .in('id', candidateIds)
                .eq('app_name', APP_NAME);
            for (const row of candidates || []) {
                const processId = textOf(row.process_id);
                if (processId) processIds.add(processId);
            }
        }
        if (processIds.size === 0) return sorted();
        const { data, error } = await supabase
            .from('processes')
            .select('bulk_config')
            .in('id', [...processIds])
            .eq('app_name', APP_NAME);
        if (error || !data) return sorted();
        for (const row of data) {
            const config = asObject(typeof row.bulk_config === 'string' ? safeJson(row.bulk_config) : row.bulk_config);
            const hidden = new Set(
                (Array.isArray(config.hiddenColumns) ? config.hiddenColumns : []).map(item => textOf(item)).filter(Boolean),
            );
            const columns = Array.isArray(config.customColumns) ? config.customColumns : [];
            for (const item of columns) {
                const column = asObject(item);
                const id = textOf(column.id);
                const name = textOf(column.name);
                if (!name || hidden.has(id) || hidden.has(`custom_${id}`)) continue;
                add(name);
            }
        }
        return sorted();
    },

    async getRoom(id: string): Promise<{ shortlist: Shortlist; members: ShortlistMember[]; events: ShortlistEvent[] }> {
        const data = await fetchShortlistRows(columns => supabase
            .from('shortlists')
            .select(columns)
            .eq('id', id)
            .eq('app_name', APP_NAME)
            .maybeSingle());
        if (!data) throw new Error('No se encontró la sala.');
        const shortlist = dbToShortlist(data as Record<string, unknown>);
        const room = await loadRoom(shortlist);
        return { shortlist, ...room };
    },

    async openByToken(token: string, dni: string): Promise<
        | { ok: true; shortlist: Shortlist; members: ShortlistMember[]; events: ShortlistEvent[] }
        | { ok: false; reason: 'not_found' | 'closed' | 'dni' }
    > {
        const data = await fetchShortlistRows(columns => supabase
            .from('shortlists')
            .select(columns)
            .eq('token', token.trim())
            .eq('app_name', APP_NAME)
            .maybeSingle());
        if (!data) return { ok: false, reason: 'not_found' };
        const shortlist = dbToShortlist(data as Record<string, unknown>);
        if (shortlist.status !== 'open') return { ok: false, reason: 'closed' };
        const entered = normalizeAccessDni(dni);
        if (!accessDniIsAllowed(shortlist.accessDnis, entered)) return { ok: false, reason: 'dni' };
        const room = await loadRoom(shortlist);
        const members = room.members.map(member => member.candidate
            ? { ...member, candidate: { ...member.candidate, documents: clientVisibleDocuments(member) } }
            : member);
        const entry = shortlist.accessEntries.find(item => item.dni === entered) || { dni: entered, name: '' };
        const visible: Shortlist = { ...shortlist, accessDni: entered, accessDnis: [entered], accessEntries: [entry] };
        return { ok: true, shortlist: visible, members, events: room.events };
    },

    async membershipsForCandidate(candidateId: string): Promise<Pick<ShortlistMember, 'shortlistId' | 'column' | 'status'>[]> {
        const { data, error } = await supabase
            .from('shortlist_members')
            .select('shortlist_id, column_key, status')
            .eq('candidate_id', candidateId)
            .eq('app_name', APP_NAME);
        throwIfMissing(error);
        if (error) throw new Error(error.message);
        return (data || []).map(row => ({
            shortlistId: String(row.shortlist_id),
            column: row.column_key === 'entrevista' || row.column_key === 'finalista' ? row.column_key : 'presentacion',
            status: row.status === 'rejected' ? 'rejected' : 'active',
        }));
    },

    async addMember(input: AddShortlistMemberInput): Promise<void> {
        await requireOpen(input.shortlistId);
        const existing = await supabase
            .from('shortlist_members')
            .select('id, status')
            .eq('shortlist_id', input.shortlistId)
            .eq('candidate_id', input.candidateId)
            .eq('app_name', APP_NAME)
            .maybeSingle();
        throwIfMissing(existing.error);
        if (existing.error) throw new Error(existing.error.message);
        if (existing.data?.status === 'active') throw new Error('Este candidato ya está en la sala.');

        const payload = {
            source_process_id: toUuidOrNull(input.sourceProcessId) || null,
            source_process_title: input.sourceProcessTitle || null,
            source_stage_id: input.sourceStageId || null,
            source_stage_name: input.sourceStageName || null,
            source_client_label: input.sourceClientLabel || null,
            column_key: 'presentacion',
            status: 'active',
            rejection_reason: null,
            rejected_at: null,
            added_by: toUuidOrNull(input.actor.actorUserId) || null,
            added_by_name: input.actor.actorName,
            updated_at: new Date().toISOString(),
        };

        let memberId = existing.data?.id as string | undefined;
        if (memberId) {
            const { error } = await supabase.from('shortlist_members').update(payload).eq('id', memberId);
            if (error) throw new Error(error.message);
        } else {
            const { data, error } = await supabase
                .from('shortlist_members')
                .insert({
                    ...payload,
                    app_name: APP_NAME,
                    shortlist_id: input.shortlistId,
                    candidate_id: input.candidateId,
                })
                .select('id')
                .single();
            if (error) throw new Error(error.message);
            memberId = data.id as string;
        }

        await insertEvent({
            shortlistId: input.shortlistId,
            memberId,
            candidateId: input.candidateId,
            eventType: 'added',
            actor: input.actor,
            payload: {
                candidateName: input.candidateName,
                processTitle: input.sourceProcessTitle || null,
            },
        });
    },

    async moveMembers(memberIds: string[], to: ShortlistColumnKey, actor: ShortlistActor, mode: 'staff' | 'client'): Promise<void> {
        const unique = [...new Set(memberIds)];
        for (const memberId of unique) {
            await this.moveMember(memberId, to, actor, mode);
        }
    },

    async moveMember(memberId: string, to: ShortlistColumnKey, actor: ShortlistActor, mode: 'staff' | 'client'): Promise<void> {
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        if (member.status !== 'active') throw new Error('Este candidato está rechazado.');
        if (!canMoveShortlistColumn(member.column, to, mode)) {
            throw new Error('Solo puede avanzar a la siguiente etapa.');
        }
        const { error } = await supabase
            .from('shortlist_members')
            .update({ column_key: to, updated_at: new Date().toISOString() })
            .eq('id', memberId);
        if (error) throw new Error(error.message);
        await insertEvent({
            shortlistId: member.shortlistId,
            memberId,
            candidateId: member.candidateId,
            eventType: 'moved',
            actor,
            payload: {
                candidateName: member.candidate?.name || 'Candidato',
                from: member.column,
                to,
            },
        });
    },

    async rejectMember(memberId: string, reason: string, actor: ShortlistActor): Promise<void> {
        const text = reason.trim();
        if (!text) throw new Error('Escriba el sustento del rechazo.');
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        if (member.status === 'rejected') throw new Error('Este candidato ya está rechazado.');
        const { error } = await supabase
            .from('shortlist_members')
            .update({
                status: 'rejected',
                rejection_reason: text,
                rejected_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            })
            .eq('id', memberId);
        if (error) throw new Error(error.message);
        await insertEvent({
            shortlistId: member.shortlistId,
            memberId,
            candidateId: member.candidateId,
            eventType: 'rejected',
            body: text,
            actor,
            payload: {
                candidateName: member.candidate?.name || 'Candidato',
                from: member.column,
            },
        });
    },

    async reinstateMember(memberId: string, note: string, actor: ShortlistActor): Promise<void> {
        const text = note.trim();
        if (!text) throw new Error('Escriba la respuesta al motivo de rechazo.');
        if (actor.actorType !== 'staff') throw new Error('Solo el equipo puede reincorporar a un candidato.');
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        if (member.status !== 'rejected') throw new Error('Este candidato no está rechazado.');
        const { error } = await supabase
            .from('shortlist_members')
            .update({
                status: 'active',
                rejection_reason: null,
                rejected_at: null,
                updated_at: new Date().toISOString(),
            })
            .eq('id', memberId);
        if (error) throw new Error(error.message);
        await insertEvent({
            shortlistId: member.shortlistId,
            memberId,
            candidateId: member.candidateId,
            eventType: 'comment',
            body: text,
            actor,
            payload: {
                kind: 'reinstatement',
                candidateName: member.candidate?.name || 'Candidato',
                rejectionReason: member.rejectionReason || null,
                column: member.column,
            },
        });
    },

    async commentMember(memberId: string, body: string, actor: ShortlistActor): Promise<void> {
        const text = body.trim();
        if (!text) throw new Error('Escriba un comentario.');
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        await insertEvent({
            shortlistId: member.shortlistId,
            memberId,
            candidateId: member.candidateId,
            eventType: 'comment',
            body: text,
            actor,
            payload: { candidateName: member.candidate?.name || 'Candidato' },
        });
    },

    async commentOnRoom(shortlistId: string, body: string, actor: ShortlistActor): Promise<void> {
        const text = body.trim();
        if (!text) throw new Error('Escriba un comentario.');
        await requireOpen(shortlistId);
        await insertEvent({
            shortlistId,
            eventType: 'comment',
            body: text,
            actor,
            payload: { scope: 'room' },
        });
    },

    async setAvailability(
        shortlistId: string,
        input: {
            modality: 'presencial' | 'virtual';
            place: string;
            meetingLink?: string;
            slots: { date: string; start: string; end: string }[];
        },
        actor: ShortlistActor
    ): Promise<void> {
        const slots = input.slots.filter(slot => slot.date && slot.start && slot.end);
        if (slots.length === 0) throw new Error('Indique al menos una fecha con hora de inicio y fin.');
        const place = input.place.trim();
        const meetingLink = input.modality === 'virtual' ? (input.meetingLink || '').trim() : '';
        if (input.modality === 'presencial' && !place) throw new Error('Indique la dirección de la entrevista.');
        await requireOpen(shortlistId);
        const modalityLabel = input.modality === 'virtual' ? 'Virtual' : 'Presencial';
        const when = slots
            .map(slot => `${slot.date} ${slot.start}–${slot.end}`)
            .join('\n');
        const body = ['Disponibilidad de la sala', modalityLabel, place, meetingLink, when].filter(Boolean).join('\n');
        await insertEvent({
            shortlistId,
            eventType: 'comment',
            body,
            actor,
            payload: {
                kind: 'interview',
                modality: input.modality,
                place,
                meetingLink,
                slots,
            },
        });
    },

    async confirmAppointment(
        memberId: string,
        input: {
            modality: 'presencial' | 'virtual';
            place: string;
            meetingLink?: string;
            date: string;
            start: string;
            end: string;
        },
        actor: ShortlistActor
    ): Promise<void> {
        if (!input.date || !input.start || !input.end) throw new Error('Indique fecha, hora de inicio y hora de fin.');
        if (input.end <= input.start) throw new Error('La hora de fin debe ser posterior a la de inicio.');
        const place = input.place.trim();
        const meetingLink = input.modality === 'virtual' ? (input.meetingLink || '').trim() : '';
        if (input.modality === 'presencial' && !place) throw new Error('Indique la dirección de la cita.');
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        const modalityLabel = input.modality === 'virtual' ? 'Virtual' : 'Presencial';
        const body = [`Cita final · ${modalityLabel}`, place, meetingLink, `${input.date} ${input.start}–${input.end}`].filter(Boolean).join('\n');
        await insertEvent({
            shortlistId: member.shortlistId,
            memberId,
            candidateId: member.candidateId,
            eventType: 'comment',
            body,
            actor,
            payload: {
                kind: 'appointment',
                candidateName: member.candidate?.name || 'Candidato',
                modality: input.modality,
                place,
                meetingLink,
                slots: [{ date: input.date, start: input.start, end: input.end }],
            },
        });
    },

    async toggleMark(memberId: string, key: ShortlistMarkKey, actor: ShortlistActor): Promise<void> {
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        const next = toggleShortlistMark(member.marks, key, actor);
        const { error } = await supabase
            .from('shortlist_members')
            .update({ marks: next, updated_at: new Date().toISOString() })
            .eq('id', memberId)
            .eq('app_name', APP_NAME);
        if (error && isMissingColumnError(error)) {
            throw new Error('Falta actualizar la sala para guardar clasificaciones. Ejecute la migración de shortlists.');
        }
        if (error) throw new Error(error.message);
    },

    async setVisibleDocuments(memberId: string, documentIds: string[]): Promise<void> {
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        const ids = [...new Set(documentIds.map(id => id.trim()).filter(Boolean))];
        const { error } = await supabase
            .from('shortlist_members')
            .update({ visible_document_ids: ids, updated_at: new Date().toISOString() })
            .eq('id', memberId)
            .eq('app_name', APP_NAME);
        if (error && isMissingColumnError(error)) {
            throw new Error('Falta actualizar la sala para elegir documentos. Ejecute la migración de shortlists.');
        }
        if (error) throw new Error(error.message);
    },

    async setInterviewAttendance(memberId: string, slotKey: string, attended: boolean): Promise<void> {
        const member = await readMember(memberId);
        await requireOpen(member.shortlistId);
        const next = { ...(member.interviewAttendance || {}) };
        if (attended) next[slotKey] = true;
        else delete next[slotKey];
        const { error } = await supabase
            .from('shortlist_members')
            .update({ interview_attendance: next, updated_at: new Date().toISOString() })
            .eq('id', memberId)
            .eq('app_name', APP_NAME);
        if (error && isMissingColumnError(error)) {
            throw new Error('Falta actualizar la sala para guardar la asistencia. Ejecute la migración de shortlists.');
        }
        if (error) throw new Error(error.message);
    },

    async clientAlertsFor(userId: string): Promise<UserAlert[]> {
        const creatorId = toUuidOrNull(userId);
        if (!creatorId) return [];
        const rooms = await supabase
            .from('shortlists')
            .select('id, title')
            .eq('app_name', APP_NAME)
            .eq('created_by', creatorId);
        if (isMissingTableError(rooms.error) || rooms.error || !rooms.data?.length) return [];
        const ids = rooms.data.map(row => String(row.id));
        const events = await supabase
            .from('shortlist_events')
            .select('id, shortlist_id, event_type, body, payload, created_at')
            .eq('app_name', APP_NAME)
            .eq('actor_type', 'client')
            .in('shortlist_id', ids)
            .in('event_type', ['comment', 'rejected', 'moved'])
            .order('created_at', { ascending: false })
            .limit(200);
        if (events.error || !events.data) return [];
        const latest = new Map<string, { id: string; title: string; body: string; count: number }>();
        for (const row of events.data) {
            const shortlistId = String(row.shortlist_id);
            const notice = clientNotice(row);
            const current = latest.get(shortlistId);
            if (!current) latest.set(shortlistId, { id: String(row.id), title: notice.title, body: notice.body, count: 1 });
            else current.count += 1;
        }
        return rooms.data.flatMap(row => {
            const notice = latest.get(String(row.id));
            if (!notice) return [];
            const alert: UserAlert = {
                id: `shortlist-msg:${row.id}`,
                type: 'shortlist_message',
                severity: 'warning',
                title: notice.title,
                message: notice.body.length > 180 ? `${notice.body.slice(0, 177)}…` : notice.body,
                processTitle: textOf(row.title) || 'Sala',
                shortlistId: String(row.id),
                count: notice.count,
            };
            return [alert];
        });
    },

    async removeMember(memberId: string, actor: ShortlistActor): Promise<void> {
        const member = await readMember(memberId);
        await insertEvent({
            shortlistId: member.shortlistId,
            memberId,
            candidateId: member.candidateId,
            eventType: 'removed',
            actor,
            payload: { candidateName: member.candidate?.name || 'Candidato' },
        });
        const { error } = await supabase.from('shortlist_members').delete().eq('id', memberId);
        if (error) throw new Error(error.message);
    },

    async close(id: string, actor: ShortlistActor): Promise<void> {
        const { error } = await supabase
            .from('shortlists')
            .update({
                status: 'closed',
                closed_at: new Date().toISOString(),
                closed_by: toUuidOrNull(actor.actorUserId) || null,
                updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .eq('app_name', APP_NAME);
        throwIfMissing(error);
        if (error) throw new Error(error.message);
        await insertEvent({ shortlistId: id, eventType: 'closed', actor });
    },

    async reopen(id: string, actor: ShortlistActor): Promise<void> {
        const { error } = await supabase
            .from('shortlists')
            .update({
                status: 'open',
                closed_at: null,
                closed_by: null,
                updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .eq('app_name', APP_NAME);
        throwIfMissing(error);
        if (error) throw new Error(error.message);
        await insertEvent({ shortlistId: id, eventType: 'reopened', actor });
    },

    async logAccess(shortlistId: string, actorName?: string): Promise<void> {
        await insertEvent({
            shortlistId,
            eventType: 'access',
            actor: { actorType: 'client', actorName: actorName?.trim() || 'Cliente' },
        });
    },
};

async function readMember(memberId: string): Promise<ShortlistMember> {
    let result = await supabase
        .from('shortlist_members')
        .select(MEMBER_SELECTS[0])
        .eq('id', memberId)
        .eq('app_name', APP_NAME)
        .maybeSingle();
    for (let index = 1; result.error && isMissingColumnError(result.error) && index < MEMBER_SELECTS.length; index += 1) {
        result = await supabase
            .from('shortlist_members')
            .select(MEMBER_SELECTS[index])
            .eq('id', memberId)
            .eq('app_name', APP_NAME)
            .maybeSingle();
    }
    const { data, error } = result;
    throwIfMissing(error);
    if (error) throw new Error(error.message);
    if (!data) throw new Error('El candidato ya no está en la sala.');
    const member = dbToMember(data as unknown as Record<string, unknown>);
    const views = await loadCandidateRows([member.candidateId]);
    const name = views[0] ? displayNameFromRow(views[0]) : '';
    if (name) member.candidate = { id: member.candidateId, name, documents: [], tests: [], profileFields: [] };
    return member;
}
