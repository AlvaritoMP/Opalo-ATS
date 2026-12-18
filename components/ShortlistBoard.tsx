import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Settings } from 'lucide-react';
import {
    SHORTLIST_COLUMNS,
    canMoveShortlistColumn,
    clientVisibleDocuments,
    documentSharedWithClient,
    formatShortlistWhen,
    nextShortlistColumn,
    presentedAgeLabel,
    shortlistColumnLabel,
    shortlistCreatedMessage,
    shortlistEventText,
} from '../lib/shortlists';
import { openAttachment } from '../lib/openAttachment';
import { downloadShortlistDocument, isGoogleDriveFileUrl } from '../lib/api/shortlistDocuments';
import { interviewCardTone } from '../lib/shortlistTable';
import { actorTone, meetingHref, sameMarkAuthor, SHORTLIST_MARKS } from '../lib/shortlistPeople';
import type { Shortlist, ShortlistActor, ShortlistColumnKey, ShortlistDocument, ShortlistEvent, ShortlistMark, ShortlistMarkKey, ShortlistMember } from '../types';

export interface ShortlistBoardProps {
    shortlist: Shortlist;
    members: ShortlistMember[];
    events: ShortlistEvent[];
    mode: 'staff' | 'client';
    /** Muestra la interfaz del cliente sin guardar movimientos, comentarios ni rechazos. */
    readOnly?: boolean;
    busy?: boolean;
    onMove: (memberId: string, column: ShortlistColumnKey) => void;
    onMoveMany?: (memberIds: string[], column: ShortlistColumnKey) => void;
    onReject: (memberId: string, reason: string) => void;
    onReinstate?: (memberId: string, note: string) => void;
    onComment: (memberId: string, body: string) => void;
    onCommentRoom: (body: string) => void;
    onSetAvailability?: (proposal: InterviewProposal) => void;
    onConfirmAppointment?: (memberId: string, appointment: FinalAppointment) => void;
    onRemove?: (memberId: string) => void;
    onOpenProcess?: (processId: string) => void;
    onToggleMark?: (memberId: string, key: ShortlistMarkKey) => void;
    onSetVisibleDocuments?: (memberId: string, documentIds: string[]) => void;
    onToggleAttendance?: (memberId: string, slotKey: string, attended: boolean) => void;
    viewer?: ShortlistActor;
}

export interface InterviewProposal {
    modality: 'presencial' | 'virtual';
    place: string;
    meetingLink?: string;
    slots: { date: string; start: string; end: string }[];
}

export interface FinalAppointment {
    modality: 'presencial' | 'virtual';
    place: string;
    meetingLink?: string;
    date: string;
    start: string;
    end: string;
}

function memberName(member: ShortlistMember): string {
    return member.candidate?.name || 'Candidato no disponible';
}

function foldSearch(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function memberMatchesSearch(member: ShortlistMember, needle: string): boolean {
    if (!needle) return true;
    const text = foldSearch([
        memberName(member),
        member.sourceProcessTitle,
        member.sourceStageName,
        member.candidate?.city,
        member.candidate?.district,
        member.candidate?.phone,
        member.candidate?.email,
    ].filter(Boolean).join(' '));
    return text.includes(needle);
}

function upcomingAppointment(events: ShortlistEvent[], memberId: string): { label: string } | null {
    const today = dayKey(new Date());
    let best: { date: string; start: string } | null = null;
    for (const event of events) {
        if (event.memberId !== memberId || event.payload?.kind !== 'appointment') continue;
        const slots = Array.isArray(event.payload?.slots) ? event.payload.slots : [];
        for (const item of slots) {
            const slot = item && typeof item === 'object' ? item as { date?: string; start?: string; end?: string } : {};
            if (!slot.date || slot.date < today) continue;
            const start = slot.start || '';
            if (!best || slot.date < best.date || (slot.date === best.date && start < best.start)) {
                best = { date: slot.date, start };
            }
        }
    }
    if (!best) return null;
    return { label: [formatSlotDate(best.date), best.start].filter(Boolean).join(' ') };
}

function formatSlotDate(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return value;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
}

async function openShortlistDocument(shortlist: Shortlist, doc: ShortlistDocument): Promise<void> {
    if (/\/folders\//i.test(doc.url || '')) {
        throw new Error('La carpeta de documentos no se comparte.');
    }
    if (isGoogleDriveFileUrl(doc.url)) {
        await downloadShortlistDocument({
            token: shortlist.token,
            dni: shortlist.accessDni || shortlist.accessDnis[0] || '',
            attachmentId: doc.id,
            fallbackName: doc.name,
        });
        return;
    }
    if (!openAttachment(doc)) throw new Error('No se pudo abrir el documento.');
}

function useNarrowScreen(): boolean {
    const query = '(max-width: 1023px), (hover: none) and (pointer: coarse)';
    const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
    useEffect(() => {
        const media = window.matchMedia(query);
        const onChange = () => setMatches(media.matches);
        onChange();
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
    }, []);
    return matches;
}

export const ShortlistBoard: React.FC<ShortlistBoardProps> = ({
    shortlist,
    members,
    events,
    mode,
    readOnly,
    busy,
    onMove,
    onMoveMany,
    onReject,
    onReinstate,
    onComment,
    onCommentRoom,
    onSetAvailability,
    onConfirmAppointment,
    onRemove,
    onOpenProcess,
    onToggleMark,
    onSetVisibleDocuments,
    viewer,
}) => {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draggingId, setDraggingId] = useState<string | null>(null);
    const [sideTab, setSideTab] = useState<'comments' | 'agenda' | 'history'>('comments');
    const [lockedNote, setLockedNote] = useState('');
    const [phonePane, setPhonePane] = useState<'board' | 'comments' | 'agenda' | 'history'>('board');
    const [phoneColumn, setPhoneColumn] = useState<ShortlistColumnKey | 'rejected'>('presentacion');
    const [cardQuery, setCardQuery] = useState('');
    const [pickedIds, setPickedIds] = useState<string[]>([]);
    const phone = useNarrowScreen();
    const closed = shortlist.status === 'closed';
    const roomComments = events.filter(event => event.eventType === 'comment' && event.payload?.scope === 'room').slice().reverse();
    const active = members.filter(member => member.status === 'active');
    const rejected = members.filter(member => member.status === 'rejected');
    const cardNeedle = foldSearch(cardQuery);
    const shown = active.filter(member => memberMatchesSearch(member, cardNeedle));
    const shownRejected = rejected.filter(member => memberMatchesSearch(member, cardNeedle));
    const attendedCount = shown.filter(member => interviewCardTone(member, events) === 'attended').length;
    const missedCount = shown.filter(member => interviewCardTone(member, events) === 'missed').length;
    const pickedMembers = active.filter(member => pickedIds.includes(member.id));
    const selected = members.find(member => member.id === selectedId) || null;

    const togglePicked = (memberId: string) => {
        setPickedIds(current => current.includes(memberId) ? current.filter(id => id !== memberId) : [...current, memberId]);
    };

    const toggleColumnPicked = (memberIds: string[]) => {
        setPickedIds(current => {
            const allIn = memberIds.every(id => current.includes(id));
            if (allIn) return current.filter(id => !memberIds.includes(id));
            return [...current, ...memberIds.filter(id => !current.includes(id))];
        });
    };

    const relocate = (memberIds: string[], column: ShortlistColumnKey) => {
        if (readOnly) {
            setDraggingId(null);
            lockChange();
            return;
        }
        if (closed || busy || memberIds.length === 0) return;
        if (memberIds.length === 1 || !onMoveMany) {
            memberIds.forEach(memberId => onMove(memberId, column));
        } else {
            onMoveMany(memberIds, column);
        }
        setPickedIds(current => current.filter(id => !memberIds.includes(id)));
    };

    const commentsByMember = useMemo(() => {
        const map = new Map<string, ShortlistEvent[]>();
        for (const event of events) {
            if (!event.memberId) continue;
            if (event.eventType !== 'comment' && event.eventType !== 'rejected') continue;
            if (event.payload?.kind === 'interview' || event.payload?.kind === 'appointment') continue;
            const list = map.get(event.memberId) || [];
            list.push(event);
            map.set(event.memberId, list);
        }
        for (const list of map.values()) {
            list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        }
        return map;
    }, [events]);

    const lockChange = () => {
        setLockedNote('Esta vista solo verifica la interfaz. No se guardó ningún cambio.');
    };

    const dropOn = (column: ShortlistColumnKey) => {
        if (!draggingId) return;
        const sourceIds = pickedIds.includes(draggingId) ? pickedMembers.map(member => member.id) : [draggingId];
        const movable = active
            .filter(member => sourceIds.includes(member.id) && canMoveShortlistColumn(member.column, column, mode))
            .map(member => member.id);
        setDraggingId(null);
        if (readOnly) {
            lockChange();
            return;
        }
        if (closed || movable.length === 0) return;
        relocate(movable, column);
    };

    return (
        <div className={`space-y-3 ${phone ? 'pb-20' : ''}`}>
            {lockedNote && (
                <p className="text-sm text-amber-950 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{lockedNote}</p>
            )}
            {shortlistCreatedMessage(shortlist.createdAt) && (
                <p className="text-sm text-gray-700 bg-white border border-gray-200 rounded-lg px-3 py-2">
                    {shortlistCreatedMessage(shortlist.createdAt)}
                </p>
            )}
            {phone && phonePane === 'board' && (
                <div className="sticky top-0 z-20 -mx-1 px-1 py-2 bg-gray-50">
                    <div className="flex gap-1.5 overflow-x-auto">
                            {SHORTLIST_COLUMNS.map(column => {
                                const count = shown.filter(member => member.column === column.key).length;
                                const selectedColumn = phoneColumn === column.key;
                                return (
                                    <button
                                        key={column.key}
                                        type="button"
                                        onClick={() => setPhoneColumn(column.key)}
                                        className={`shrink-0 px-3 py-2 rounded-full text-xs font-medium ${selectedColumn ? 'bg-primary-600 text-white' : 'bg-white border border-gray-300 text-gray-700'}`}
                                    >
                                        {column.label} {count}
                                    </button>
                                );
                            })}
                            {shownRejected.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setPhoneColumn('rejected')}
                                    className={`shrink-0 px-3 py-2 rounded-full text-xs font-medium ${phoneColumn === 'rejected' ? 'bg-red-700 text-white' : 'bg-white border border-red-200 text-red-700'}`}
                                >
                                    Rechazados {shownRejected.length}
                                </button>
                            )}
                    </div>
                </div>
            )}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_680px] gap-4 items-start">
            <div className={`space-y-4 min-w-0 ${phone && phonePane !== 'board' ? 'hidden' : ''}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <input
                        value={cardQuery}
                        onChange={event => setCardQuery(event.target.value)}
                        placeholder="Buscar candidato"
                        className="w-full sm:max-w-xs border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white"
                    />
                    {events.some(event => event.payload?.kind === 'appointment') && (
                        <div className="flex items-center gap-3 text-[11px] text-gray-600">
                            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-yellow-500 bg-yellow-300" /> Asistió {attendedCount}</span>
                            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-red-500 bg-red-300" /> No asistió {missedCount}</span>
                        </div>
                    )}
                </div>
                {pickedMembers.length > 0 && !closed && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2">
                        <span className="text-sm font-medium text-gray-800">{pickedMembers.length} seleccionados</span>
                        {SHORTLIST_COLUMNS.map(column => {
                            const moving = pickedMembers.filter(member => canMoveShortlistColumn(member.column, column.key, mode));
                            if (moving.length === 0) return null;
                            return (
                                <button
                                    key={column.key}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => relocate(moving.map(member => member.id), column.key)}
                                    className="text-sm px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-800 disabled:opacity-40"
                                >
                                    Mover a {column.label} ({moving.length})
                                </button>
                            );
                        })}
                        {pickedMembers.every(member => !SHORTLIST_COLUMNS.some(column => canMoveShortlistColumn(member.column, column.key, mode))) && (
                            <span className="text-sm text-gray-600">No hay una etapa siguiente para esta selección.</span>
                        )}
                        <button type="button" onClick={() => setPickedIds([])} className="text-sm text-gray-600 hover:underline">
                            Quitar selección
                        </button>
                    </div>
                )}
                <div className={phone ? '' : 'grid grid-cols-1 md:grid-cols-3 gap-3'}>
                    {SHORTLIST_COLUMNS.map(column => {
                        if (phone && phoneColumn !== column.key) return null;
                        const cards = shown.filter(member => member.column === column.key);
                        return (
                            <section
                                key={column.key}
                                className={`bg-gray-100 rounded-xl p-3 ${phone ? '' : 'min-h-[280px]'}`}
                                onDragOver={event => {
                                    if (draggingId) event.preventDefault();
                                }}
                                onDrop={event => {
                                    event.preventDefault();
                                    dropOn(column.key);
                                }}
                            >
                                <header className="flex items-center justify-between mb-3 px-1 gap-2">
                                    <div className="flex items-start gap-2 min-w-0">
                                        {!closed && cards.length > 0 && (
                                            <input
                                                type="checkbox"
                                                className="mt-0.5 shrink-0"
                                                checked={cards.every(member => pickedIds.includes(member.id))}
                                                ref={element => {
                                                    if (!element) return;
                                                    const marked = cards.filter(member => pickedIds.includes(member.id)).length;
                                                    element.indeterminate = marked > 0 && marked < cards.length;
                                                }}
                                                onChange={() => toggleColumnPicked(cards.map(member => member.id))}
                                                aria-label={`Seleccionar ${column.label}`}
                                            />
                                        )}
                                        <div className="min-w-0">
                                            <h3 className="text-sm font-semibold text-gray-800">{column.label}</h3>
                                            <p className="text-xs text-gray-500">{column.hint}</p>
                                        </div>
                                    </div>
                                    <span className="text-xs font-semibold text-gray-600 bg-white rounded-full px-2 py-0.5">{cards.length}</span>
                                </header>
                                <div className="space-y-2">
                                    {cards.length === 0 && (
                                        <p className="text-xs text-gray-400 px-1 py-6 text-center">{cardNeedle ? 'Nadie coincide' : 'Nadie en este paso'}</p>
                                    )}
                                    {cards.map(member => {
                                        const tone = interviewCardTone(member, events);
                                        const toneClass = tone === 'attended'
                                            ? 'bg-yellow-100 border-yellow-300 hover:border-yellow-500'
                                            : tone === 'missed'
                                                ? 'bg-red-100 border-red-300 hover:border-red-500'
                                                : 'bg-white border-gray-200 hover:border-primary-300';
                                        return (
                                        <article
                                            key={member.id}
                                            draggable={!readOnly && !phone && !closed && !busy}
                                            onDragStart={() => setDraggingId(member.id)}
                                            onDragEnd={() => setDraggingId(null)}
                                            onClick={() => setSelectedId(member.id)}
                                            className={`rounded-lg border p-3 shadow-sm cursor-pointer ${toneClass} ${pickedIds.includes(member.id) ? 'ring-2 ring-primary-500' : ''}`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    {!closed && (
                                                        <input
                                                            type="checkbox"
                                                            className="shrink-0"
                                                            checked={pickedIds.includes(member.id)}
                                                            aria-label={`Seleccionar ${memberName(member)}`}
                                                            onMouseDown={event => event.stopPropagation()}
                                                            onClick={event => event.stopPropagation()}
                                                            onDragStart={event => {
                                                                event.preventDefault();
                                                                event.stopPropagation();
                                                            }}
                                                            onChange={() => togglePicked(member.id)}
                                                        />
                                                    )}
                                                    <p className="font-medium text-gray-900 text-sm min-w-0 truncate">{memberName(member)}</p>
                                                </div>
                                                <span className="flex items-center gap-1 shrink-0">
                                                    <AppointmentBadge events={events} memberId={member.id} />
                                                    <MarkStrip marks={member.marks} align="end" />
                                                </span>
                                            </div>
                                            <CardOrigin candidate={member.candidate} />
                                            <p className="text-xs text-gray-500 mt-1 truncate">
                                                {member.sourceProcessTitle || 'Proceso'}
                                                {member.sourceStageName ? ` · ${member.sourceStageName}` : ''}
                                            </p>
                                            {presentedAgeLabel(member.addedAt) && (
                                                <p className="text-xs text-gray-500 mt-1">{presentedAgeLabel(member.addedAt)}</p>
                                            )}
                                            {mode === 'staff' && member.sourceProcessId && onOpenProcess && (
                                                <button
                                                    type="button"
                                                    className="mt-1 text-xs font-medium text-primary-700 hover:underline"
                                                    onClick={event => {
                                                        event.stopPropagation();
                                                        onOpenProcess(member.sourceProcessId as string);
                                                    }}
                                                >
                                                    Ir a su proceso
                                                </button>
                                            )}
                                            {shortlist.clientLabel && member.sourceClientLabel && member.sourceClientLabel !== shortlist.clientLabel && (
                                                <p className="text-[11px] text-amber-700 mt-1">Viene de {member.sourceClientLabel}</p>
                                            )}
                                            {phone && !closed && nextShortlistColumn(member.column) && (
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    className="mt-3 w-full text-sm py-2 rounded-lg bg-primary-600 text-white disabled:opacity-40"
                                                    onClick={event => {
                                                        event.stopPropagation();
                                                        if (readOnly) {
                                                            lockChange();
                                                            return;
                                                        }
                                                        const next = nextShortlistColumn(member.column);
                                                        if (next) onMove(member.id, next);
                                                    }}
                                                >
                                                    Pasar a {shortlistColumnLabel(nextShortlistColumn(member.column) as ShortlistColumnKey)}
                                                </button>
                                            )}
                                        </article>
                                        );
                                    })}
                                </div>
                            </section>
                        );
                    })}
                </div>

                {shownRejected.length > 0 && (!phone || phoneColumn === 'rejected') && (
                    <section className="bg-white border border-gray-200 rounded-xl p-4">
                        <h3 className="text-sm font-semibold text-gray-800 mb-2">Rechazados ({shownRejected.length})</h3>
                        <ul className="space-y-2">
                            {shownRejected.map(member => (
                                <li key={member.id} className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <button type="button" onClick={() => setSelectedId(member.id)} className="text-left">
                                            <span className="text-sm font-medium text-gray-800">{memberName(member)}</span>
                                            <span className="block text-xs text-gray-500">{presentedAgeLabel(member.addedAt)}</span>
                                            <span className="block text-xs text-gray-500">{member.rejectionReason}</span>
                                        </button>
                                        {mode === 'staff' && member.sourceProcessId && onOpenProcess && (
                                            <button
                                                type="button"
                                                className="mt-1 block text-xs font-medium text-primary-700 hover:underline"
                                                onClick={() => onOpenProcess(member.sourceProcessId as string)}
                                            >
                                                Ir a su proceso
                                            </button>
                                        )}
                                    </div>
                                    <MarkStrip marks={member.marks} align="end" />
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>

            <aside className={`bg-white border border-gray-200 rounded-xl flex flex-col overflow-hidden ${phone ? `h-[calc(100dvh-10.5rem)] ${phonePane === 'board' ? 'hidden' : ''}` : 'h-[min(720px,calc(100vh-7rem))] sticky top-4'}`}>
                {!phone && (
                <div className="flex border-b text-sm shrink-0">
                    <SideTab active={sideTab === 'comments'} onClick={() => setSideTab('comments')}>Comentarios{roomComments.length > 0 ? ` (${roomComments.length})` : ''}</SideTab>
                    <SideTab active={sideTab === 'agenda'} onClick={() => setSideTab('agenda')}>Agenda</SideTab>
                    <SideTab active={sideTab === 'history'} onClick={() => setSideTab('history')}>Historial</SideTab>
                </div>
                )}
                <div className="flex-1 min-h-0 overflow-hidden">
                    {(phone ? phonePane : sideTab) === 'comments' && (
                        <RoomThread comments={roomComments} closed={closed} busy={busy} readOnly={readOnly} onLocked={lockChange} onSend={onCommentRoom} />
                    )}
                    {(phone ? phonePane : sideTab) === 'agenda' && (
                        <WeekAgenda
                            members={members}
                            events={events}
                            mode={mode}
                            closed={closed}
                            busy={busy}
                            onConfirm={onConfirmAppointment}
                            onSetAvailability={onSetAvailability}
                            readOnly={readOnly}
                            onLocked={lockChange}
                            compact={phone}
                        />
                    )}
                    {(phone ? phonePane : sideTab) === 'history' && (
                        <ul className="h-full overflow-y-auto p-4 space-y-3">
                            {events.length === 0 && <li className="text-xs text-gray-400">Todavía no hay movimientos.</li>}
                            {events.map(event => (
                                <li key={event.id} className="text-sm">
                                    <p className="text-gray-800">
                                        <span className="font-medium">{event.actorName || (event.actorType === 'client' ? 'Cliente' : 'Equipo')}</span>
                                        {' '}
                                        {shortlistEventText(event)}
                                    </p>
                                    {event.body && event.payload?.scope !== 'room' && (
                                        <p className="text-xs text-gray-600 mt-0.5 whitespace-pre-wrap">
                                            {event.eventType === 'rejected'
                                                ? `Motivo del rechazo: ${event.body}`
                                                : event.payload?.kind === 'reinstatement'
                                                    ? `Por qué se reincorporó: ${event.body}`
                                                    : event.body}
                                        </p>
                                    )}
                                    <p className="text-[11px] text-gray-400 mt-0.5">{formatShortlistWhen(event.createdAt)}</p>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </aside>

            {selected && (
                <MemberPanel
                    key={selected.id}
                    member={selected}
                    comments={commentsByMember.get(selected.id) || []}
                    mode={mode}
                    closed={closed}
                    busy={busy}
                    showProfile={shortlist.showProfile}
                    showDocuments={shortlist.showDocuments}
                    readOnly={readOnly}
                    onLocked={lockChange}
                    onClose={() => setSelectedId(null)}
                    onMove={column => onMove(selected.id, column)}
                    onReject={reason => onReject(selected.id, reason)}
                    onReinstate={onReinstate ? note => onReinstate(selected.id, note) : undefined}
                    onComment={body => onComment(selected.id, body)}
                    interviews={events.filter(event => event.memberId === selected.id && event.payload?.kind === 'appointment')}
                    onRemove={onRemove ? () => onRemove(selected.id) : undefined}
                    onOpenProcess={selected.sourceProcessId && onOpenProcess ? () => onOpenProcess(selected.sourceProcessId as string) : undefined}
                    onOpenDocument={doc => openShortlistDocument(shortlist, doc)}
                    marks={selected.marks}
                    viewer={viewer}
                    onToggleMark={onToggleMark ? key => onToggleMark(selected.id, key) : undefined}
                    onSetVisibleDocuments={onSetVisibleDocuments ? ids => onSetVisibleDocuments(selected.id, ids) : undefined}
                />
            )}
        </div>
            {phone && (
                <nav className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-4 border-t bg-white pb-[env(safe-area-inset-bottom)]">
                    <PhoneNav active={phonePane === 'board'} onClick={() => setPhonePane('board')}>Candidatos</PhoneNav>
                    <PhoneNav active={phonePane === 'comments'} onClick={() => setPhonePane('comments')}>Comentarios{roomComments.length > 0 ? ` ${roomComments.length}` : ''}</PhoneNav>
                    <PhoneNav active={phonePane === 'agenda'} onClick={() => setPhonePane('agenda')}>Agenda</PhoneNav>
                    <PhoneNav active={phonePane === 'history'} onClick={() => setPhonePane('history')}>Historial</PhoneNav>
                </nav>
            )}
        </div>
    );
};

const PhoneNav: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
    <button
        type="button"
        onClick={onClick}
        className={`px-1 py-3 text-[11px] font-medium leading-tight ${active ? 'text-primary-700' : 'text-gray-500'}`}
    >
        {children}
    </button>
);

const MemberPanel: React.FC<{
    member: ShortlistMember;
    comments: ShortlistEvent[];
    mode: 'staff' | 'client';
    closed: boolean;
    busy?: boolean;
    showProfile: boolean;
    showDocuments: boolean;
    readOnly?: boolean;
    onLocked?: () => void;
    onClose: () => void;
    onMove: (column: ShortlistColumnKey) => void;
    onReject: (reason: string) => void;
    onReinstate?: (note: string) => void;
    onComment: (body: string) => void;
    interviews: ShortlistEvent[];
    onRemove?: () => void;
    onOpenProcess?: () => void;
    onOpenDocument: (doc: ShortlistDocument) => Promise<void>;
    marks?: ShortlistMark[];
    viewer?: ShortlistActor;
    onToggleMark?: (key: ShortlistMarkKey) => void;
    onSetVisibleDocuments?: (documentIds: string[]) => void;
}> = ({ member, comments, mode, closed, busy, showProfile, showDocuments, readOnly, onLocked, onClose, onMove, onReject, onReinstate, onComment, interviews, onRemove, onOpenProcess, onOpenDocument, marks, viewer, onToggleMark, onSetVisibleDocuments }) => {
    const [comment, setComment] = useState('');
    const [reason, setReason] = useState('');
    const [rejecting, setRejecting] = useState(false);
    const [reply, setReply] = useState('');
    const [blockedNote, setBlockedNote] = useState('');
    const [configOpen, setConfigOpen] = useState(false);
    const [downloadingId, setDownloadingId] = useState<string | null>(null);
    const [documentError, setDocumentError] = useState('');
    const person = member.candidate;
    const next = member.status === 'active' ? nextShortlistColumn(member.column) : null;

    return (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={onClose}>
            <div className="bg-white w-full max-w-lg h-full overflow-y-auto shadow-2xl" onClick={event => event.stopPropagation()}>
                <header className="sticky top-0 bg-white border-b px-5 py-4 flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-semibold text-gray-900">{memberName(member)}</h2>
                        <p className="text-sm text-gray-500">
                            {member.sourceProcessTitle || 'Proceso'}
                            {member.sourceStageName ? ` · venía de ${member.sourceStageName}` : ''}
                        </p>
                        <p className="text-xs text-primary-700 mt-1">
                            {member.status === 'rejected' ? 'Rechazado' : shortlistColumnLabel(member.column)}
                        </p>
                        {presentedAgeLabel(member.addedAt) && (
                            <p className="text-xs text-gray-500 mt-1">{presentedAgeLabel(member.addedAt)}</p>
                        )}
                        {mode === 'staff' && onOpenProcess && (
                            <button type="button" onClick={onOpenProcess} className="mt-2 text-sm font-medium text-primary-700 hover:underline">
                                Ir a su proceso
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        {mode === 'staff' && onRemove && (
                            <div className="relative">
                                <button
                                    type="button"
                                    disabled={busy}
                                    aria-label="Configuración del candidato"
                                    aria-expanded={configOpen}
                                    onClick={() => setConfigOpen(open => !open)}
                                    className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                                >
                                    <Settings className="w-4 h-4" />
                                </button>
                                {configOpen && (
                                    <div className="absolute right-0 top-full mt-1 w-48 rounded-lg border border-gray-200 bg-white shadow-lg py-1 z-10">
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => {
                                                setConfigOpen(false);
                                                onRemove();
                                            }}
                                            className="w-full text-left px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-40"
                                        >
                                            Quitar de la sala
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                        <button type="button" onClick={onClose} className="shrink-0 text-sm text-gray-500 px-2 py-2">Cerrar</button>
                    </div>
                </header>
                <div className="px-5 py-4 space-y-5">
                    {member.status === 'rejected' && (
                        <p className="text-sm bg-red-50 text-red-800 rounded-lg px-3 py-2">{member.rejectionReason}</p>
                    )}
                    {showProfile && person && person.profileFields.some(field => !field.wide) && (
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                            {person.profileFields.filter(field => !field.wide).map(field => (
                                field.href ? (
                                    <div key={field.id} className="sm:col-span-2">
                                        <a href={field.href} target="_blank" rel="noreferrer" className="text-primary-700 text-sm hover:underline">{field.label}</a>
                                    </div>
                                ) : (
                                    <Info key={field.id} label={field.label} value={field.value} />
                                )
                            ))}
                        </dl>
                    )}
                    {showProfile && person?.profileFields.filter(field => field.wide).map(field => (
                        <section key={field.id}>
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{field.label}</h3>
                            {field.href ? (
                                <a href={field.href} target="_blank" rel="noreferrer" className="text-sm text-primary-700 hover:underline break-all">{field.value}</a>
                            ) : (
                                <p className="text-sm text-gray-700 whitespace-pre-wrap">{field.value}</p>
                            )}
                        </section>
                    ))}
                    {person && person.tests.length > 0 && (
                        <section>
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Pruebas</h3>
                            <ul className="space-y-1">
                                {person.tests.map(test => (
                                    <li key={test.id} className="text-sm text-gray-700 flex justify-between gap-3">
                                        <span>{test.name}</span>
                                        <span className="text-gray-500 text-right">{test.summary}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {showDocuments && person && (mode === 'staff' ? person.documents.length > 0 : clientVisibleDocuments(member).length > 0) && (
                        <section>
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">Documentos</h3>
                            {mode === 'staff' && (
                                <p className="text-xs text-gray-500 mb-2">Marque los que el cliente puede ver y descargar. Los demás quedan en el ATS.</p>
                            )}
                            <ul className="space-y-1">
                                {(mode === 'staff' ? person.documents : clientVisibleDocuments(member)).map(doc => {
                                    const shared = documentSharedWithClient(member, doc.id);
                                    const toggleShared = () => {
                                        if (!onSetVisibleDocuments || !person) return;
                                        const current = member.visibleDocumentIds ?? person.documents.map(item => item.id);
                                        const next = shared
                                            ? current.filter(id => id !== doc.id)
                                            : [...current.filter(id => id !== doc.id), doc.id];
                                        onSetVisibleDocuments(next);
                                    };
                                    return (
                                    <li key={doc.id} className="flex items-start gap-2">
                                        {mode === 'staff' && onSetVisibleDocuments && (
                                            <input
                                                type="checkbox"
                                                className="mt-1"
                                                checked={shared}
                                                disabled={closed || busy}
                                                aria-label={`Mostrar ${doc.name} al cliente`}
                                                onChange={toggleShared}
                                            />
                                        )}
                                        {doc.url ? (
                                            <button
                                                type="button"
                                                disabled={downloadingId === doc.id}
                                                className="text-sm text-primary-700 hover:underline text-left disabled:opacity-40"
                                                onClick={() => {
                                                    setDocumentError('');
                                                    if (mode === 'staff' && !shared) {
                                                        if (!openAttachment(doc)) setDocumentError('No se pudo abrir el documento.');
                                                        return;
                                                    }
                                                    setDownloadingId(doc.id);
                                                    void onOpenDocument(doc)
                                                        .catch(err => {
                                                            setDocumentError(err instanceof Error ? err.message : 'No se pudo descargar el documento.');
                                                        })
                                                        .finally(() => setDownloadingId(current => current === doc.id ? null : current));
                                                }}
                                            >
                                                {downloadingId === doc.id ? 'Descargando…' : doc.name}
                                            </button>
                                        ) : (
                                            <span className="text-sm text-gray-700">{doc.name}</span>
                                        )}
                                    </li>
                                    );
                                })}
                            </ul>
                            {documentError && <p className="text-xs text-red-700 mt-2">{documentError}</p>}
                        </section>
                    )}

                    <PersonAgenda interviews={interviews} />
                    {!closed && member.status === 'active' && (
                        <p className="text-xs text-gray-500">
                            {mode === 'client'
                                ? 'La disponibilidad se marca una sola vez en Agenda y vale para toda la sala.'
                                : 'La cita final se agenda en la pestaña Agenda, dentro de la disponibilidad de la sala.'}
                        </p>
                    )}

                    <MarkPicker
                        marks={marks}
                        viewer={viewer}
                        disabled={closed || !onToggleMark || busy}
                        onToggle={key => onToggleMark?.(key)}
                    />

                    <section>
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Decisiones y comentarios</h3>
                        <ul className="space-y-2 mb-2">
                            {comments.length === 0 && <li className="text-xs text-gray-400">Sin decisiones ni comentarios.</li>}
                            {comments.map(event => (
                                <CommentBubble key={event.id} event={event} />
                            ))}
                        </ul>
                        {!closed && member.status === 'active' && (
                            <form
                                onSubmit={event => {
                                    event.preventDefault();
                                    if (readOnly) {
                                        onLocked?.();
                                        setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.');
                                        return;
                                    }
                                    onComment(comment);
                                    setComment('');
                                }}
                                className="space-y-2"
                            >
                                <textarea
                                    value={comment}
                                    onChange={event => setComment(event.target.value)}
                                    rows={3}
                                    placeholder="Comentario para el equipo"
                                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                                />
                                <button type="submit" disabled={busy || !comment.trim()} className="text-sm px-3 py-1.5 rounded-lg bg-gray-900 text-white disabled:opacity-40">
                                    Guardar comentario
                                </button>
                            </form>
                        )}
                    </section>

                    {!closed && member.status === 'active' && (
                        <div className="flex flex-wrap gap-2 pt-2 border-t">
                            {next && (
                                <button type="button" disabled={busy} onClick={() => { if (readOnly) { onLocked?.(); setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.'); return; } onMove(next); }} className="text-sm px-3 py-1.5 rounded-lg bg-primary-600 text-white disabled:opacity-40">
                                    Pasar a {shortlistColumnLabel(next)}
                                </button>
                            )}
                            {mode === 'staff' && SHORTLIST_COLUMNS.filter(column => canMoveShortlistColumn(member.column, column.key, 'staff') && column.key !== next).map(column => (
                                <button key={column.key} type="button" disabled={busy} onClick={() => { if (readOnly) { onLocked?.(); setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.'); return; } onMove(column.key); }} className="text-sm px-3 py-1.5 rounded-lg border border-gray-300 text-gray-700 disabled:opacity-40">
                                    Mover a {column.label}
                                </button>
                            ))}
                            {!rejecting && (
                                <button type="button" onClick={() => setRejecting(true)} className="text-sm px-3 py-1.5 rounded-lg border border-red-200 text-red-700">
                                    Rechazar
                                </button>
                            )}
                        </div>
                    )}
                    {!closed && member.status === 'active' && rejecting && (
                        <form
                            onSubmit={event => {
                                event.preventDefault();
                                if (readOnly) {
                                    onLocked?.();
                                    setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.');
                                    return;
                                }
                                onReject(reason);
                                setReason('');
                                setRejecting(false);
                            }}
                            className="space-y-2"
                        >
                            <textarea
                                value={reason}
                                onChange={event => setReason(event.target.value)}
                                rows={3}
                                placeholder="Sustento del rechazo"
                                className="w-full border border-red-200 rounded-lg px-3 py-2 text-sm"
                            />
                            <div className="flex gap-2">
                                <button type="submit" disabled={busy || !reason.trim()} className="text-sm px-3 py-1.5 rounded-lg bg-red-600 text-white disabled:opacity-40">Confirmar rechazo</button>
                                <button type="button" onClick={() => setRejecting(false)} className="text-sm px-3 py-1.5 rounded-lg border border-gray-300">Cancelar</button>
                            </div>
                        </form>
                    )}
                    {!closed && mode === 'staff' && member.status === 'rejected' && onReinstate && (
                        <form
                            onSubmit={event => {
                                event.preventDefault();
                                if (readOnly) {
                                    onLocked?.();
                                    setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.');
                                    return;
                                }
                                onReinstate(reply);
                                setReply('');
                            }}
                            className="space-y-2 border-t pt-3"
                        >
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Reincorporar</h3>
                            <p className="text-xs text-gray-500">Vuelve a {shortlistColumnLabel(member.column)}. La nota responde al motivo del cliente y queda en el historial.</p>
                            <textarea
                                value={reply}
                                onChange={event => setReply(event.target.value)}
                                rows={3}
                                placeholder="Respuesta al motivo de rechazo"
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                            />
                            <button type="submit" disabled={busy || !reply.trim()} className="text-sm px-3 py-1.5 rounded-lg bg-primary-600 text-white disabled:opacity-40">
                                Reincorporar
                            </button>
                        </form>
                    )}
                    {blockedNote && <p className="text-sm text-amber-800">{blockedNote}</p>}
                </div>
            </div>
        </div>
    );
};

const CommentBubble: React.FC<{ event: ShortlistEvent }> = ({ event }) => {
    const name = event.actorName || (event.actorType === 'client' ? 'Cliente' : 'Equipo');
    if (event.eventType === 'rejected') {
        return (
            <li className="text-sm rounded-lg px-3 py-2 border-l-4 border-red-600 bg-red-50">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-red-800">Cliente · rechazó</p>
                <p className="text-[11px] font-medium text-red-900 mt-0.5">{name}</p>
                <p className="text-gray-900 whitespace-pre-wrap mt-1">{event.body}</p>
                <p className="text-[11px] text-red-800 mt-1">{formatShortlistWhen(event.createdAt)}</p>
            </li>
        );
    }
    if (event.payload?.kind === 'reinstatement') {
        return (
            <li className="text-sm rounded-lg px-3 py-2 border-l-4 border-primary-700 bg-primary-50">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-primary-800">Equipo · reincorporó</p>
                <p className="text-[11px] font-medium text-primary-950 mt-0.5">{name}</p>
                <p className="text-gray-900 whitespace-pre-wrap mt-1">{event.body}</p>
                <p className="text-[11px] text-primary-800 mt-1">{formatShortlistWhen(event.createdAt)}</p>
            </li>
        );
    }
    const tone = actorTone(name);
    const role = event.actorType === 'client' ? 'Cliente' : 'Equipo';
    return (
        <li className="text-sm rounded-lg px-3 py-2 border-l-4" style={{ backgroundColor: tone.bg, borderLeftColor: tone.border }}>
            <p className="text-[11px] font-semibold" style={{ color: tone.fg }}>{role} · {name}</p>
            <p className="text-gray-900 whitespace-pre-wrap mt-0.5">{event.body}</p>
            <p className="text-[11px] mt-1" style={{ color: tone.fg }}>{formatShortlistWhen(event.createdAt)}</p>
        </li>
    );
};

const AppointmentBadge: React.FC<{ events: ShortlistEvent[]; memberId: string }> = ({ events, memberId }) => {
    const appointment = upcomingAppointment(events, memberId);
    if (!appointment) return null;
    return (
        <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] leading-none text-indigo-700">
            <CalendarCheck className="h-3.5 w-3.5 shrink-0" />
            <span>{appointment.label}</span>
        </span>
    );
};

const MarkStrip: React.FC<{ marks?: ShortlistMark[]; align?: 'end' }> = ({ marks, align }) => {
    const list = marks || [];
    if (list.length === 0) return null;
    return (
        <div className={`flex flex-wrap gap-1 ${align === 'end' ? 'shrink-0 justify-end max-w-[58%]' : 'mt-1'}`}>
            {SHORTLIST_MARKS.map(def => {
                const people = list.filter(mark => mark.key === def.key);
                if (people.length === 0) return null;
                const names = people.map(mark => mark.actorName).join(', ');
                return (
                    <span key={def.key} className="inline-flex items-center gap-0.5" title={`${def.label}: ${names}`}>
                        {people.map(mark => {
                            const tone = actorTone(mark.actorName);
                            return (
                                <span
                                    key={`${mark.actorType}-${mark.actorUserId || mark.actorName}`}
                                    title={`${def.label} · ${mark.actorName}`}
                                    className="inline-flex items-center justify-center w-6 h-6 rounded-full text-sm leading-none border border-white"
                                    style={{ backgroundColor: tone.bg }}
                                >
                                    {def.emoji}
                                </span>
                            );
                        })}
                        {people.length > 1 && <span className="text-[10px] font-semibold text-gray-500">{people.length}</span>}
                    </span>
                );
            })}
        </div>
    );
};

const MarkPicker: React.FC<{
    marks?: ShortlistMark[];
    viewer?: ShortlistActor;
    disabled?: boolean;
    onToggle: (key: ShortlistMarkKey) => void;
}> = ({ marks, viewer, disabled, onToggle }) => (
    <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Clasificación</h3>
        <div className="flex flex-wrap gap-1.5">
            {SHORTLIST_MARKS.map(def => {
                const people = (marks || []).filter(mark => mark.key === def.key);
                const mine = viewer ? people.some(mark => sameMarkAuthor(mark, viewer)) : false;
                const names = people.map(mark => mark.actorName).join(', ');
                const tone = actorTone(viewer?.actorName);
                return (
                    <button
                        key={def.key}
                        type="button"
                        disabled={disabled}
                        aria-pressed={mine}
                        title={names ? `${def.label}: ${names}` : def.label}
                        onClick={() => onToggle(def.key)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs disabled:cursor-wait ${mine ? 'font-semibold' : 'border-gray-200 bg-white text-gray-700'}`}
                        style={mine ? { backgroundColor: tone.bg, borderColor: tone.border, color: tone.fg, boxShadow: `0 0 0 2px ${tone.border}` } : undefined}
                    >
                        <span>{def.emoji}</span>
                        <span>{def.label}</span>
                        {people.length > 0 && <span>{people.length}</span>}
                    </button>
                );
            })}
        </div>
        {(marks || []).length > 0 && <MarkStrip marks={marks} />}
    </section>
);

const CardOrigin: React.FC<{ candidate?: { age?: number; city?: string; district?: string } }> = ({ candidate }) => {
    const bits = [
        candidate?.age !== undefined ? `${candidate.age} años` : '',
        candidate?.city || '',
        candidate?.district || '',
    ].filter(Boolean);
    if (bits.length === 0) return null;
    return <p className="text-xs text-gray-600 mt-1">{bits.join(' · ')}</p>;
};

const SideTab: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
    <button
        type="button"
        onClick={onClick}
        className={`flex-1 px-2 py-2.5 text-xs font-medium ${active ? 'text-primary-700 border-b-2 border-primary-600' : 'text-gray-500 hover:text-gray-800'}`}
    >
        {children}
    </button>
);

const RoomThread: React.FC<{
    comments: ShortlistEvent[];
    closed: boolean;
    busy?: boolean;
    readOnly?: boolean;
    onLocked?: () => void;
    onSend: (body: string) => void;
}> = ({ comments, closed, busy, readOnly, onLocked, onSend }) => {
    const [text, setText] = useState('');
    const [blockedNote, setBlockedNote] = useState('');
    return (
        <div className="h-full flex flex-col">
            <ul className="flex-1 overflow-y-auto p-3 space-y-2">
                {comments.length === 0 && <li className="text-xs text-gray-400">Todavía no hay comentarios de la sala. Aquí se responden el cliente y el equipo.</li>}
                {comments.map(event => (
                    <CommentBubble key={event.id} event={event} />
                ))}
            </ul>
            {!closed && (
                <form
                    className="shrink-0 border-t p-3 space-y-2"
                    onSubmit={event => {
                        event.preventDefault();
                        if (readOnly) {
                            onLocked?.();
                            setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.');
                            return;
                        }
                        onSend(text);
                        setText('');
                    }}
                >
                    <textarea
                        value={text}
                        onChange={event => setText(event.target.value)}
                        rows={2}
                        placeholder="Comentario para todos"
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    />
                    <button type="submit" disabled={busy || !text.trim()} className="px-3 py-1.5 text-sm rounded-lg bg-gray-900 text-white disabled:opacity-40">
                        Enviar
                    </button>
                    {blockedNote && <p className="text-sm text-amber-800">{blockedNote}</p>}
                </form>
            )}
        </div>
    );
};

const PersonAgenda: React.FC<{ interviews: ShortlistEvent[] }> = ({ interviews }) => {
    const ranges = interviews.filter(event => event.payload?.kind === 'interview');
    const citas = interviews.filter(event => event.payload?.kind === 'appointment');
    if (ranges.length === 0 && citas.length === 0) return null;
    return (
        <section className="space-y-2">
            {ranges.length > 0 && (
                <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-800 mb-1">Rangos del cliente</h3>
                    <ul className="space-y-1">
                        {ranges.map(event => (
                            <li key={event.id} className="text-sm bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                                <p className="whitespace-pre-wrap">{event.body}</p>
                                <MeetingLink value={linkFromEvent(event)} />
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {citas.length > 0 && (
                <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-800 mb-1">Cita final</h3>
                    <ul className="space-y-1">
                        {citas.map(event => (
                            <li key={event.id} className="text-sm bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                                <p className="whitespace-pre-wrap">{event.body}</p>
                                <MeetingLink value={linkFromEvent(event)} />
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </section>
    );
};

const InterviewForm: React.FC<{
    busy?: boolean;
    readOnly?: boolean;
    onLocked?: () => void;
    onSubmit: (proposal: InterviewProposal) => void;
}> = ({ busy, readOnly, onLocked, onSubmit }) => {
    const [modality, setModality] = useState<'presencial' | 'virtual'>('presencial');
    const [place, setPlace] = useState('');
    const [meetingLink, setMeetingLink] = useState('');
    const [slots, setSlots] = useState([{ date: '', start: '', end: '' }]);
    const [blockedNote, setBlockedNote] = useState('');
    return (
        <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Rangos disponibles</h3>
            <p className="text-xs text-gray-500 mb-2">Marque los tramos en los que puede entrevistar a cualquiera de esta sala. Opalo agenda cada cita final dentro de esos rangos.</p>
            <form
                className="space-y-2 border border-amber-200 bg-amber-50/40 rounded-lg p-3"
                onSubmit={event => {
                    event.preventDefault();
                    if (readOnly) {
                        onLocked?.();
                        setBlockedNote('No se guardó. Esta vista solo verifica la interfaz.');
                        return;
                    }
                    onSubmit({ modality, place, meetingLink, slots });
                    setPlace('');
                    setMeetingLink('');
                    setSlots([{ date: '', start: '', end: '' }]);
                }}
            >
                <div className="flex gap-3 text-sm">
                    <label className="flex items-center gap-1"><input type="radio" checked={modality === 'presencial'} onChange={() => setModality('presencial')} /> Presencial</label>
                    <label className="flex items-center gap-1"><input type="radio" checked={modality === 'virtual'} onChange={() => setModality('virtual')} /> Virtual</label>
                </div>
                <input
                    value={place}
                    onChange={event => setPlace(event.target.value)}
                    placeholder={modality === 'presencial' ? 'Dirección' : 'Indicación, si hace falta'}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white"
                />
                {modality === 'virtual' && (
                    <input
                        value={meetingLink}
                        onChange={event => setMeetingLink(event.target.value)}
                        placeholder="Enlace de la reunión"
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white"
                    />
                )}
                {slots.map((slot, index) => (
                    <div key={index} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input type="date" value={slot.date} onChange={event => setSlots(current => current.map((item, i) => i === index ? { ...item, date: event.target.value } : item))} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                        <input type="time" value={slot.start} onChange={event => setSlots(current => current.map((item, i) => i === index ? { ...item, start: event.target.value } : item))} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                        <input type="time" value={slot.end} onChange={event => setSlots(current => current.map((item, i) => i === index ? { ...item, end: event.target.value } : item))} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                    </div>
                ))}
                {slots.length < 8 && (
                    <button type="button" onClick={() => setSlots(current => [...current, { date: '', start: '', end: '' }])} className="text-xs text-primary-700">
                        Agregar otro rango
                    </button>
                )}
                <button type="submit" disabled={busy} className="text-sm px-3 py-1.5 rounded-lg bg-amber-600 text-white disabled:opacity-40">
                    Guardar rangos
                </button>
                {blockedNote && <p className="text-sm text-amber-800">{blockedNote}</p>}
            </form>
        </section>
    );
};

interface AgendaBlock {
    id: string;
    kind: 'availability' | 'appointment';
    name: string;
    date: string;
    startMin: number;
    endMin: number;
    detail: string;
    meetingLink: string;
}

const DAY_START = 8 * 60;
const DAY_END = 19 * 60;
const HOUR_PX = 48;

function linkFromEvent(event: ShortlistEvent): string {
    const link = typeof event.payload?.meetingLink === 'string' ? event.payload.meetingLink.trim() : '';
    if (link) return link;
    const place = typeof event.payload?.place === 'string' ? event.payload.place.trim() : '';
    return /^https?:\/\//i.test(place) ? place : '';
}

const MeetingLink: React.FC<{ value: string }> = ({ value }) => {
    const href = meetingHref(value);
    if (!value) return null;
    return href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="mt-1 block text-xs text-primary-700 hover:underline break-all">{value}</a>
    ) : (
        <p className="mt-1 text-xs text-gray-600 break-all">{value}</p>
    );
};

function minutesOf(value: string): number {
    const [hour, minute] = value.split(':').map(part => Number(part));
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return DAY_START;
    return hour * 60 + minute;
}

function clock(minutes: number): string {
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function mondayOf(date: Date): Date {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const weekday = (copy.getDay() + 6) % 7;
    copy.setDate(copy.getDate() - weekday);
    return copy;
}

function shiftDays(date: Date, days: number): Date {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + days);
    return copy;
}

function dayKey(date: Date): string {
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

function assignLanes(blocks: AgendaBlock[]): Array<AgendaBlock & { lane: number; lanes: number }> {
    const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    const laneEnds: number[] = [];
    const laneOf = new Map<string, number>();
    for (const block of sorted) {
        let lane = laneEnds.findIndex(end => end <= block.startMin);
        if (lane < 0) {
            lane = laneEnds.length;
            laneEnds.push(block.endMin);
        } else {
            laneEnds[lane] = block.endMin;
        }
        laneOf.set(block.id, lane);
    }
    const lanes = Math.max(laneEnds.length, 1);
    return blocks.map(block => ({ ...block, lane: laneOf.get(block.id) || 0, lanes }));
}

function trackStyle(lane: number, lanes: number, side: 'availability' | 'appointment'): { left: string; width: string } {
    const span = 50 / lanes;
    const origin = side === 'appointment' ? 50 : 0;
    return {
        left: `calc(${origin + lane * span}% + 1px)`,
        width: `calc(${span}% - 2px)`,
    };
}

function agendaBlocks(events: ShortlistEvent[], members: ShortlistMember[]): AgendaBlock[] {
    const names = new Map(members.map(member => [member.id, memberName(member)]));
    const blocks: AgendaBlock[] = [];
    for (const event of events) {
        const kind = event.payload?.kind;
        if (kind !== 'interview' && kind !== 'appointment') continue;
        const slots = Array.isArray(event.payload?.slots) ? event.payload.slots : [];
        const name = kind === 'interview'
            ? 'Disponible'
            : typeof event.payload?.candidateName === 'string'
                ? event.payload.candidateName
                : (event.memberId && names.get(event.memberId)) || 'Candidato';
        const modality = event.payload?.modality === 'virtual' ? 'Virtual' : event.payload?.modality === 'presencial' ? 'Presencial' : '';
        const place = typeof event.payload?.place === 'string' ? event.payload.place : '';
        const meetingLink = linkFromEvent(event);
        const placeText = meetingLink && place === meetingLink ? '' : place;
        slots.forEach((slot, index) => {
            const row = slot && typeof slot === 'object' ? slot as { date?: string; start?: string; end?: string } : {};
            if (!row.date || !row.start || !row.end) return;
            blocks.push({
                id: `${event.id}-${index}`,
                kind: kind === 'appointment' ? 'appointment' : 'availability',
                name,
                date: row.date,
                startMin: minutesOf(row.start),
                endMin: minutesOf(row.end),
                detail: [modality, placeText].filter(Boolean).join(' · '),
                meetingLink,
            });
        });
    }
    return blocks;
}

const WeekAgenda: React.FC<{
    members: ShortlistMember[];
    events: ShortlistEvent[];
    mode: 'staff' | 'client';
    closed: boolean;
    busy?: boolean;
    onConfirm?: (memberId: string, appointment: FinalAppointment) => void;
    onSetAvailability?: (proposal: InterviewProposal) => void;
    readOnly?: boolean;
    onLocked?: () => void;
    compact?: boolean;
}> = ({ members, events, mode, closed, busy, onConfirm, onSetAvailability, readOnly, onLocked, compact }) => {
    const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
    const [memberId, setMemberId] = useState(members.find(member => member.status === 'active')?.id || '');
    const [modality, setModality] = useState<'presencial' | 'virtual'>('presencial');
    const [place, setPlace] = useState('');
    const [meetingLink, setMeetingLink] = useState('');
    const [look, setLook] = useState<AgendaBlock | null>(null);
    const [date, setDate] = useState('');
    const [start, setStart] = useState('');
    const [end, setEnd] = useState('');
    const days = Array.from({ length: 7 }, (_, index) => shiftDays(weekStart, index));
    const blocks = agendaBlocks(events, members);
    const hours = Array.from({ length: 11 }, (_, index) => 8 + index);
    const activeMembers = members.filter(member => member.status === 'active');
    const [focusDay, setFocusDay] = useState(() => dayKey(new Date()));
    const changeWeek = (delta: number) => {
        setWeekStart(current => {
            const next = shiftDays(current, delta);
            setFocusDay(dayKey(next));
            return next;
        });
    };
    const focusBlocks = blocks
        .filter(block => block.date === focusDay)
        .sort((a, b) => a.startMin - b.startMin);
    const focusAvailability = focusBlocks.filter(block => block.kind === 'availability');

    return (
        <div className="h-full overflow-y-auto p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
                <button type="button" onClick={() => changeWeek(-7)} className="text-xs px-2 py-2 border border-gray-300 rounded-md shrink-0">Anterior</button>
                <p className="text-xs font-medium text-gray-700 text-center">
                    {weekStart.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}
                    {' – '}
                    {shiftDays(weekStart, 6).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}
                </p>
                <button type="button" onClick={() => changeWeek(7)} className="text-xs px-2 py-2 border border-gray-300 rounded-md shrink-0">Siguiente</button>
            </div>
            {compact ? (
                <>
                    <div className="flex gap-1.5 overflow-x-auto">
                        {days.map(day => {
                            const key = dayKey(day);
                            const count = blocks.filter(block => block.date === key).length;
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => setFocusDay(key)}
                                    className={`shrink-0 px-3 py-2 rounded-lg text-xs font-medium ${key === focusDay ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'}`}
                                >
                                    {day.toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric' })}
                                    {count > 0 ? ` · ${count}` : ''}
                                </button>
                            );
                        })}
                    </div>
                    {focusBlocks.length === 0 && <p className="text-xs text-gray-400">Este día no tiene disponibilidad ni citas.</p>}
                    <ul className="space-y-2">
                        {focusBlocks.map(block => {
                            const appointment = block.kind === 'appointment';
                            const inside = appointment && focusAvailability.some(range => block.startMin < range.endMin && range.startMin < block.endMin);
                            return (
                                <li key={block.id} className={`rounded-lg px-3 py-2 border-l-4 ${appointment ? 'bg-indigo-50 border-indigo-600' : 'bg-amber-50 border-amber-400'}`}>
                                    <p className="text-sm font-medium text-gray-900">{clock(block.startMin)}–{clock(block.endMin)} · {block.name}</p>
                                    {block.detail && <p className="text-xs text-gray-600 mt-0.5">{block.detail}</p>}
                                    <MeetingLink value={block.meetingLink} />
                                    {appointment && (
                                        <p className={`text-[11px] mt-1 ${inside ? 'text-amber-800' : 'text-red-700'}`}>
                                            {inside ? 'Cae dentro de la disponibilidad' : 'Fuera de la disponibilidad de ese día'}
                                        </p>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </>
            ) : (
            <>
            <div className="flex flex-wrap gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-amber-300 border border-amber-500" /> Disponibilidad, a la izquierda</span>
                <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-indigo-600" /> Cita final, a la derecha</span>
            </div>
            <div className="overflow-x-auto">
                <div className="grid min-w-0" style={{ gridTemplateColumns: '36px repeat(7, minmax(0, 1fr))' }}>
                    <div />
                    {days.map(day => (
                        <div key={dayKey(day)} className="text-center text-[11px] font-medium text-gray-600 pb-1">
                            {day.toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric' })}
                        </div>
                    ))}
                    <div className="relative" style={{ height: hours.length * HOUR_PX }}>
                        {hours.map(hour => (
                            <div key={hour} className="text-[10px] text-gray-400 pr-1 text-right" style={{ height: HOUR_PX }}>{`${hour}:00`}</div>
                        ))}
                    </div>
                    {days.map(day => {
                        const key = dayKey(day);
                        const dayBlocks = blocks.filter(block => block.date === key);
                        const availability = assignLanes(dayBlocks.filter(block => block.kind === 'availability'));
                        const appointments = assignLanes(dayBlocks.filter(block => block.kind === 'appointment'));
                        const paint = (block: AgendaBlock & { lane: number; lanes: number }, side: 'availability' | 'appointment') => {
                            const top = ((Math.max(block.startMin, DAY_START) - DAY_START) / 60) * HOUR_PX;
                            const height = Math.max(((Math.min(block.endMin, DAY_END) - Math.max(block.startMin, DAY_START)) / 60) * HOUR_PX, 14);
                            const appointment = side === 'appointment';
                            return (
                                <div
                                    key={block.id}
                                    title={`${clock(block.startMin)}–${clock(block.endMin)} · ${block.name}`}
                                    onMouseEnter={() => setLook(block)}
                                    className={`absolute rounded px-0.5 overflow-hidden text-[10px] leading-tight ${appointment ? 'bg-indigo-600 text-white' : 'bg-amber-200/90 text-amber-950 border border-amber-400'}`}
                                    style={{ top, height, ...trackStyle(block.lane, block.lanes, side) }}
                                >
                                    <span className="font-medium block truncate">{clock(block.startMin)} {block.name}</span>
                                </div>
                            );
                        };
                        return (
                            <div key={key} className="relative border-l border-gray-100" style={{ height: hours.length * HOUR_PX }}>
                                {hours.map(hour => (
                                    <div key={hour} className="border-t border-gray-100" style={{ height: HOUR_PX }} />
                                ))}
                                <div className="absolute inset-y-0 left-1/2 w-px bg-gray-200" />
                                {availability.map(block => paint(block, 'availability'))}
                                {appointments.map(block => paint(block, 'appointment'))}
                            </div>
                        );
                    })}
                </div>
            </div>
            <AgendaLook block={look} />
            </>
            )}
            {mode === 'staff' && !closed && onConfirm && (
                <form
                    className="space-y-2 border border-indigo-200 rounded-lg p-3"
                    onSubmit={event => {
                        event.preventDefault();
                        if (readOnly) {
                            onLocked?.();
                            return;
                        }
                        if (!memberId) return;
                        onConfirm(memberId, { modality, place, meetingLink, date, start, end });
                        setPlace('');
                        setMeetingLink('');
                        setStart('');
                        setEnd('');
                    }}
                >
                    <h3 className="text-xs font-semibold text-indigo-900">Cita final</h3>
                    <p className="text-[11px] text-gray-500">La confirma el consultor para un candidato. Queda en azul, distinta de la disponibilidad de la sala.</p>
                    <select value={memberId} onChange={event => setMemberId(event.target.value)} className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white">
                        <option value="">Candidato</option>
                        {activeMembers.map(member => (
                            <option key={member.id} value={member.id}>{memberName(member)}</option>
                        ))}
                    </select>
                    <div className="flex gap-3 text-sm">
                        <label className="flex items-center gap-1"><input type="radio" checked={modality === 'presencial'} onChange={() => setModality('presencial')} /> Presencial</label>
                        <label className="flex items-center gap-1"><input type="radio" checked={modality === 'virtual'} onChange={() => setModality('virtual')} /> Virtual</label>
                    </div>
                    <input value={place} onChange={event => setPlace(event.target.value)} placeholder={modality === 'presencial' ? 'Dirección' : 'Indicación, si hace falta'} className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                    {modality === 'virtual' && (
                        <input value={meetingLink} onChange={event => setMeetingLink(event.target.value)} placeholder="Enlace de la reunión" className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input type="date" value={date} onChange={event => setDate(event.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                        <input type="time" value={start} onChange={event => setStart(event.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                        <input type="time" value={end} onChange={event => setEnd(event.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                    </div>
                    <button type="submit" disabled={busy || !memberId || !date || !start || !end} className="text-sm px-3 py-1.5 rounded-lg bg-indigo-600 text-white disabled:opacity-40">
                        Agendar cita final
                    </button>
                </form>
            )}
            {mode === 'client' && !closed && onSetAvailability && (
                <InterviewForm busy={busy} readOnly={readOnly} onLocked={onLocked} onSubmit={onSetAvailability} />
            )}
            {mode === 'client' && (
                <p className="text-[11px] text-gray-500">Los bloques ámbar son su disponibilidad para toda la sala. Los bloques azules son las citas que confirma Opalo con cada candidato.</p>
            )}
        </div>
    );
};

const AgendaLook: React.FC<{ block: AgendaBlock | null }> = ({ block }) => {
    if (!block) {
        return <p className="text-[11px] text-gray-400">Pase el mouse sobre un bloque para ver la agenda completa.</p>;
    }
    return (
        <div className={`rounded-lg border px-3 py-2 text-sm ${block.kind === 'appointment' ? 'border-indigo-200 bg-indigo-50' : 'border-amber-200 bg-amber-50'}`}>
            <p className="font-medium text-gray-900">{block.name}</p>
            <p className="text-xs text-gray-600">
                {clock(block.startMin)}–{clock(block.endMin)} · {block.kind === 'appointment' ? 'Cita final' : 'Disponibilidad'}
            </p>
            {block.detail && <p className="text-xs text-gray-700 mt-1">{block.detail}</p>}
            <MeetingLink value={block.meetingLink} />
        </div>
    );
};

const Info: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div>
        <dt className="text-[11px] uppercase tracking-wide text-gray-400">{label}</dt>
        <dd className="text-gray-800 break-words">{value}</dd>
    </div>
);
