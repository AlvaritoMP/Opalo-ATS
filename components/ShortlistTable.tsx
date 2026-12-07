import React, { useEffect, useMemo, useState } from 'react';
import { ShortlistBoard, type ShortlistBoardProps } from './ShortlistBoard';
import { shortlistsApi } from '../lib/api/shortlists';
import { downloadShortlistGrid } from '../lib/shortlistExport';
import { normalizeColumnNameKey } from '../lib/bulkTableColumns';
import {
    activeShortlistTableLayout,
    fixedColumnsOffered,
    shortlistTableCell,
    shortlistTableMatrix,
    shortlistTableTsv,
    type ShortlistTableColumn,
} from '../lib/shortlistTable';
import type { Shortlist, ShortlistMember, ShortlistTableFixedId, ShortlistTableLayout } from '../types';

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
}> = ({ onSaveTableLayout, ...board }) => {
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
                    canChooseColumns={canChoose}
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

const ShortlistTable: React.FC<{
    shortlist: Shortlist;
    members: ShortlistMember[];
    canChooseColumns: boolean;
    onSaveLayout?: (layout: ShortlistTableLayout) => Promise<void>;
}> = ({ shortlist, members, canChooseColumns, onSaveLayout }) => {
    const [query, setQuery] = useState('');
    const [sort, setSort] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(null);
    const [notice, setNotice] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);
    const columns = useMemo(() => shortlistTableMatrix(shortlist, []).columns, [shortlist]);

    const rows = useMemo(() => {
        const needle = fold(query.trim());
        const mapped = members.map(member => ({
            member,
            cells: columns.map(column => shortlistTableCell(member, column)),
        }));
        const filtered = needle
            ? mapped.filter(row => fold(row.cells.join(' ')).includes(needle))
            : mapped;
        if (!sort) return filtered;
        const index = columns.findIndex(column => column.id === sort.id);
        if (index < 0) return filtered;
        const direction = sort.dir === 'asc' ? 1 : -1;
        return [...filtered].sort((a, b) => a.cells[index].localeCompare(b.cells[index], 'es', { numeric: true, sensitivity: 'base' }) * direction);
    }, [members, columns, query, sort]);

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
                    ? 'Elija qué datos de los candidatos se publican. Quien abra la sala, incluido el cliente, ve estas columnas. El cliente no puede cambiarlas: solo lee, copia o descarga el Excel.'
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
            <div className="border border-gray-200 rounded-xl bg-white overflow-auto max-h-[calc(100dvh-12rem)]">
                <table className="min-w-full text-sm border-collapse">
                    <thead className="sticky top-0 z-10 bg-gray-50">
                        <tr>
                            {columns.map(column => {
                                const mark = sort?.id === column.id ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : '';
                                return (
                                    <th
                                        key={column.id}
                                        scope="col"
                                        className={`px-3 py-2 text-left font-medium text-gray-700 border-b border-gray-200 whitespace-nowrap ${column.id === 'name' ? 'sticky left-0 z-20 bg-gray-50' : ''}`}
                                    >
                                        <button type="button" onClick={() => toggleSort(column)} className="hover:text-gray-900">
                                            {column.label}{mark}
                                        </button>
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
                                    const nameCell = column.id === 'name';
                                    return (
                                        <td
                                            key={column.id}
                                            className={`px-3 py-2 align-top text-gray-800 border-b border-gray-100 select-text ${nameCell ? `sticky left-0 whitespace-nowrap font-medium text-gray-900 ${stripe}` : 'whitespace-pre-wrap break-words max-w-xs'}`}
                                        >
                                            {value || <span className="text-gray-300 select-none">—</span>}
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

const ColumnPicker: React.FC<{
    shortlist: Shortlist;
    onClose: () => void;
    onSave: (layout: ShortlistTableLayout) => Promise<void>;
}> = ({ shortlist, onClose, onSave }) => {
    const current = activeShortlistTableLayout(shortlist);
    const [fixed, setFixed] = useState<ShortlistTableFixedId[]>(current.fixed);
    const [data, setData] = useState<string[]>(current.data);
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

    const dataOptions = useMemo(() => {
        const seen = new Set<string>();
        const names: string[] = [];
        for (const name of [...data, ...catalog]) {
            const key = normalizeColumnNameKey(name);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            names.push(name);
        }
        const needle = fold(filter.trim());
        return needle ? names.filter(name => fold(name).includes(needle)) : names;
    }, [data, catalog, filter]);

    const toggleFixed = (id: ShortlistTableFixedId) => {
        if (id === 'name') return;
        setFixed(currentFixed => currentFixed.includes(id) ? currentFixed.filter(item => item !== id) : [...currentFixed, id]);
    };

    const toggleData = (name: string) => {
        const key = normalizeColumnNameKey(name);
        setData(currentData => {
            const exists = currentData.some(item => normalizeColumnNameKey(item) === key);
            return exists ? currentData.filter(item => normalizeColumnNameKey(item) !== key) : [...currentData, name];
        });
    };

    const save = async () => {
        setSaving(true);
        setError('');
        try {
            const nextFixed = fixed.includes('name') ? fixed : (['name', ...fixed] as ShortlistTableFixedId[]);
            await onSave({ fixed: nextFixed, data });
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
                    <p className="text-xs text-gray-500 mt-0.5">Al guardar, esta selección queda para todo el equipo y para el cliente.</p>
                </div>
                <button type="button" onClick={onClose} className="text-sm text-gray-500">Cerrar</button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <fieldset className="space-y-1">
                    <legend className="text-xs font-medium text-gray-500 mb-1">De la sala</legend>
                    {offered.map(column => (
                        <label key={column.id} className="flex items-center gap-2 text-sm text-gray-800">
                            <input
                                type="checkbox"
                                checked={column.id === 'name' || fixed.includes(column.id)}
                                disabled={column.id === 'name'}
                                onChange={() => toggleFixed(column.id)}
                            />
                            {column.label}
                        </label>
                    ))}
                </fieldset>
                <fieldset className="space-y-2 min-w-0">
                    <legend className="text-xs font-medium text-gray-500">Datos del candidato</legend>
                    <input
                        value={filter}
                        onChange={event => setFilter(event.target.value)}
                        placeholder="Buscar columna"
                        className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
                    />
                    <div className="flex gap-2 text-xs">
                        <button type="button" className="text-primary-700 hover:underline disabled:opacity-40" disabled={loading || catalog.length === 0} onClick={() => setData(catalog)}>Todas</button>
                        <button type="button" className="text-primary-700 hover:underline" onClick={() => setData([])}>Ninguna</button>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1">
                        {loading && <p className="text-xs text-gray-500">Cargando columnas…</p>}
                        {!loading && dataOptions.length === 0 && <p className="text-xs text-gray-500">No hay columnas para mostrar.</p>}
                        {dataOptions.map(name => {
                            const checked = data.some(item => normalizeColumnNameKey(item) === normalizeColumnNameKey(name));
                            return (
                                <label key={normalizeColumnNameKey(name)} className="flex items-center gap-2 text-sm text-gray-800">
                                    <input type="checkbox" checked={checked} onChange={() => toggleData(name)} />
                                    <span className="truncate">{name}</span>
                                </label>
                            );
                        })}
                    </div>
                </fieldset>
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
