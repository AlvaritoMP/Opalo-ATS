import type { ShortlistMark, ShortlistMarkKey } from '../types';

export interface ActorTone {
    bg: string;
    fg: string;
    border: string;
}

const TONES: ActorTone[] = [
    { bg: '#fef3c7', fg: '#92400e', border: '#f59e0b' },
    { bg: '#dbeafe', fg: '#1e3a8a', border: '#3b82f6' },
    { bg: '#dcfce7', fg: '#14532d', border: '#22c55e' },
    { bg: '#ffe4e6', fg: '#9f1239', border: '#f43f5e' },
    { bg: '#ede9fe', fg: '#5b21b6', border: '#8b5cf6' },
    { bg: '#ffedd5', fg: '#9a3412', border: '#f97316' },
    { bg: '#cffafe', fg: '#155e75', border: '#06b6d4' },
    { bg: '#fce7f3', fg: '#9d174d', border: '#ec4899' },
];

export const SHORTLIST_MARKS: Array<{ key: ShortlistMarkKey; label: string; emoji: string }> = [
    { key: 'contratar', label: 'Contratar', emoji: '⭐' },
    { key: 'interesante', label: 'Interesante', emoji: '👍' },
    { key: 'perfil100', label: '100% del perfil', emoji: '🎯' },
    { key: 'perfil50', label: '50% del perfil', emoji: '🟡' },
    { key: 'no_cumple', label: 'No cumple', emoji: '⛔' },
    { key: 'revisando', label: 'Revisando', emoji: '🔍' },
    { key: 'descartado', label: 'Descartado', emoji: '🚫' },
];

export function actorTone(name?: string | null): ActorTone {
    const key = (name || 'Equipo').trim().toLocaleLowerCase('es');
    let hash = 0;
    for (let index = 0; index < key.length; index += 1) {
        hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
    }
    return TONES[hash % TONES.length];
}

export function parseShortlistMarks(raw: unknown): ShortlistMark[] {
    if (!Array.isArray(raw)) return [];
    const keys = new Set(SHORTLIST_MARKS.map(mark => mark.key));
    const marks: ShortlistMark[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const key = typeof row.key === 'string' ? row.key : '';
        if (!keys.has(key as ShortlistMarkKey)) continue;
        const actorName = typeof row.actorName === 'string' ? row.actorName.trim() : '';
        if (!actorName) continue;
        marks.push({
            key: key as ShortlistMarkKey,
            actorName,
            actorUserId: typeof row.actorUserId === 'string' ? row.actorUserId : undefined,
            actorType: row.actorType === 'client' ? 'client' : 'staff',
            at: typeof row.at === 'string' ? row.at : '',
        });
    }
    return marks;
}

export function sameMarkAuthor(
    mark: ShortlistMark,
    actor: { actorName: string; actorUserId?: string; actorType: 'staff' | 'client' }
): boolean {
    if (actor.actorUserId && mark.actorUserId) return mark.actorUserId === actor.actorUserId;
    return mark.actorType === actor.actorType && mark.actorName === actor.actorName;
}

export function toggleShortlistMark(
    marks: ShortlistMark[] | undefined,
    key: ShortlistMarkKey,
    actor: { actorName: string; actorUserId?: string; actorType: 'staff' | 'client' }
): ShortlistMark[] {
    const current = marks || [];
    const mine = (mark: ShortlistMark) => mark.key === key && sameMarkAuthor(mark, actor);
    if (current.some(mine)) return current.filter(mark => !mine(mark));
    return [...current, {
        key,
        actorName: actor.actorName,
        actorUserId: actor.actorUserId,
        actorType: actor.actorType,
        at: new Date().toISOString(),
    }];
}

export function meetingHref(value?: string | null): string | null {
    const text = (value || '').trim();
    if (!text) return null;
    if (/^https?:\/\//i.test(text)) return text;
    if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(text)) return `https://${text}`;
    return null;
}
