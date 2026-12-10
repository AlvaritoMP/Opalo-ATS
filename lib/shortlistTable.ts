import type { Shortlist, ShortlistMember, ShortlistTableFixedId, ShortlistTableLayout } from '../types';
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
    kind: 'fixed' | 'data';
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
    if (!Array.isArray(row.fixed) && !Array.isArray(row.data)) return undefined;
    const fixed = (Array.isArray(row.fixed) ? row.fixed : [])
        .filter((item): item is ShortlistTableFixedId => typeof item === 'string' && FIXED_IDS.has(item));
    const data: string[] = [];
    const seen = new Set<string>();
    for (const item of Array.isArray(row.data) ? row.data : []) {
        if (typeof item !== 'string') continue;
        addDataName(data, seen, item);
    }
    if (!fixed.includes('name')) fixed.unshift('name');
    return { fixed, data };
}

export function activeShortlistTableLayout(shortlist: Shortlist): ShortlistTableLayout {
    return shortlist.tableLayout ?? defaultShortlistTableLayout(shortlist);
}

export function dataColumnNamesForShortlist(shortlist: Shortlist): string[] {
    return activeShortlistTableLayout(shortlist).data;
}

export function visibleShortlistTableColumns(shortlist: Shortlist): ShortlistTableColumn[] {
    const layout = activeShortlistTableLayout(shortlist);
    const fixed = layout.fixed.filter(id => columnAllowed(shortlist, id));
    if (!fixed.includes('name')) fixed.unshift('name');
    const columns: ShortlistTableColumn[] = fixed.map(id => ({
        id,
        label: SHORTLIST_TABLE_FIXED.find(column => column.id === id)?.label || id,
        kind: 'fixed',
    }));
    const seen = new Set<string>();
    for (const name of layout.data) {
        const key = normalizeColumnNameKey(name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        columns.push({ id: `data:${key}`, label: name, kind: 'data' });
    }
    return columns;
}

export function fixedColumnsOffered(shortlist: Shortlist): { id: ShortlistTableFixedId; label: string }[] {
    return SHORTLIST_TABLE_FIXED.filter(column => columnAllowed(shortlist, column.id));
}

export function shortlistTableCell(member: ShortlistMember, column: ShortlistTableColumn): string {
    if (column.kind === 'data') {
        const wanted = normalizeColumnNameKey(column.label);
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

function tsvCell(value: string): string {
    if (/[\t\n\r"]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
    return value;
}
