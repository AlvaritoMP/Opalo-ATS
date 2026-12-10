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

export function buildPublicShortlistUrl(token: string): string {
    const url = new URL(window.location.origin);
    url.searchParams.set('sala', token);
    return url.toString();
}

export function shareShortlistOnWhatsApp(input: { title: string; token: string; accessDni: string; clientLabel?: string }): void {
    const url = buildPublicShortlistUrl(input.token);
    const greeting = input.clientLabel
        ? `Hola. Le compartimos la presentación de candidatos de ${input.clientLabel}.`
        : 'Hola. Le compartimos una presentación de candidatos.';
    const text = [
        greeting,
        input.title,
        '',
        'Entre con este enlace:',
        url,
        '',
        `Use este DNI para ingresar: ${input.accessDni}`,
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
