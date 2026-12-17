import React, { useEffect, useMemo, useState } from 'react';
import { ShortlistBoard, type ShortlistBoardProps } from './ShortlistBoard';
import { shortlistsApi } from '../lib/api/shortlists';
import { downloadShortlistGrid } from '../lib/shortlistExport';
import { normalizeColumnNameKey } from '../lib/bulkTableColumns';
import {
    agendaTableCell,
    agendaTableColumns,
    attendanceTableCell,
    interviewSlotAt,
    fixedColumnLabel,
    fixedColumnsOffered,
    shortlistTableCell,
    shortlistTableTsv,
    visibleShortlistTableColumns,
    type ShortlistTableColumn,
} from '../lib/shortlistTable';
import type { Shortlist, ShortlistEvent, ShortlistMember, ShortlistTableColumnSpec, ShortlistTableFixedId, ShortlistTableLayout } from '../types';

type ViewMode = 'board' | 'table';

function viewKey(shortlistId: string): string {
    return `shortlist-view:${shortlistId}`;
}

function fold(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function writeClipboard(text: string): Promise<void> {
    try {
        await navigator.clipboard.writeText(text);
        return;
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand('copy');
        area.remove();
        if (!copied) throw new Error('No se pudo copiar.');
    }
}

function readView(shortlistId: string): ViewMode {
    if (typeof sessionStorage === 'undefined') return 'board';
    return sessionStorage.getItem(viewKey(shortlistId)) === 'table' ? 'table' : 'board';
}

export const ShortlistSurface: React.FC<ShortlistBoardProps & {
    onSaveTableLayout?: (layout: ShortlistTableLayout) => Promise<void>;
}> = ({ onSaveTableLayout, onToggleAttendance, ...board }) => {
    const [view, setView] = useState<ViewMode>(() => readView(board.shortlist.id));
    const canChoose = board.mode === 'staff' && !board.readOnly && Boolean(onSaveTableLayout);

    useEffect(() => {
        setView(readView(board.shortlist.id));
    }, [board.shortlist.id]);

    const choose = (next: ViewMode) => {
        setView(next);
        sessionStorage.setItem(viewKey(board.shortlist.id), next);
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5" role="tablist" aria-label="Vista de la sala">
                    <ViewTab active={view === 'board'} onClick={() => choose('board')}>Kanban</ViewTab>
                    <ViewTab active={view === 'table'} onClick={() => choose('table')}>Tabla</ViewTab>
                </div>
            </div>
            {view === 'board' ? (
                <ShortlistBoard {...board} />
            ) : (
                <ShortlistTable
                    shortlist={board.shortlist}
                    members={board.members}
                    events={board.events}
                    canChooseColumns={canChoose}
                    canMarkAttendance={board.mode === 'staff' && !board.readOnly && board.shortlist.status === 'open'}
                    onToggleAttendance={onToggleAttendance}
                    onSaveLayout={onSaveTableLayout}
                />
            )}
        </div>
    );
};

const ViewTab: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
    <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={onClick}
        className={`px-3 py-1.5 text-sm rounded-md ${active ? 'bg-primary-600 text-white' : 'text-gray-700 hover:bg-gray-50'}`}
    >
        {children}
    </button>
);

const AttendanceBox: React.FC<{
    member: ShortlistMember;
    events: ShortlistEvent[];
    indexKey: string;
    disabled: boolean;
    onToggle?: (memberId: string, slotKey: string, attended: boolean) => void;
}> = ({ member, events, indexKey, disabled, onToggle }) => {
    const slot = interviewSlotAt(member.id, events, indexKey);
    if (!slot) return <span className="text-gray-300 select-none">—</span>;
    const attended = Boolean(member.interviewAttendance?.[slot.key]);
    return (
        <input
            type="checkbox"
            className="h-4 w-4"
            checked={attended}
            disabled={disabled || !onToggle}
            aria-label={`Asistencia a la entrevista ${indexKey}`}
            onClick={event => event.stopPropagation()}
            onChange={() => onToggle?.(member.id, slot.key, !attended)}
        />
    );
};

const ShortlistTable: React.FC<{
    shortlist: Shortlist;
    members: ShortlistMember[];
    events: ShortlistEvent[];
    canChooseColumns: boolean;
    canMarkAttendance: boolean;
    onToggleAttendance?: (memberId: string, slotKey: string, attended: boolean) => void;
    onSaveLayout?: (layout: ShortlistTableLayout) => Promise<void>;
}> = ({ shortlist, members, events, canChooseColumns, canMarkAttendance, onToggleAttendance, onSaveLayout }) => {
    const [query, setQuery] = useState('');
    const [sort, setSort] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(null);
    const [notice, setNotice] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);
    const columns = useMemo(
        () => [...visibleShortlistTableColumns(shortlist), ...agendaTableColumns(events)],
        [shortlist, events],
    );

    const rows = useMemo(() => {
        const needle = fold(query.trim());
        const mapped = members.map(member => ({
            member,
            cells: columns.map(column => {
                if (column.kind === 'agenda') return agendaTableCell(member, events, column.source || '');
                if (column.kind === 'attendance') return attendanceTableCell(member, events, column.source || '');
                return shortlistTableCell(member, column);
            }),
        }));
        const filtered = needle
            ? mapped.filter(row => fold(row.cells.join(' ')).includes(needle))
            : mapped;
        if (!sort) return filtered;
        const index = columns.findIndex(column => column.id === sort.id);
        if (index < 0) return filtered;
        const direction = sort.dir === 'asc' ? 1 : -1;
        return [...filtered].sort((a, b) => a.cells[index].localeCompare(b.cells[index], 'es', { numeric: true, sensitivity: 'base' }) * direction);
    }, [members, columns, events, query, sort]);

    const copyTable = async () => {
        const text = shortlistTableTsv(columns.map(column => column.label), rows.map(row => row.cells));
        try {
            await writeClipboard(text);
            setNotice('Tabla copiada. Puede pegarla en Excel.');
        } catch {
            setNotice('No se pudo copiar. Seleccione las celdas y use Ctrl+C.');
        }
    };

    const download = () => {
        downloadShortlistGrid(
            shortlist.title,
            columns.map(column => column.label),
            rows.map(row => row.cells),
        );
    };

    const toggleSort = (column: ShortlistTableColumn) => {
        setSort(current => {
            if (current?.id !== column.id) return { id: column.id, dir: 'asc' };
            return { id: column.id, dir: current.dir === 'asc' ? 'desc' : 'asc' };
        });
    };

    const persistColumns = async (next: ShortlistTableColumn[]) => {
        if (!onSaveLayout) return;
        const specs: ShortlistTableColumnSpec[] = next.flatMap(column => {
            if (column.kind !== 'fixed' && column.kind !== 'data') return [];
            return [{
                kind: column.kind,
                key: column.kind === 'data' ? (column.source || column.label) : column.id,
                label: column.label.trim() || undefined,
            }];
        });
        if (!specs.some(column => column.kind === 'fixed' && column.key === 'name')) {
            specs.unshift({ kind: 'fixed', key: 'name', label: 'Candidato' });
        }
        await onSaveLayout({
            fixed: specs.flatMap(column => column.kind === 'fixed' ? [column.key as ShortlistTableFixedId] : []),
            data: specs.flatMap(column => column.kind === 'data' ? [column.key] : []),
            columns: specs,
        });
    };

    const removeColumn = (index: number) => {
        const column = columns[index];
        if (!column || column.id === 'name') return;
        void persistColumns(columns.filter((_, itemIndex) => itemIndex !== index)).catch(() => {
            setNotice('No se pudo quitar la columna.');
        });
    };

    const reorderColumn = (from: number, to: number) => {
        if (from === to || from < 0 || to < 0 || from >= columns.length || to >= columns.length) return;
        const next = [...columns];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        void persistColumns(next).catch(() => {
            setNotice('No se pudo cambiar el orden.');
        });
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="Buscar en la tabla"
                    className="w-full sm:w-64 border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white"
                />
                <div className="flex flex-wrap gap-2 sm:ml-auto">
                    {canChooseColumns && (
                        <button type="button" onClick={() => setPickerOpen(open => !open)} className="px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white">
                            Columnas
                        </button>
                    )}
                    <button type="button" onClick={() => { void copyTable(); }} className="px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white">
                        Copiar
                    </button>
                    <button type="button" onClick={download} className="px-3 py-2 text-sm rounded-lg bg-primary-600 text-white">
                        Excel
                    </button>
                </div>
            </div>
            <p className="text-sm text-gray-600">
                {canChooseColumns
                    ? 'Arrastre un encabezado para cambiar el orden, o pulse × para quitarlo. Paso, Estado y Proceso se mueven y se quitan como el resto. En Columnas también puede cambiar el título. Cada entrevista trae su casilla de asistencia. El cliente ve esta tabla y no puede editarla.'
                    : 'Vista de solo lectura. Puede seleccionar celdas para copiarlas, copiar la tabla completa o descargar el Excel.'}
            </p>
            {notice && <p className="text-sm text-gray-700">{notice}</p>}
            {pickerOpen && canChooseColumns && onSaveLayout && (
                <ColumnPicker
                    shortlist={shortlist}
                    onClose={() => setPickerOpen(false)}
                    onSave={onSaveLayout}
                />
            )}
            <div className="border border-gray-200 rounded-xl bg-white overflow-auto overscroll-x-contain max-h-[calc(100dvh-12rem)]">
                <table className="w-max min-w-full text-sm border-collapse">
                    <thead className="sticky top-0 z-10 bg-gray-50">
                        <tr>
                            {columns.map((column, index) => {
                                const mark = sort?.id === column.id ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : '';
                                const pinName = column.id === 'name' && index === 0;
                                const locked = column.id === 'name' || column.kind === 'agenda' || column.kind === 'attendance';
                                return (
                                    <th
                                        key={column.id}
                                        scope="col"
                                        onDragOver={event => {
                                            if (!canChooseColumns) return;
                                            event.preventDefault();
                                        }}
                                        onDrop={event => {
                                            if (!canChooseColumns) return;
                                            event.preventDefault();
                                            const raw = event.dataTransfer.getData('text/plain');
                                            if (!/^\d+$/.test(raw)) return;
                                            reorderColumn(Number(raw), index);
                                        }}
                                        className={`px-3 py-2 text-left font-medium text-gray-700 border-b border-gray-200 whitespace-nowrap ${pinName ? 'sticky left-0 z-20 bg-gray-50' : ''}`}
                                    >
                                        <span className="inline-flex items-center gap-1">
                                            {canChooseColumns && (
                                                <span
                                                    draggable
                                                    onDragStart={event => {
                                                        event.dataTransfer.setData('text/plain', String(index));
                                                        event.dataTransfer.effectAllowed = 'move';
                                                    }}
                                                    className="cursor-grab text-gray-400 select-none px-0.5"
                                                    title="Arrastrar para cambiar el orden"
                                                    aria-label={`Mover ${column.label}`}
                                                >
                                                    ⋮⋮
                                                </span>
                                            )}
                                            <button type="button" onClick={() => toggleSort(column)} className="hover:text-gray-900">
                                                {column.label}{mark}
                                            </button>
                                            {canChooseColumns && !locked && (
                                                <button
                                                    type="button"
                                                    onClick={() => removeColumn(index)}
                                                    className="text-gray-400 hover:text-red-700 px-1"
                                                    title="Quitar columna"
                                                    aria-label={`Quitar ${column.label}`}
                                                >
                                                    ×
                                                </button>
                                            )}
                                        </span>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length === 0 && (
                            <tr>
                                <td colSpan={Math.max(columns.length, 1)} className="px-3 py-6 text-gray-500">
                                    {members.length === 0 ? 'Esta sala no tiene candidatos.' : 'Ningún candidato coincide con la búsqueda.'}
                                </td>
                            </tr>
                        )}
                        {rows.map((row, rowIndex) => {
                            const stripe = rowIndex % 2 === 0 ? 'bg-white' : 'bg-gray-50';
                            return (
                            <tr key={row.member.id} className={stripe}>
                                {row.cells.map((value, index) => {
                                    const column = columns[index];
                                    const nameCell = column.id === 'name' && index === 0;
                                    return (
                                        <td
                                            key={column.id}
                                            className={`px-3 py-2 align-middle text-gray-800 border-b border-gray-100 select-text whitespace-nowrap ${nameCell ? `sticky left-0 z-10 font-medium text-gray-900 ${stripe}` : ''}`}
                                        >
                                            {column.kind === 'attendance' ? (
                                                <AttendanceBox
                                                    member={row.member}
                                                    events={events}
                                                    indexKey={column.source || ''}
                                                    disabled={!canMarkAttendance}
                                                    onToggle={onToggleAttendance}
                                                />
                                            ) : (
                                                value || <span className="text-gray-300 select-none">—</span>
                                            )}
                                        </td>
                                    );
                                })}
                            </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

interface DraftColumn {
    id: string;
    kind: 'fixed' | 'data';
    key: string;
    label: string;
}

function draftId(): string {
    return `col-${Math.random().toString(36).slice(2, 10)}`;
}

const ColumnPicker: React.FC<{
    shortlist: Shortlist;
    onClose: () => void;
    onSave: (layout: ShortlistTableLayout) => Promise<void>;
}> = ({ shortlist, onClose, onSave }) => {
    const [draft, setDraft] = useState<DraftColumn[]>(() => visibleShortlistTableColumns(shortlist).map(column => ({
        id: draftId(),
        kind: column.kind,
        key: column.kind === 'data' ? (column.source || column.label) : column.id,
        label: column.label,
    })));
    const [catalog, setCatalog] = useState<string[]>([]);
    const [filter, setFilter] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const offered = fixedColumnsOffered(shortlist);

    useEffect(() => {
        let cancelled = false;
        shortlistsApi.listClientColumns(shortlist.id).then(names => {
            if (!cancelled) setCatalog(names);
        }).catch(() => {
            if (!cancelled) setError('No se pudieron cargar las columnas de los procesos.');
        }).finally(() => {
            if (!cancelled) setLoading(false);
        });
        return () => { cancelled = true; };
    }, [shortlist.id]);

    const usedData = useMemo(() => new Set(draft.flatMap(column => (
        column.kind === 'data' ? [normalizeColumnNameKey(column.key)] : []
    ))), [draft]);
    const usedFixed = useMemo(() => new Set(draft.flatMap(column => (
        column.kind === 'fixed' ? [column.key] : []
    ))), [draft]);

    const available = useMemo(() => {
        const items: { kind: 'fixed' | 'data'; key: string; label: string }[] = [];
        for (const column of offered) {
            if (usedFixed.has(column.id)) continue;
            items.push({ kind: 'fixed', key: column.id, label: column.label });
        }
        const seen = new Set<string>();
        for (const name of catalog) {
            const key = normalizeColumnNameKey(name);
            if (!key || seen.has(key) || usedData.has(key)) continue;
            seen.add(key);
            items.push({ kind: 'data', key: name, label: name });
        }
        const needle = fold(filter.trim());
        return needle ? items.filter(item => fold(item.label).includes(needle)) : items;
    }, [offered, catalog, usedData, usedFixed, filter]);

    const move = (index: number, direction: -1 | 1) => {
        setDraft(current => {
            const next = index + direction;
            if (next < 0 || next >= current.length) return current;
            const copy = [...current];
            const [item] = copy.splice(index, 1);
            copy.splice(next, 0, item);
            return copy;
        });
    };

    const save = async () => {
        setSaving(true);
        setError('');
        try {
            const columns: ShortlistTableColumnSpec[] = draft.map(column => ({
                kind: column.kind,
                key: column.key,
                label: column.label.trim() || undefined,
            }));
            if (!columns.some(column => column.kind === 'fixed' && column.key === 'name')) {
                columns.unshift({ kind: 'fixed', key: 'name' });
            }
            await onSave({
                fixed: columns.flatMap(column => column.kind === 'fixed' ? [column.key as ShortlistTableLayout['fixed'][number]] : []),
                data: columns.flatMap(column => column.kind === 'data' ? [column.key] : []),
                columns,
            });
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudieron guardar las columnas.');
            setSaving(false);
        }
    };

    return (
        <div className="border border-gray-200 rounded-xl bg-white p-3 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <p className="text-sm font-medium text-gray-900">Columnas de la tabla</p>
                    <p className="text-xs text-gray-500 mt-0.5">Puede quitar o cambiar de lugar Paso, Estado y Proceso, igual que las demás. El encabezado es el título que ve el cliente.</p>
                </div>
                <button type="button" onClick={onClose} className="text-sm text-gray-500">Cerrar</button>
            </div>
            <div className="space-y-2">
                {draft.map((column, index) => {
                    const locked = column.kind === 'fixed' && column.key === 'name';
                    const origin = column.kind === 'fixed' ? fixedColumnLabel(column.key) : column.key;
                    const dataChoices = column.kind === 'data'
                        ? catalog.filter(name => {
                            const key = normalizeColumnNameKey(name);
                            return key && (key === normalizeColumnNameKey(column.key) || !usedData.has(key));
                        })
                        : [];
                    const knownSource = dataChoices.some(name => normalizeColumnNameKey(name) === normalizeColumnNameKey(column.key));
                    return (
                        <div key={column.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5">
                            <div className="flex gap-1 shrink-0">
                                <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className="px-2 py-1 text-xs rounded-lg border border-gray-300 bg-white disabled:opacity-40">Subir</button>
                                <button type="button" disabled={index === draft.length - 1} onClick={() => move(index, 1)} className="px-2 py-1 text-xs rounded-lg border border-gray-300 bg-white disabled:opacity-40">Bajar</button>
                                <button type="button" disabled={locked} onClick={() => setDraft(current => current.filter((_, itemIndex) => itemIndex !== index))} className="px-2 py-1 text-xs rounded-lg border border-gray-300 bg-white text-red-700 disabled:opacity-40">Quitar</button>
                            </div>
                            <input
                                value={column.label}
                                onChange={event => setDraft(current => current.map((item, itemIndex) => (
                                    itemIndex === index ? { ...item, label: event.target.value } : item
                                )))}
                                onBlur={event => {
                                    if (event.target.value.trim()) return;
                                    setDraft(current => current.map((item, itemIndex) => (
                                        itemIndex === index ? { ...item, label: origin } : item
                                    )));
                                }}
                                aria-label={`Encabezado de ${origin}`}
                                placeholder={origin}
                                className="min-w-[8rem] flex-1 border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white"
                            />
                            {column.kind === 'data' ? (
                                <select
                                    value={column.key}
                                    onChange={event => {
                                        const name = event.target.value;
                                        if (!name) return;
                                        setDraft(current => current.map((item, itemIndex) => {
                                            if (itemIndex !== index) return item;
                                            const follows = !item.label.trim() || item.label.trim() === item.key;
                                            return { ...item, key: name, label: follows ? name : item.label };
                                        }));
                                    }}
                                    aria-label={`Dato de ${column.label || origin}`}
                                    className="min-w-[8rem] border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white"
                                >
                                    {!knownSource && <option value={column.key}>{column.key}</option>}
                                    {dataChoices.map(name => <option key={normalizeColumnNameKey(name)} value={name}>{name}</option>)}
                                </select>
                            ) : (
                                <span className="text-xs text-gray-500">{origin}</span>
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="space-y-2 border-t border-gray-100 pt-3">
                <p className="text-xs font-medium text-gray-500">Agregar columna</p>
                <input
                    value={filter}
                    onChange={event => setFilter(event.target.value)}
                    placeholder="Buscar dato o columna de la sala"
                    className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
                />
                <div className="max-h-40 overflow-y-auto flex flex-wrap gap-1.5">
                    {loading && <p className="text-xs text-gray-500">Cargando columnas…</p>}
                    {!loading && available.length === 0 && <p className="text-xs text-gray-500">No hay más columnas para agregar.</p>}
                    {available.map(item => (
                        <button
                            key={`${item.kind}:${item.kind === 'data' ? normalizeColumnNameKey(item.key) : item.key}`}
                            type="button"
                            onClick={() => setDraft(current => [...current, { id: draftId(), kind: item.kind, key: item.key, label: item.label }])}
                            className="px-2 py-1 text-xs rounded-lg border border-gray-300 bg-gray-50 hover:bg-white"
                        >
                            {item.kind === 'fixed' ? `Sala: ${item.label}` : item.label}
                        </button>
                    ))}
                </div>
            </div>
            {error && <p className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-3 py-2 text-sm rounded-lg border border-gray-300">Cancelar</button>
                <button type="button" disabled={saving} onClick={() => { void save(); }} className="px-3 py-2 text-sm rounded-lg bg-primary-600 text-white disabled:opacity-40">
                    {saving ? 'Guardando…' : 'Publicar columnas'}
                </button>
            </div>
        </div>
    );
};
