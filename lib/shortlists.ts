import type { ShortlistColumnKey, ShortlistDocument, ShortlistEvent, ShortlistMember } from '../types';
import { normalizeDniDigits } from './complementaryFicha';

export const SHORTLIST_COLUMNS: { key: ShortlistColumnKey; label: string; hint: string }[] = [
    { key: 'presentacion', label: 'Presentación', hint: 'El cliente revisa la ficha' },
    { key: 'entrevista', label: 'Entrevista', hint: 'Pasa a entrevista' },
    { key: 'finalista', label: 'Finalista', hint: 'Queda designado finalista' },
];

const COLUMN_INDEX: Record<ShortlistColumnKey, number> = {
    presentacion: 0,
    entrevista: 1,
    finalista: 2,
};

/** Documentos que el cliente puede ver. Sin una elección guardada, siguen los que ya estaban publicados. */
export function clientVisibleDocuments(member: ShortlistMember): ShortlistDocument[] {
    const documents = member.candidate?.documents || [];
    if (member.visibleDocumentIds == null) return documents;
    const allowed = new Set(member.visibleDocumentIds);
    return documents.filter(document => allowed.has(document.id));
}

export function documentSharedWithClient(member: ShortlistMember, documentId: string): boolean {
    if (member.visibleDocumentIds == null) return true;
    return member.visibleDocumentIds.includes(documentId);
}

export function shortlistColumnLabel(column: ShortlistColumnKey): string {
    return SHORTLIST_COLUMNS.find(item => item.key === column)?.label || column;
}

export function nextShortlistColumn(column: ShortlistColumnKey): ShortlistColumnKey | null {
    const index = COLUMN_INDEX[column];
    return SHORTLIST_COLUMNS[index + 1]?.key || null;
}

/** El cliente solo avanza un paso. El equipo puede corregir hacia cualquier columna. */
export function canMoveShortlistColumn(
    from: ShortlistColumnKey,
    to: ShortlistColumnKey,
    mode: 'staff' | 'client'
): boolean {
    if (from === to) return false;
    if (mode === 'staff') return true;
    return COLUMN_INDEX[to] === COLUMN_INDEX[from] + 1;
}

export function createShortlistToken(): string {
    const bytes = new Uint8Array(18);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function normalizeAccessDni(value?: string | null): string {
    return normalizeDniDigits(value);
}

export function isValidAccessDni(value?: string | null): boolean {
    return normalizeAccessDni(value).length >= 8;
}

export const MAX_ACCESS_DNIS = 30;

/** Lee los DNI guardados en la sala. Un valor antiguo, de un solo documento, sigue siendo válido. */
export function parseStoredAccessDnis(value?: string | null): string[] {
    const seen = new Set<string>();
    const dnis: string[] = [];
    for (const part of String(value || '').split(/[,;\n]+/)) {
        const groups = part.trim().split(/\s+/).map(chunk => normalizeAccessDni(chunk)).filter(Boolean);
        const tokens = groups.length > 1 && groups.every(group => group.length >= 8)
            ? groups
            : [normalizeAccessDni(part)];
        for (const dni of tokens) {
            if (dni.length < 8 || seen.has(dni)) continue;
            seen.add(dni);
            dnis.push(dni);
        }
    }
    return dnis;
}

/** Separa lo que escribió el equipo: un DNI por campo, o varios en el mismo campo separados por coma, espacio o salto de línea. */
export function collectAccessDnis(values: string[]): { dnis: string[]; invalid: string[] } {
    const invalid: string[] = [];
    const chunks: string[] = [];
    for (const value of values) {
        const trimmed = value.trim();
        if (!trimmed) continue;
        if (/[,;\n]/.test(trimmed)) {
            for (const piece of trimmed.split(/[,;\n]+/)) {
                const text = piece.trim();
                if (text) chunks.push(text);
            }
            continue;
        }
        const groups = trimmed.split(/\s+/).filter(Boolean);
        const normalizedGroups = groups.map(group => normalizeAccessDni(group));
        if (groups.length > 1 && normalizedGroups.every(group => group.length >= 8)) {
            chunks.push(...groups);
            continue;
        }
        chunks.push(trimmed);
    }
    const seen = new Set<string>();
    const dnis: string[] = [];
    for (const chunk of chunks) {
        const dni = normalizeAccessDni(chunk);
        if (dni.length < 8) {
            invalid.push(chunk);
            continue;
        }
        if (seen.has(dni)) continue;
        seen.add(dni);
        dnis.push(dni);
    }
    return { dnis, invalid };
}

export function assertAccessDnis(values: string[]): string[] {
    const { dnis, invalid } = collectAccessDnis(values);
    if (invalid.length > 0) {
        throw new Error(`Cada DNI de acceso debe tener al menos 8 dígitos. Revise: ${invalid.join(', ')}.`);
    }
    if (dnis.length === 0) throw new Error('Agregue al menos un DNI de acceso.');
    if (dnis.length > MAX_ACCESS_DNIS) throw new Error(`Puede habilitar hasta ${MAX_ACCESS_DNIS} DNI en una sala.`);
    return dnis;
}

export function accessDniIsAllowed(allowed: string[], entered?: string | null): boolean {
    const dni = normalizeAccessDni(entered);
    return dni.length >= 8 && allowed.includes(dni);
}

export function formatAccessDnis(dnis: string[], limit = 0): string {
    const clean = dnis.filter(Boolean);
    if (limit > 0 && clean.length > limit) {
        return `${clean.slice(0, limit).join(', ')} y ${clean.length - limit} más`;
    }
    return clean.join(', ');
}

export function buildPublicShortlistUrl(token: string): string {
    const url = new URL(window.location.origin);
    url.searchParams.set('sala', token);
    return url.toString();
}

export function shareShortlistOnWhatsApp(input: { title: string; token: string; accessDni?: string; accessDnis?: string[]; clientLabel?: string }): void {
    const url = buildPublicShortlistUrl(input.token);
    const dnis = input.accessDnis?.length ? input.accessDnis : parseStoredAccessDnis(input.accessDni);
    const greeting = input.clientLabel
        ? `Hola. Le compartimos la presentación de candidatos de ${input.clientLabel}.`
        : 'Hola. Le compartimos una presentación de candidatos.';
    const dniLine = dnis.length <= 1
        ? `Use este DNI para ingresar: ${dnis[0] || ''}`
        : ['Puede ingresar con su DNI. Están habilitados:', ...dnis].join('\n');
    const text = [
        greeting,
        input.title,
        '',
        'Entre con este enlace:',
        url,
        '',
        dniLine,
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}

export function readPublicShortlistToken(): string | null {
    if (typeof window === 'undefined') return null;
    const token = new URLSearchParams(window.location.search).get('sala')?.trim() || '';
    if (token.length < 16) return null;
    return token;
}

export function isPublicShortlistRoute(): boolean {
    return readPublicShortlistToken() !== null;
}

export function shortlistEventText(event: ShortlistEvent): string {
    const payload = event.payload || {};
    const name = typeof payload.candidateName === 'string' ? payload.candidateName : 'un candidato';
    const from = typeof payload.from === 'string' ? shortlistColumnLabel(payload.from as ShortlistColumnKey) : '';
    const to = typeof payload.to === 'string' ? shortlistColumnLabel(payload.to as ShortlistColumnKey) : '';
    switch (event.eventType) {
        case 'added':
            return `presentó a ${name}`;
        case 'moved':
            return from && to ? `pasó a ${name} de ${from} a ${to}` : `movió a ${name}`;
        case 'rejected':
            return `rechazó a ${name}`;
        case 'removed':
            return `quitó a ${name} de la sala`;
        case 'comment':
            if (payload.kind === 'appointment') return `agendó la cita final de ${name}`;
            if (payload.kind === 'interview') return 'marcó la disponibilidad de la sala';
            if (payload.scope === 'room') return 'comentó en la sala';
            return `comentó sobre ${name}`;
        case 'closed':
            return 'cerró la sala';
        case 'reopened':
            return 'reabrió la sala';
        case 'access':
            return 'ingresó a la sala';
        default:
            return 'registró una acción';
    }
}

export function formatShortlistWhen(value?: string): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString('es-PE', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function calendarDaysSince(value?: string): number | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const now = new Date();
    const start = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(0, Math.round((today - start) / 86_400_000));
}

export function shortlistCreatedMessage(value?: string): string {
    const days = calendarDaysSince(value);
    if (days == null || !value) return '';
    const when = new Date(value).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
    if (days === 0) return `Esta sala se creó hoy, ${when}.`;
    if (days === 1) return `Esta sala se creó el ${when}, hace 1 día.`;
    return `Esta sala se creó el ${when}, hace ${days} días.`;
}

export function presentedAgeLabel(value?: string): string {
    const days = calendarDaysSince(value);
    if (days == null) return '';
    if (days === 0) return 'Presentado hoy';
    if (days === 1) return 'Presentado hace 1 día';
    return `Presentado hace ${days} días`;
}
