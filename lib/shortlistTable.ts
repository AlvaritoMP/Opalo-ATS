import type { Shortlist, ShortlistEvent, ShortlistMember, ShortlistTableColumnSpec, ShortlistTableFixedId, ShortlistTableLayout } from '../types';
import { normalizeColumnNameKey } from './bulkTableColumns';
import { SHORTLIST_MARKS } from './shortlistPeople';
import { clientVisibleDocuments, shortlistColumnLabel } from './shortlists';

export const SHORTLIST_TABLE_FIXED: { id: ShortlistTableFixedId; label: string }[] = [
    { id: 'name', label: 'Candidato' },
    { id: 'step', label: 'Paso' },
    { id: 'status', label: 'Estado' },
    { id: 'process', label: 'Proceso' },
    { id: 'stage', label: 'Etapa de origen' },
    { id: 'rejection', label: 'Motivo de rechazo' },
    { id: 'added', label: 'Presentado' },
    { id: 'marks', label: 'Clasificación' },
    { id: 'documents', label: 'Documentos' },
    { id: 'tests', label: 'Pruebas' },
];

const FIXED_IDS = new Set<string>(SHORTLIST_TABLE_FIXED.map(column => column.id));

export interface ShortlistTableColumn {
    id: string;
    label: string;
    kind: 'fixed' | 'data' | 'agenda' | 'attendance';
    /** Nombre del dato de origen, o la fecha de la cita, cuando el encabezado visible es otro. */
    source?: string;
}

export function defaultShortlistTableLayout(shortlist: Shortlist): ShortlistTableLayout {
    const data: string[] = [];
    const seen = new Set<string>();
    if (shortlist.showProfile) {
        for (const field of shortlist.clientFields || []) {
            const names = field.columnNames?.length
                ? field.columnNames
                : (field.columnName ? [field.columnName] : []);
            for (const name of names) addDataName(data, seen, name);
        }
    }
    return { fixed: ['name', 'step', 'status', 'process'], data };
}

export function parseShortlistTableLayout(raw: unknown): ShortlistTableLayout | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const row = raw as Record<string, unknown>;
    const columns = parseColumnSpecs(row.columns);
    if (!Array.isArray(row.fixed) && !Array.isArray(row.data) && !columns) return undefined;
    const fixed = columns
        ? columns.flatMap(column => column.kind === 'fixed' && isFixedId(column.key) ? [column.key] : [])
        : (Array.isArray(row.fixed) ? row.fixed : [])
            .filter((item): item is ShortlistTableFixedId => typeof item === 'string' && FIXED_IDS.has(item));
    const data: string[] = [];
    const seen = new Set<string>();
    const dataNames = columns
        ? columns.flatMap(column => column.kind === 'data' ? [column.key] : [])
        : (Array.isArray(row.data) ? row.data : []);
    for (const item of dataNames) {
        if (typeof item !== 'string') continue;
        addDataName(data, seen, item);
    }
    if (!fixed.includes('name')) fixed.unshift('name');
    return { fixed, data, columns };
}

export function activeShortlistTableLayout(shortlist: Shortlist): ShortlistTableLayout {
    return shortlist.tableLayout ?? defaultShortlistTableLayout(shortlist);
}

export function dataColumnNamesForShortlist(shortlist: Shortlist): string[] {
    const layout = activeShortlistTableLayout(shortlist);
    if (layout.columns?.length) {
        return layout.columns.flatMap(column => column.kind === 'data' ? [column.key] : []);
    }
    return layout.data;
}

export function fixedColumnLabel(id: string): string {
    return SHORTLIST_TABLE_FIXED.find(column => column.id === id)?.label || id;
}

export function visibleShortlistTableColumns(shortlist: Shortlist): ShortlistTableColumn[] {
    const layout = activeShortlistTableLayout(shortlist);
    const specs: ShortlistTableColumnSpec[] = layout.columns?.length
        ? layout.columns
        : [
            ...layout.fixed.map(id => ({ kind: 'fixed' as const, key: id })),
            ...layout.data.map(name => ({ kind: 'data' as const, key: name })),
        ];
    const columns: ShortlistTableColumn[] = [];
    const seen = new Set<string>();
    for (const spec of specs) {
        if (spec.kind === 'fixed') {
            if (!isFixedId(spec.key) || !columnAllowed(shortlist, spec.key)) continue;
            if (seen.has(`fixed:${spec.key}`)) continue;
            seen.add(`fixed:${spec.key}`);
            columns.push({
                id: spec.key,
                label: spec.label?.trim() || fixedColumnLabel(spec.key),
                kind: 'fixed',
            });
            continue;
        }
        const key = normalizeColumnNameKey(spec.key);
        if (!key || seen.has(`data:${key}`)) continue;
        seen.add(`data:${key}`);
        columns.push({
            id: `data:${key}`,
            label: spec.label?.trim() || dataColumnHeader(shortlist, spec.key),
            source: spec.key,
            kind: 'data',
        });
    }
    if (!columns.some(column => column.id === 'name')) {
        columns.unshift({ id: 'name', label: fixedColumnLabel('name'), kind: 'fixed' });
    }
    return columns;
}

export function fixedColumnsOffered(shortlist: Shortlist): { id: ShortlistTableFixedId; label: string }[] {
    return SHORTLIST_TABLE_FIXED.filter(column => columnAllowed(shortlist, column.id));
}

/** La primera cita de todos va en la misma columna. La segunda y la tercera abren la columna siguiente. */
export function agendaTableColumns(events: ShortlistEvent[]): ShortlistTableColumn[] {
    let max = 0;
    const counts = new Map<string, number>();
    for (const event of events) {
        if (event.payload?.kind !== 'appointment' || !event.memberId) continue;
        const next = (counts.get(event.memberId) || 0) + appointmentSlots(event).length;
        counts.set(event.memberId, next);
        if (next > max) max = next;
    }
    return Array.from({ length: max }, (_, index) => {
        const number = index + 1;
        const source = String(number);
        return [
            {
                id: `agenda:${number}`,
                label: `${number}.ª entrevista`,
                kind: 'agenda' as const,
                source,
            },
            {
                id: `attendance:${number}`,
                label: `Asist. ${number}`,
                kind: 'attendance' as const,
                source,
            },
        ];
    }).flat();
}

export function agendaTableCell(member: ShortlistMember, events: ShortlistEvent[], indexKey: string): string {
    const slot = interviewSlotAt(member.id, events, indexKey);
    if (!slot) return '';
    const hours = slot.start && slot.end ? `${slot.start}–${slot.end}` : slot.start;
    return [formatTableSlotDate(slot.date), hours, slot.modality].filter(Boolean).join(' ');
}

export function attendanceTableCell(member: ShortlistMember, events: ShortlistEvent[], indexKey: string): string {
    const slot = interviewSlotAt(member.id, events, indexKey);
    if (!slot) return '';
    return member.interviewAttendance?.[slot.key] ? 'Sí' : 'No';
}

export function interviewSlotAt(memberId: string, events: ShortlistEvent[], indexKey: string): MemberInterviewSlot | undefined {
    const index = Number(indexKey) - 1;
    if (!Number.isInteger(index) || index < 0) return undefined;
    return memberInterviewSlots(memberId, events)[index];
}

/** Amarillo si asistió a alguna cita. Rojo si ya pasó al menos una y no se marcó ninguna asistencia. */
export function interviewCardTone(member: ShortlistMember, events: ShortlistEvent[]): 'attended' | 'missed' | null {
    const slots = memberInterviewSlots(member.id, events);
    if (slots.length === 0) return null;
    const marks = member.interviewAttendance || {};
    if (slots.some(slot => marks[slot.key])) return 'attended';
    const today = interviewDayKey(new Date());
    if (slots.some(slot => slot.date < today)) return 'missed';
    return null;
}

export interface MemberInterviewSlot {
    key: string;
    date: string;
    start: string;
    end: string;
    modality: string;
}

export function shortlistTableCell(member: ShortlistMember, column: ShortlistTableColumn): string {
    if (column.kind === 'data') {
        const wanted = normalizeColumnNameKey(column.source || column.label);
        const match = (member.candidate?.tableFields || []).find(field => (
            field.id === `column:${wanted}` || normalizeColumnNameKey(field.label) === wanted
        ));
        return match?.value || '';
    }
    if (column.id === 'name') return member.candidate?.name || 'Candidato';
    if (column.id === 'step') return shortlistColumnLabel(member.column);
    if (column.id === 'status') return member.status === 'rejected' ? 'Rechazado' : 'Activo';
    if (column.id === 'process') return member.sourceProcessTitle || '';
    if (column.id === 'stage') return member.sourceStageName || '';
    if (column.id === 'rejection') return member.rejectionReason || '';
    if (column.id === 'added') {
        if (!member.addedAt) return '';
        const date = new Date(member.addedAt);
        return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('es-PE');
    }
    if (column.id === 'marks') {
        return (member.marks || [])
            .map(mark => SHORTLIST_MARKS.find(item => item.key === mark.key)?.label || mark.key)
            .join(', ');
    }
    if (column.id === 'documents') return clientVisibleDocuments(member).map(doc => doc.name).join('\n');
    if (column.id === 'tests') return (member.candidate?.tests || []).map(test => `${test.name}: ${test.summary}`).join('\n');
    return '';
}

export function shortlistTableMatrix(shortlist: Shortlist, members: ShortlistMember[]): { columns: ShortlistTableColumn[]; rows: string[][] } {
    const columns = visibleShortlistTableColumns(shortlist);
    return {
        columns,
        rows: members.map(member => columns.map(column => shortlistTableCell(member, column))),
    };
}

export function shortlistTableTsv(headers: string[], rows: string[][]): string {
    const lines = [headers, ...rows].map(row => row.map(tsvCell).join('\t'));
    return lines.join('\n');
}

function parseColumnSpecs(raw: unknown): ShortlistTableColumnSpec[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const specs: ShortlistTableColumnSpec[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const kind = row.kind === 'fixed' || row.kind === 'data' ? row.kind : null;
        const key = typeof row.key === 'string' ? row.key.trim() : '';
        if (!kind || !key) continue;
        if (kind === 'fixed' && !isFixedId(key)) continue;
        if (kind === 'data' && !normalizeColumnNameKey(key)) continue;
        const id = kind === 'fixed' ? `fixed:${key}` : `data:${normalizeColumnNameKey(key)}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const label = typeof row.label === 'string' ? row.label.trim() : '';
        specs.push({ kind, key, label: label || undefined });
    }
    if (specs.length === 0) return undefined;
    if (!specs.some(column => column.kind === 'fixed' && column.key === 'name')) {
        specs.unshift({ kind: 'fixed', key: 'name' });
    }
    return specs;
}

function isFixedId(value: string): value is ShortlistTableFixedId {
    return FIXED_IDS.has(value);
}

function dataColumnHeader(shortlist: Shortlist, name: string): string {
    const key = normalizeColumnNameKey(name);
    for (const field of shortlist.clientFields || []) {
        const names = field.columnNames?.length
            ? field.columnNames
            : (field.columnName ? [field.columnName] : []);
        if (!names.some(item => normalizeColumnNameKey(item) === key)) continue;
        const label = field.label.trim();
        if (label) return label;
    }
    return name;
}

function columnAllowed(shortlist: Shortlist, id: ShortlistTableFixedId): boolean {
    if (id === 'documents') return shortlist.showDocuments;
    if (id === 'tests') return shortlist.showAssessments;
    return true;
}

function addDataName(data: string[], seen: Set<string>, name: string): void {
    const clean = name.trim();
    const key = normalizeColumnNameKey(clean);
    if (!clean || !key || seen.has(key)) return;
    seen.add(key);
    data.push(clean);
}

function appointmentSlots(event: ShortlistEvent): { date: string; start: string; end: string }[] {
    const slots = Array.isArray(event.payload?.slots) ? event.payload.slots : [];
    const parsed: { date: string; start: string; end: string }[] = [];
    for (const item of slots) {
        const slot = item && typeof item === 'object' ? item as { date?: string; start?: string; end?: string } : {};
        if (!slot.date) continue;
        parsed.push({ date: slot.date, start: slot.start || '', end: slot.end || '' });
    }
    return parsed;
}

export function memberInterviewSlots(memberId: string, events: ShortlistEvent[]): MemberInterviewSlot[] {
    const slots: MemberInterviewSlot[] = [];
    for (const event of events) {
        if (event.memberId !== memberId || event.payload?.kind !== 'appointment') continue;
        const modality = event.payload?.modality === 'virtual'
            ? 'Virtual'
            : event.payload?.modality === 'presencial' ? 'Presencial' : '';
        appointmentSlots(event).forEach((slot, index) => {
            slots.push({ key: `${event.id}:${index}`, ...slot, modality });
        });
    }
    slots.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.key.localeCompare(b.key));
    return slots;
}

function interviewDayKey(date: Date): string {
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

function formatTableSlotDate(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return value;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
}

function tsvCell(value: string): string {
    if (/[\t\n\r"]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
    return value;
}
