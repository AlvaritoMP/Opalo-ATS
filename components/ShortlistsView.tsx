import React, { useEffect, useMemo, useState } from 'react';
import { useAppState } from '../App';
import { SectionHelpButton } from './AppHelpManual';
import { ClientShortlistHelp, ShortlistDownloadButton } from './ShortlistGuide';
import { ShortlistSurface } from './ShortlistTable';
import { clientsApi } from '../lib/api/clients';
import { shortlistsApi, ShortlistSchemaError } from '../lib/api/shortlists';
import { buildPublicShortlistUrl, formatAccessEntries, shareShortlistOnWhatsApp } from '../lib/shortlists';
import { editorFieldsFromSaved, optionToField, publishableClientFields, SHORTLIST_CANDIDATE_COLUMNS, SHORTLIST_FIELD_OPTIONS } from '../lib/shortlistClientFields';
import { normalizeColumnNameKey, setBulkSelectedProcessId } from '../lib/bulkTableColumns';
import { toggleShortlistMark } from '../lib/shortlistPeople';
import { toUuidOrNull } from '../lib/uuid';
import type { Client, Shortlist, ShortlistActor, ShortlistClientField, ShortlistColumnKey, ShortlistEvent, ShortlistMember } from '../types';
import { canViewDemoOnlyContent, isDemoOnlyShortlist } from '../lib/demoProcessAccess';

function foldSearch(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

interface RoomState {
    shortlist: Shortlist;
    members: ShortlistMember[];
    events: ShortlistEvent[];
}

export const ShortlistsView: React.FC = () => {
    const { state, actions } = useAppState();
    const [rooms, setRooms] = useState<Shortlist[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [creating, setCreating] = useState(false);
    const [editing, setEditing] = useState<Shortlist | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [room, setRoom] = useState<RoomState | null>(null);
    const [busy, setBusy] = useState(false);
    const [query, setQuery] = useState('');
    const [clientPreview, setClientPreview] = useState<RoomState | null>(null);

    const actor = (): ShortlistActor => ({
        actorType: 'staff',
        actorName: state.currentUser?.name || 'Equipo ATS',
        actorUserId: toUuidOrNull(state.currentUser?.id) || undefined,
    });

    const accessibleRooms = useMemo(
        () => canViewDemoOnlyContent(state.currentUser)
            ? rooms
            : rooms.filter(item => !isDemoOnlyShortlist(item)),
        [rooms, state.currentUser]
    );

    const visibleRooms = useMemo(() => {
        const needle = foldSearch(query);
        if (!needle) return accessibleRooms;
        return accessibleRooms.filter(item => foldSearch([
            item.title,
            item.clientLabel,
            item.accessEntries.map(entry => `${entry.name} ${entry.dni}`).join(' '),
            item.createdByName,
            item.status === 'open' ? 'abierta' : 'cerrada',
        ].filter(Boolean).join(' ')).includes(needle));
    }, [accessibleRooms, query]);

    const loadList = async () => {
        setLoading(true);
        setError('');
        try {
            setRooms(await shortlistsApi.list());
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudieron cargar las salas.');
        } finally {
            setLoading(false);
        }
    };

    const loadRoom = async (id: string) => {
        const next = await shortlistsApi.getRoom(id);
        if (!canViewDemoOnlyContent(state.currentUser) && isDemoOnlyShortlist(next.shortlist)) {
            throw new Error('No tienes acceso a esta sala.');
        }
        setRoom(next);
        setOpenId(id);
        if (state.view.type !== 'shortlists' || state.view.payload !== id) {
            actions.setView('shortlists', id);
        }
    };

    useEffect(() => {
        void loadList();
    }, []);

    const requestedId = typeof state.view.payload === 'string' ? state.view.payload : '';
    useEffect(() => {
        if (!requestedId || requestedId === openId) return;
        void loadRoom(requestedId).catch(err => {
            setError(err instanceof Error ? err.message : 'No se pudo abrir la sala.');
            setRoom(null);
            setOpenId(null);
            actions.setView('shortlists', null);
        });
    }, [requestedId, openId]);

    useEffect(() => {
        if (!openId) return;
        const timer = window.setInterval(() => {
            if (document.visibilityState !== 'visible') return;
            void shortlistsApi.getRoom(openId).then(setRoom).catch(() => undefined);
        }, 60_000);
        return () => window.clearInterval(timer);
    }, [openId]);

    const run = async (action: () => Promise<void>) => {
        if (!openId) return;
        setBusy(true);
        setError('');
        try {
            await action();
            await loadRoom(openId);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo guardar.');
        } finally {
            setBusy(false);
        }
    };

    const moveMany = async (memberIds: string[], column: ShortlistColumnKey) => {
        if (!openId || memberIds.length === 0) return;
        setBusy(true);
        setError('');
        let moveError = '';
        try {
            await shortlistsApi.moveMembers(memberIds, column, actor(), 'staff');
        } catch (err) {
            moveError = err instanceof Error ? err.message : 'No se pudo guardar.';
            setError(moveError);
        } finally {
            try {
                await loadRoom(openId);
            } catch (err) {
                if (!moveError) setError(err instanceof Error ? err.message : 'No se pudo actualizar la sala.');
            }
            setBusy(false);
        }
    };

    const removeRoom = async (item: Shortlist) => {
        if (!confirm(`¿Eliminar la sala “${item.title}”? El enlace deja de funcionar y se borra su historial. Los procesos de los candidatos no cambian.`)) return;
        setError('');
        try {
            await shortlistsApi.remove(item.id);
            if (openId === item.id) {
                setRoom(null);
                setOpenId(null);
                actions.setView('shortlists', null);
            }
            await loadList();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo eliminar la sala.');
        }
    };

    const formModal = (creating || editing) ? (
        <ShortlistFormModal
            existing={editing || undefined}
            onClose={() => { setCreating(false); setEditing(null); }}
            onSaved={async saved => {
                const wasNew = !editing;
                setCreating(false);
                setEditing(null);
                await loadList();
                if (wasNew) {
                    await copyLink(saved.token);
                    await loadRoom(saved.id);
                    return;
                }
                if (openId === saved.id) await loadRoom(saved.id);
            }}
        />
    ) : null;

    const closeClientPreview = () => {
        const previewId = clientPreview?.shortlist.id;
        setClientPreview(null);
        if (previewId && previewId === openId) void loadRoom(previewId);
    };

    const viewAsClient = async (item: Shortlist) => {
        if (room && room.shortlist.id === item.id) {
            setClientPreview(room);
            return;
        }
        setError('');
        try {
            setClientPreview(await shortlistsApi.getRoom(item.id));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo abrir la vista del cliente.');
        }
    };

    const copyLink = async (token: string) => {
        const url = buildPublicShortlistUrl(token);
        try {
            await navigator.clipboard.writeText(url);
            actions.showToast('Enlace de la sala copiado', 'success', 2500);
        } catch {
            actions.showToast(url, 'info', 8000);
        }
    };

    const openProcess = (processId: string) => {
        const process = state.processes.find(item => item.id === processId);
        if (process?.isBulkProcess) {
            setBulkSelectedProcessId(processId);
            actions.setView('bulk-processes');
            return;
        }
        actions.setView('process-view', processId);
    };

    if (room && openId) {
        return (
            <div className="p-4 md:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <button type="button" onClick={() => { setRoom(null); setOpenId(null); actions.setView('shortlists', null); void loadList(); }} className="text-sm text-primary-700 hover:underline">
                            Volver a shortlists
                        </button>
                        <div className="flex items-center gap-2 mt-1">
                            <h1 className="text-2xl font-semibold text-gray-900">{room.shortlist.title}</h1>
                            <SectionHelpButton sectionId="shortlists" compact />
                            <ShortlistDownloadButton shortlist={room.shortlist} members={room.members} />
                        </div>
                        <p className="text-sm text-gray-500">
                            {room.shortlist.clientLabel || 'Sin cliente'} · acceso {formatAccessEntries(room.shortlist.accessEntries)}
                            {room.shortlist.status === 'closed' ? ' · cerrada' : ' · abierta'}
                        </p>
                    </div>
                    <div className="flex flex-col items-stretch sm:items-end gap-2 w-full sm:w-auto">
                        {(state.settings?.logoUrl || state.settings?.poweredByLogoUrl) && (
                            <img src={state.settings?.logoUrl || state.settings?.poweredByLogoUrl} alt="Opalo" className="h-10 max-w-[150px] object-contain self-end" />
                        )}
                        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full sm:w-auto">
                        <button type="button" onClick={() => { void viewAsClient(room.shortlist); }} className="px-3 py-2 text-sm rounded-lg bg-primary-600 text-white">
                            Ver como cliente
                        </button>
                        <button type="button" onClick={() => { void copyLink(room.shortlist.token); }} className="px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white">
                            Copiar enlace
                        </button>
                        <button
                            type="button"
                            onClick={() => shareShortlistOnWhatsApp(room.shortlist)}
                            className="px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white"
                        >
                            Enviar por WhatsApp
                        </button>
                        <button type="button" onClick={() => setEditing(room.shortlist)} className="px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white">
                            Editar
                        </button>
                        <button type="button" onClick={() => { void removeRoom(room.shortlist); }} className="px-3 py-2 text-sm rounded-lg border border-red-200 text-red-700 bg-white">
                            Eliminar
                        </button>
                        {room.shortlist.status === 'open' ? (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    if (confirm('Al cerrar la sala el cliente ya no podrá entrar. El historial se conserva.')) {
                                        void run(() => shortlistsApi.close(room.shortlist.id, actor()));
                                    }
                                }}
                                className="px-3 py-2 text-sm rounded-lg bg-gray-900 text-white disabled:opacity-40"
                            >
                                Cerrar sala
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => { void run(() => shortlistsApi.reopen(room.shortlist.id, actor())); }}
                                className="px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white disabled:opacity-40"
                            >
                                Reabrir sala
                            </button>
                        )}
                        </div>
                    </div>
                </div>
                {room.shortlist.status === 'closed' && (
                    <p className="text-sm bg-gray-100 text-gray-700 rounded-lg px-3 py-2">Sala cerrada. El enlace ya no muestra candidatos. Este historial queda para el equipo.</p>
                )}
                {error && <p className="text-sm text-red-700">{error}</p>}
                <ShortlistSurface
                    shortlist={room.shortlist}
                    members={room.members}
                    events={room.events}
                    mode="staff"
                    busy={busy}
                    onSaveTableLayout={async layout => {
                        await shortlistsApi.updateTableLayout(room.shortlist.id, layout);
                        await loadRoom(room.shortlist.id);
                    }}
                    onMove={(memberId, column: ShortlistColumnKey) => { void run(() => shortlistsApi.moveMember(memberId, column, actor(), 'staff')); }}
                    onMoveMany={(memberIds, column: ShortlistColumnKey) => { void moveMany(memberIds, column); }}
                    onReject={(memberId, reason) => { void run(() => shortlistsApi.rejectMember(memberId, reason, actor())); }}
                    onReinstate={(memberId, note) => { void run(() => shortlistsApi.reinstateMember(memberId, note, actor())); }}
                    onComment={(memberId, body) => { void run(() => shortlistsApi.commentMember(memberId, body, actor())); }}
                    onCommentRoom={body => { void run(() => shortlistsApi.commentOnRoom(room.shortlist.id, body, actor())); }}
                    onConfirmAppointment={(memberId, appointment) => { void run(() => shortlistsApi.confirmAppointment(memberId, appointment, actor())); }}
                    onRemove={memberId => {
                        if (confirm('¿Eliminar a esta persona de la sala? Su proceso de origen no cambia.')) {
                            void run(() => shortlistsApi.removeMember(memberId, actor()));
                        }
                    }}
                    onOpenProcess={openProcess}
                    viewer={actor()}
                    onToggleMark={(memberId, key) => {
                        const who = actor();
                        setRoom(current => current && ({
                            ...current,
                            members: current.members.map(member => member.id === memberId
                                ? { ...member, marks: toggleShortlistMark(member.marks, key, who) }
                                : member),
                        }));
                        void (async () => {
                            setBusy(true);
                            setError('');
                            try {
                                await shortlistsApi.toggleMark(memberId, key, who);
                            } catch (err) {
                                setError(err instanceof Error ? err.message : 'No se pudo guardar la clasificación.');
                                if (openId) await loadRoom(openId);
                            } finally {
                                setBusy(false);
                            }
                        })();
                    }}
                    onSetVisibleDocuments={(memberId, documentIds) => {
                        setRoom(current => current && ({
                            ...current,
                            members: current.members.map(member => member.id === memberId
                                ? { ...member, visibleDocumentIds: documentIds }
                                : member),
                        }));
                        void (async () => {
                            setBusy(true);
                            setError('');
                            try {
                                await shortlistsApi.setVisibleDocuments(memberId, documentIds);
                            } catch (err) {
                                setError(err instanceof Error ? err.message : 'No se pudo guardar la selección de documentos.');
                                if (openId) await loadRoom(openId);
                            } finally {
                                setBusy(false);
                            }
                        })();
                    }}
                    onToggleAttendance={(memberId, slotKey, attended) => {
                        setRoom(current => current && ({
                            ...current,
                            members: current.members.map(member => {
                                if (member.id !== memberId) return member;
                                const next = { ...(member.interviewAttendance || {}) };
                                if (attended) next[slotKey] = true;
                                else delete next[slotKey];
                                return { ...member, interviewAttendance: next };
                            }),
                        }));
                        void (async () => {
                            setBusy(true);
                            setError('');
                            try {
                                await shortlistsApi.setInterviewAttendance(memberId, slotKey, attended);
                            } catch (err) {
                                setError(err instanceof Error ? err.message : 'No se pudo guardar la asistencia.');
                                if (openId) await loadRoom(openId);
                            } finally {
                                setBusy(false);
                            }
                        })();
                    }}
                />
                {formModal}
                {clientPreview && (
                    <ClientShortlistPreview
                        room={clientPreview}
                        logoUrl={state.settings?.logoUrl || state.settings?.poweredByLogoUrl}
                        onClose={closeClientPreview}
                    />
                )}
            </div>
        );
    }

    return (
        <div className="p-4 md:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-2xl font-semibold text-gray-900">Shortlists</h1>
                        <SectionHelpButton sectionId="shortlists" compact />
                    </div>
                    <p className="text-sm text-gray-500 mt-1 max-w-2xl">
                        Arme una sala con tres pasos — Presentación, Entrevista y Finalista — y comparta el enlace. Cada cliente entra con su DNI. Presentar a alguien no cambia su etapa en el proceso.
                    </p>
                </div>
                <button type="button" onClick={() => setCreating(true)} className="px-3 py-2 text-sm rounded-lg bg-primary-600 text-white">
                    Nueva sala
                </button>
            </div>
            {error && <p className="text-sm text-red-700">{error}</p>}
            {accessibleRooms.length > 0 && (
                <input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="Buscar por nombre, cliente o DNI"
                    className="w-full max-w-xl border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white"
                />
            )}
            {loading && <p className="text-sm text-gray-500">Cargando salas…</p>}
            {!loading && accessibleRooms.length === 0 && !error && (
                <p className="text-sm text-gray-500">Todavía no hay salas. Cree una y luego, desde la ficha de un candidato, elija Presentar en shortlist.</p>
            )}
            {!loading && accessibleRooms.length > 0 && visibleRooms.length === 0 && (
                <p className="text-sm text-gray-500">Ninguna sala coincide con “{query.trim()}”.</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {visibleRooms.map(item => (
                    <article key={item.id} className="bg-white border border-gray-200 rounded-xl p-4">
                        <button
                            type="button"
                            onClick={() => { void loadRoom(item.id).catch(err => setError(err instanceof Error ? err.message : 'No se pudo abrir la sala.')); }}
                            className="text-left w-full"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="font-medium text-gray-900">{item.title}</h2>
                                <span className={`text-[11px] px-2 py-0.5 rounded-full ${item.status === 'open' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                                    {item.status === 'open' ? 'Abierta' : 'Cerrada'}
                                </span>
                            </div>
                            <p className="text-sm text-gray-500 mt-1">{item.clientLabel || 'Sin cliente'}</p>
                            <p className="text-xs text-gray-400 mt-1">{formatAccessEntries(item.accessEntries, 2)}</p>
                            <p className="text-xs text-gray-500 mt-2">
                                Presentación {item.counts.presentacion} · Entrevista {item.counts.entrevista} · Finalistas {item.counts.finalista} · Rechazados {item.counts.rejected}
                            </p>
                        </button>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" onClick={() => { void viewAsClient(item); }} className="px-2.5 py-1.5 text-xs rounded-lg bg-primary-600 text-white">Ver como cliente</button>
                            <button type="button" onClick={() => shareShortlistOnWhatsApp(item)} className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-300">WhatsApp</button>
                            <button type="button" onClick={() => setEditing(item)} className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-300">Editar</button>
                            <button type="button" onClick={() => { void removeRoom(item); }} className="px-2.5 py-1.5 text-xs rounded-lg border border-red-200 text-red-700">Eliminar</button>
                        </div>
                    </article>
                ))}
            </div>
            {formModal}
            {clientPreview && (
                <ClientShortlistPreview
                    room={clientPreview}
                    logoUrl={state.settings?.logoUrl || state.settings?.poweredByLogoUrl}
                    onClose={closeClientPreview}
                />
            )}
        </div>
    );
};

const ClientShortlistPreview: React.FC<{
    room: RoomState;
    logoUrl?: string;
    onClose: () => void;
}> = ({ room, logoUrl, onClose }) => {
    const closed = room.shortlist.status !== 'open';
    const clientActor = { actorType: 'client' as const, actorName: 'Cliente' };
    const [members, setMembers] = useState(room.members);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    return (
        <div className="fixed inset-0 z-[80] overflow-y-auto bg-gray-50 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
            <div className="sticky top-0 z-40">
                <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-amber-950">Vista del cliente. Las clasificaciones se guardan. Los movimientos, comentarios y rechazos no se guardan.</p>
                    <button type="button" onClick={onClose} className="text-sm font-medium text-amber-950 underline shrink-0">
                        Volver al ATS
                    </button>
                </div>
                {!closed && (
                    <header className="bg-white border-b px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-xs uppercase tracking-wide text-gray-400">Shortlist</p>
                            <h1 className="text-lg md:text-xl font-semibold text-gray-900 break-words">{room.shortlist.title}</h1>
                            <p className="text-sm text-gray-500">{room.shortlist.clientLabel}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <ClientShortlistHelp />
                            <ShortlistDownloadButton shortlist={room.shortlist} members={members} />
                            {logoUrl && <img src={logoUrl} alt="Opalo" className="h-10 sm:h-12 max-w-[150px] object-contain" />}
                        </div>
                    </header>
                )}
            </div>
            {closed ? (
                <div className="min-h-[70vh] flex items-center justify-center p-4">
                    <div className="bg-white border border-gray-200 rounded-2xl shadow-sm w-full max-w-md p-6">
                        <h1 className="text-xl font-semibold text-gray-900">Esta sala ya no está disponible</h1>
                        <p className="text-sm text-gray-600 mt-2">El enlace se cerró. El equipo conserva el historial de lo que se decidió.</p>
                    </div>
                </div>
            ) : (
                <main className="px-3 py-3">
                    {error && <p className="mb-3 text-sm text-red-700">{error}</p>}
                    <ShortlistSurface
                        shortlist={room.shortlist}
                        members={members}
                        events={room.events}
                        mode="client"
                        readOnly
                        busy={busy}
                        viewer={clientActor}
                        onMove={() => undefined}
                        onReject={() => undefined}
                        onComment={() => undefined}
                        onCommentRoom={() => undefined}
                        onSetAvailability={() => undefined}
                        onToggleMark={(memberId, key) => {
                            let snapshot: ShortlistMember[] = [];
                            setMembers(current => {
                                snapshot = current;
                                return current.map(member => member.id === memberId
                                    ? { ...member, marks: toggleShortlistMark(member.marks, key, clientActor) }
                                    : member);
                            });
                            void (async () => {
                                setBusy(true);
                                setError('');
                                try {
                                    await shortlistsApi.toggleMark(memberId, key, clientActor);
                                } catch (err) {
                                    setError(err instanceof Error ? err.message : 'No se pudo guardar la clasificación.');
                                    setMembers(snapshot);
                                } finally {
                                    setBusy(false);
                                }
                            })();
                        }}
                    />
                </main>
            )}
        </div>
    );
};

const ClientFieldsEditor: React.FC<{
    fields: ShortlistClientField[];
    columns: string[];
    onChange: (fields: ShortlistClientField[]) => void;
    hasPeople: boolean;
}> = ({ fields, columns, onChange, hasPeople }) => {
    const [headerDraft, setHeaderDraft] = useState<Record<string, string>>({});
    const candidateKeys = useMemo(
        () => new Set(SHORTLIST_CANDIDATE_COLUMNS.map(column => normalizeColumnNameKey(column.label))),
        [],
    );

    const setColumn = (option: (typeof SHORTLIST_FIELD_OPTIONS)[number], name: string) => {
        if (!name) {
            setHeaderDraft(prev => {
                const next = { ...prev };
                delete next[option.id];
                return next;
            });
            onChange(fields.filter(field => field.id !== option.id));
            return;
        }
        const current = fields.find(field => field.id === option.id);
        const previous = current?.columnNames?.[0] || '';
        const typed = (headerDraft[option.id] ?? current?.label ?? option.label).trim();
        const followsSource = !typed || typed === option.label || typed === previous;
        const label = followsSource ? name : typed;
        setHeaderDraft(prev => {
            if (!(option.id in prev)) return prev;
            const next = { ...prev };
            delete next[option.id];
            return next;
        });
        const next = { ...optionToField(option), label, columnNames: [name] };
        onChange(current ? fields.map(field => field.id === option.id ? next : field) : [...fields, next]);
    };

    const setHeader = (option: (typeof SHORTLIST_FIELD_OPTIONS)[number], label: string) => {
        const current = fields.find(field => field.id === option.id);
        if (!current) {
            setHeaderDraft(prev => ({ ...prev, [option.id]: label }));
            return;
        }
        onChange(fields.map(field => field.id === option.id ? { ...field, label } : field));
    };

    const extras = fields.filter(field => field.kind === 'column');

    const addExtra = () => {
        onChange([...fields, {
            id: `column:extra:${Date.now()}`,
            label: '',
            kind: 'column',
        }]);
    };

    const setExtra = (id: string, patch: Partial<ShortlistClientField>) => {
        onChange(fields.map(field => field.id === id ? { ...field, ...patch } : field));
    };

    return (
        <div className="border border-gray-200 rounded-lg p-3 space-y-2 bg-gray-50">
            <p className="text-xs text-gray-500">El encabezado es el título que ve el cliente. El dato es un campo del postulante, como el DNI, o una columna del proceso.</p>
            {!hasPeople && <p className="text-xs text-gray-400">Las columnas propias de cada proceso aparecen al agregar postulantes. DNI y los demás datos de la ficha ya se pueden elegir.</p>}
            <div className="max-h-72 overflow-y-auto space-y-2">
                <div className="grid grid-cols-[9.5rem_1fr_1.75rem] gap-2 text-[11px] text-gray-500">
                    <span>Encabezado</span>
                    <span>Dato</span>
                    <span />
                </div>
                {SHORTLIST_FIELD_OPTIONS.map(option => {
                    const field = fields.find(item => item.id === option.id);
                    const selected = field?.columnNames?.[0] || '';
                    const header = field ? field.label : (headerDraft[option.id] ?? option.label);
                    return (
                        <div key={option.id} className="grid grid-cols-[9.5rem_1fr_1.75rem] items-center gap-2">
                            <input
                                value={header}
                                onChange={event => setHeader(option, event.target.value)}
                                onBlur={event => {
                                    if (event.target.value.trim() || !selected) return;
                                    setHeader(option, selected);
                                }}
                                aria-label={`Encabezado de ${option.label}`}
                                className="w-full border border-gray-300 rounded-lg px-2 py-1 text-xs bg-white"
                            />
                            <DataSelect
                                value={selected}
                                columns={columns}
                                candidateKeys={candidateKeys}
                                onChange={name => setColumn(option, name)}
                            />
                            <span />
                        </div>
                    );
                })}
                {extras.map(field => {
                    const selected = field.columnNames?.[0] || field.columnName || '';
                    return (
                        <div key={field.id} className="grid grid-cols-[9.5rem_1fr_1.75rem] items-center gap-2">
                            <input
                                value={field.label}
                                placeholder={selected || 'Encabezado'}
                                onChange={event => setExtra(field.id, { label: event.target.value })}
                                aria-label="Encabezado de la columna"
                                className="w-full border border-gray-300 rounded-lg px-2 py-1 text-xs bg-white"
                            />
                            <DataSelect
                                value={selected}
                                columns={columns}
                                candidateKeys={candidateKeys}
                                emptyLabel="Elegir dato"
                                onChange={name => {
                                    const typed = field.label.trim();
                                    const followsSource = !typed || typed === selected;
                                    setExtra(field.id, {
                                        label: followsSource ? name : field.label,
                                        columnName: name || undefined,
                                        columnNames: name ? [name] : undefined,
                                    });
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => onChange(fields.filter(item => item.id !== field.id))}
                                className="text-xs text-gray-500 hover:text-red-700"
                                aria-label="Quitar columna"
                            >
                                ×
                            </button>
                        </div>
                    );
                })}
            </div>
            <button type="button" onClick={addExtra} className="text-xs text-primary-700 hover:underline">
                Agregar columna
            </button>
        </div>
    );
};

const DataSelect: React.FC<{
    value: string;
    columns: string[];
    candidateKeys: Set<string>;
    emptyLabel?: string;
    onChange: (name: string) => void;
}> = ({ value, columns, candidateKeys, emptyLabel = 'No mostrar', onChange }) => {
    const known = columns.some(name => name === value);
    const people = columns.filter(name => candidateKeys.has(normalizeColumnNameKey(name)));
    const process = columns.filter(name => !candidateKeys.has(normalizeColumnNameKey(name)));
    return (
        <select
            value={value}
            onChange={event => onChange(event.target.value)}
            className="w-full border border-gray-300 rounded-lg px-2 py-1 text-xs bg-white"
        >
            <option value="">{emptyLabel}</option>
            {value && !known && <option value={value}>{value}</option>}
            {people.length > 0 && (
                <optgroup label="Datos del postulante">
                    {people.map(name => <option key={name} value={name}>{name}</option>)}
                </optgroup>
            )}
            {process.length > 0 && (
                <optgroup label="Columnas del proceso">
                    {process.map(name => <option key={name} value={name}>{name}</option>)}
                </optgroup>
            )}
        </select>
    );
};

const ShortlistFormModal: React.FC<{
    existing?: Shortlist;
    onClose: () => void;
    onSaved: (room: Shortlist) => Promise<void>;
}> = ({ existing, onClose, onSaved }) => {
    const { state } = useAppState();
    const [clients, setClients] = useState<Client[]>([]);
    const [title, setTitle] = useState(existing?.title || '');
    const [clientId, setClientId] = useState(existing?.clientId || '');
    const [clientName, setClientName] = useState(existing?.clientLabel || '');
    const [accessRows, setAccessRows] = useState<{ dni: string; name: string }[]>(() => existing?.accessEntries?.length
        ? existing.accessEntries.map(entry => ({ dni: entry.dni, name: entry.name }))
        : [{ dni: '', name: '' }]);
    const [showDocuments, setShowDocuments] = useState(existing?.showDocuments ?? true);
    const [showAssessments, setShowAssessments] = useState(existing?.showAssessments ?? true);
    const [showProfile, setShowProfile] = useState(existing?.showProfile ?? true);
    const [clientFields, setClientFields] = useState<ShortlistClientField[]>(() => editorFieldsFromSaved(existing?.clientFields));
    const [processColumns, setProcessColumns] = useState<string[]>(() => SHORTLIST_CANDIDATE_COLUMNS.map(column => column.label));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        clientsApi.getAll().then(setClients).catch(err => {
            setError(err instanceof Error ? err.message : 'No se pudieron cargar los clientes.');
        });
        shortlistsApi.listClientColumns(existing?.id).then(setProcessColumns).catch(() => undefined);
    }, [existing?.id]);

    const save = async () => {
        setSaving(true);
        setError('');
        try {
            const client = clients.find(item => item.id === clientId);
            const publishedFields = publishableClientFields(clientFields);
            const payload = {
                title,
                clientId: clientId || undefined,
                clientLabel: clientName.trim() || client?.razonSocial,
                accessEntries: accessRows,
                showDocuments,
                showAssessments,
                showProfile,
                clientFields: publishedFields,
            };
            const saved = existing
                ? await shortlistsApi.update(existing.id, payload)
                : await shortlistsApi.create({
                    ...payload,
                    actor: {
                        actorType: 'staff',
                        actorName: state.currentUser?.name || 'Equipo ATS',
                        actorUserId: toUuidOrNull(state.currentUser?.id) || undefined,
                    },
                });
            if (existing?.tableLayout && showProfile) {
                const data = [...existing.tableLayout.data];
                const columns = existing.tableLayout.columns ? [...existing.tableLayout.columns] : undefined;
                const seen = new Set(data.map(name => normalizeColumnNameKey(name)));
                for (const field of publishedFields) {
                    for (const name of field.columnNames || []) {
                        const key = normalizeColumnNameKey(name);
                        if (!key || seen.has(key)) continue;
                        seen.add(key);
                        data.push(name);
                        columns?.push({ kind: 'data', key: name, label: field.label.trim() || name });
                    }
                }
                if (data.length !== existing.tableLayout.data.length) {
                    await shortlistsApi.updateTableLayout(existing.id, {
                        fixed: existing.tableLayout.fixed,
                        data,
                        columns,
                    });
                }
            }
            await onSaved(saved);
        } catch (err) {
            setError(err instanceof ShortlistSchemaError || err instanceof Error ? err.message : 'No se pudo guardar la sala.');
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto" onClick={event => event.stopPropagation()}>
                <header className="px-5 py-4 border-b">
                    <h2 className="text-lg font-semibold text-gray-900">{existing ? 'Editar sala' : 'Nueva sala'}</h2>
                    <p className="text-sm text-gray-500 mt-1">
                        {existing
                            ? 'El enlace sigue siendo el mismo. Si quita un DNI, esa persona deja de poder entrar.'
                            : 'Cada persona entra con el enlace y su propio DNI. No necesita usuario del ATS.'}
                    </p>
                </header>
                <div className="px-5 py-4 space-y-3">
                    <label className="block text-sm">
                        <span className="text-gray-700">Nombre</span>
                        <input value={title} onChange={event => setTitle(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2" placeholder="Finalistas analista de crédito" />
                    </label>
                    <label className="block text-sm">
                        <span className="text-gray-700">Cliente del ATS, si ya existe</span>
                        <select
                            value={clientId}
                            onChange={event => {
                                const nextId = event.target.value;
                                setClientId(nextId);
                                const match = clients.find(item => item.id === nextId);
                                if (match && !clientName.trim()) setClientName(match.razonSocial);
                            }}
                            className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 bg-white"
                        >
                            <option value="">Sin cliente del catálogo</option>
                            {clients.map(client => (
                                <option key={client.id} value={client.id}>{client.razonSocial}</option>
                            ))}
                        </select>
                    </label>
                    <label className="block text-sm">
                        <span className="text-gray-700">Nombre del cliente o de la terna</span>
                        <input value={clientName} onChange={event => setClientName(event.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2" placeholder="Opcional si el cliente no tiene proceso abierto" />
                    </label>
                    <div className="block text-sm">
                        <span className="text-gray-700">DNI de acceso</span>
                        <p className="text-xs text-gray-500 mt-0.5">Una persona por DNI. El nombre identifica sus comentarios y cambios. Si lo deja vacío, se muestra el DNI.</p>
                        <div className="mt-1 space-y-2">
                            {accessRows.map((row, index) => (
                                <div key={index} className="flex gap-2">
                                    <input
                                        value={row.dni}
                                        onChange={event => setAccessRows(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, dni: event.target.value } : item))}
                                        inputMode="numeric"
                                        className="w-36 border border-gray-300 rounded-lg px-3 py-2"
                                        placeholder="DNI"
                                    />
                                    <input
                                        value={row.name}
                                        onChange={event => setAccessRows(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))}
                                        className="flex-1 border border-gray-300 rounded-lg px-3 py-2"
                                        placeholder="Nombre o alias"
                                    />
                                    {accessRows.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => setAccessRows(current => current.filter((_, itemIndex) => itemIndex !== index))}
                                            className="px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700"
                                        >
                                            Quitar
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => setAccessRows(current => [...current, { dni: '', name: '' }])}
                            className="mt-2 text-sm text-primary-700 hover:underline"
                        >
                            Agregar otro DNI
                        </button>
                    </div>
                    <div className="text-sm text-gray-700 space-y-2">
                        <p className="font-medium">Qué puede ver el cliente</p>
                        <label className="flex items-center gap-2"><input type="checkbox" checked={showDocuments} onChange={event => setShowDocuments(event.target.checked)} /> Documentos, incluido el informe adjunto</label>
                        <label className="flex items-center gap-2"><input type="checkbox" checked={showAssessments} onChange={event => setShowAssessments(event.target.checked)} /> Resultados de pruebas</label>
                        <label className="flex items-center gap-2"><input type="checkbox" checked={showProfile} onChange={event => setShowProfile(event.target.checked)} /> Datos del candidato</label>
                        {showProfile && (
                            <ClientFieldsEditor
                                fields={clientFields}
                                columns={processColumns}
                                hasPeople={Boolean(existing?.id)}
                                onChange={setClientFields}
                            />
                        )}
                        <p className="text-xs text-gray-500">La conclusión redactada del informe no se muestra. Puede cambiar el encabezado: si elige DNI, el cliente puede verlo como DNI o con el título que escriba. Sin dato elegido, esa fila no aparece.</p>
                    </div>
                    {error && <p className="text-sm text-red-700">{error}</p>}
                </div>
                <footer className="px-5 py-4 border-t flex justify-end gap-2">
                    <button type="button" onClick={onClose} className="px-3 py-2 text-sm rounded-lg border border-gray-300">Cancelar</button>
                    <button type="button" disabled={saving} onClick={() => { void save(); }} className="px-3 py-2 text-sm rounded-lg bg-primary-600 text-white disabled:opacity-40">
                        {saving ? 'Guardando…' : existing ? 'Guardar' : 'Crear sala'}
                    </button>
                </footer>
            </div>
        </div>
    );
};
