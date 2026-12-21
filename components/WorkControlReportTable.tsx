import React, { useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import type { WorkControlEvidence, WorkControlProcessEntry } from '../lib/workControl';
import { filesFromClipboard, parseClipboardGrid, uploadWorkControlFile } from '../lib/workControlFiles';

const TEXT_COLUMNS = [
    'progress',
    'plan',
    'clientCoordination',
    'finalistsPresentationDate',
    'positionsCovered',
    'interviewsThisWeek',
] as const;

type TextColumn = (typeof TEXT_COLUMNS)[number];

const COLUMN_LABELS: Record<TextColumn, string> = {
    progress: 'Avance',
    plan: 'Plan',
    clientCoordination: 'Coordinación con el cliente',
    finalistsPresentationDate: 'Presentación de finalistas',
    positionsCovered: 'Posiciones cubiertas',
    interviewsThisWeek: 'Entrevistas',
};

const WEEK_ROWS = [
    { key: 'interviewGoal', label: 'Meta de entrevistas' },
    { key: 'interviewsDone', label: 'Entrevistas cumplidas' },
    { key: 'previousCompliance', label: 'Cumplimiento de la meta anterior' },
    { key: 'nextWeekPlan', label: 'Plan de la siguiente semana' },
    { key: 'weeklySummary', label: 'Comentario general' },
] as const;

type WeekKey = (typeof WEEK_ROWS)[number]['key'];

interface WeekValues {
    interviewGoal: string;
    interviewsDone: string;
    previousCompliance: string;
    nextWeekPlan: string;
    weeklySummary: string;
}

function cellText(entry: WorkControlProcessEntry, column: TextColumn): string {
    const value = entry[column];
    return value == null ? '' : String(value);
}

function applyCell(entry: WorkControlProcessEntry, column: TextColumn, raw: string): WorkControlProcessEntry {
    if (column === 'positionsCovered' || column === 'interviewsThisWeek') {
        const digits = raw.trim();
        const number = digits === '' ? 0 : Number(digits.replace(',', '.'));
        return { ...entry, [column]: Number.isFinite(number) ? Math.max(0, Math.round(number)) : entry[column] };
    }
    return { ...entry, [column]: raw };
}

function EvidenceList({
    items,
    canEdit,
    uploading,
    onAdd,
    onRemove,
}: {
    items: WorkControlEvidence[];
    canEdit: boolean;
    uploading: boolean;
    onAdd: (files: File[]) => void;
    onRemove: (id: string) => void;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    return (
        <div className="min-w-[140px] space-y-1">
            {items.map(item => (
                <div key={item.id} className="flex items-center gap-1 text-xs">
                    <a href={item.url} target="_blank" rel="noreferrer" className="text-primary-700 underline truncate max-w-[120px]" title={item.name}>
                        {item.mime.startsWith('image/') ? 'Imagen' : item.name}
                    </a>
                    {canEdit && (
                        <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => onRemove(item.id)} title="Quitar">
                            <X className="w-3 h-3" />
                        </button>
                    )}
                </div>
            ))}
            {itemPreview(items)}
            {canEdit && (
                <>
                    <button
                        type="button"
                        className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900"
                        onClick={() => inputRef.current?.click()}
                        disabled={uploading}
                    >
                        <Paperclip className="w-3 h-3" />
                        {uploading ? 'Subiendo…' : 'Adjuntar o pegar'}
                    </button>
                    <input
                        ref={inputRef}
                        type="file"
                        multiple
                        accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                        className="hidden"
                        onChange={event => {
                            const files = Array.from(event.target.files || []);
                            if (files.length) onAdd(files);
                            event.target.value = '';
                        }}
                    />
                </>
            )}
        </div>
    );
}

function itemPreview(items: WorkControlEvidence[]) {
    const image = items.find(item => item.mime.startsWith('image/'));
    if (!image) return null;
    return <img src={image.url} alt="" className="mt-1 h-12 w-12 object-cover rounded border border-slate-200" />;
}

export const WorkControlReportTable: React.FC<{
    entries: WorkControlProcessEntry[];
    canEdit: boolean;
    userId: string;
    calendarInterviews: number;
    week: WeekValues;
    weeklyEvidence: WorkControlEvidence[];
    onEntriesChange: (entries: WorkControlProcessEntry[]) => void;
    onWeekChange: (patch: Partial<WeekValues>) => void;
    onWeeklyEvidenceChange: (items: WorkControlEvidence[]) => void;
    onError: (message: string) => void;
}> = ({
    entries,
    canEdit,
    userId,
    calendarInterviews,
    week,
    weeklyEvidence,
    onEntriesChange,
    onWeekChange,
    onWeeklyEvidenceChange,
    onError,
}) => {
    const [focus, setFocus] = useState<{ row: number; col: number } | null>(null);
    const [range, setRange] = useState<{ r1: number; c1: number; r2: number; c2: number } | null>(null);
    const [weekFocus, setWeekFocus] = useState<number | null>(null);
    const [uploadingKey, setUploadingKey] = useState<string | null>(null);
    const mouseSelecting = useRef(false);

    const bounds = range
        ? {
            r1: Math.min(range.r1, range.r2),
            r2: Math.max(range.r1, range.r2),
            c1: Math.min(range.c1, range.c2),
            c2: Math.max(range.c1, range.c2),
        }
        : null;

    const selectCell = (row: number, col: number, extend: boolean) => {
        setFocus({ row, col });
        setRange(prev => (extend && prev
            ? { ...prev, r2: row, c2: col }
            : { r1: row, c1: col, r2: row, c2: col }));
    };

    const inRange = (row: number, col: number) => Boolean(
        bounds && row >= bounds.r1 && row <= bounds.r2 && col >= bounds.c1 && col <= bounds.c2,
    );

    const uploadInto = async (files: File[], current: WorkControlEvidence[], apply: (next: WorkControlEvidence[]) => void, key: string) => {
        if (!files.length || !canEdit) return;
        setUploadingKey(key);
        try {
            const uploaded: WorkControlEvidence[] = [];
            for (const file of files) {
                uploaded.push(await uploadWorkControlFile(file, userId));
            }
            apply([...current, ...uploaded]);
        } catch (err: unknown) {
            onError(err instanceof Error ? err.message : 'No se pudo adjuntar el archivo.');
        } finally {
            setUploadingKey(null);
        }
    };

    const pasteProcessGrid = (text: string, start: { row: number; col: number }) => {
        const grid = parseClipboardGrid(text);
        if (!grid.length) return;
        const next = entries.map(entry => ({ ...entry }));
        grid.forEach((line, rowOffset) => {
            const rowIndex = start.row + rowOffset;
            if (rowIndex < 0 || rowIndex >= next.length) return;
            line.forEach((value, colOffset) => {
                const colIndex = start.col + colOffset;
                const column = TEXT_COLUMNS[colIndex];
                if (!column) return;
                next[rowIndex] = applyCell(next[rowIndex], column, value);
            });
        });
        onEntriesChange(next);
    };

    const pasteWeekGrid = (text: string, startRow: number) => {
        const grid = parseClipboardGrid(text);
        const patch: Partial<WeekValues> = {};
        grid.forEach((line, offset) => {
            const row = WEEK_ROWS[startRow + offset];
            if (!row) return;
            patch[row.key] = line[0] ?? '';
        });
        onWeekChange(patch);
    };

    const onProcessPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
        if (!canEdit || !focus) return;
        const files = filesFromClipboard(event.clipboardData);
        if (files.length) {
            event.preventDefault();
            const entry = entries[focus.row];
            if (!entry) return;
            void uploadInto(files, entry.evidence || [], next => {
                onEntriesChange(entries.map(item => item.processId === entry.processId ? { ...item, evidence: next } : item));
            }, entry.processId);
            return;
        }
        const text = event.clipboardData.getData('text/plain');
        if (!text) return;
        const grid = parseClipboardGrid(text);
        const multi = grid.length > 1 || (grid[0] && grid[0].length > 1);
        if (!multi) return;
        event.preventDefault();
        pasteProcessGrid(text, focus);
    };

    const onProcessCopy = (event: React.ClipboardEvent<HTMLDivElement>) => {
        if (!bounds) return;
        const multi = bounds.r1 !== bounds.r2 || bounds.c1 !== bounds.c2;
        const selected = window.getSelection()?.toString() || '';
        if (!multi && selected) return;
        const lines: string[] = [];
        for (let row = bounds.r1; row <= bounds.r2; row += 1) {
            const entry = entries[row];
            if (!entry) continue;
            const cells: string[] = [];
            for (let col = bounds.c1; col <= bounds.c2; col += 1) {
                const column = TEXT_COLUMNS[col];
                cells.push(column ? cellText(entry, column) : '');
            }
            lines.push(cells.join('\t'));
        }
        event.preventDefault();
        event.clipboardData.setData('text/plain', lines.join('\n'));
    };

    const onWeekPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
        if (!canEdit || weekFocus == null) return;
        const files = filesFromClipboard(event.clipboardData);
        if (files.length) {
            event.preventDefault();
            void uploadInto(files, weeklyEvidence, onWeeklyEvidenceChange, 'week');
            return;
        }
        const text = event.clipboardData.getData('text/plain');
        if (!text) return;
        const grid = parseClipboardGrid(text);
        if (grid.length <= 1 && !(grid[0] && grid[0].length > 1)) return;
        event.preventDefault();
        pasteWeekGrid(text, weekFocus);
    };

    const onWeekCopy = (event: React.ClipboardEvent<HTMLDivElement>) => {
        if (weekFocus == null) return;
        const selected = window.getSelection()?.toString() || '';
        if (selected) return;
        const row = WEEK_ROWS[weekFocus];
        if (!row) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', week[row.key]);
    };

    return (
        <div className="space-y-4">
            <p className="text-sm text-gray-600">
                Una fila por proceso. Seleccione una celda o un rango, copie con Ctrl+C y pegue con Ctrl+V, también desde Excel. Para sustento, pegue una imagen o adjunte un archivo en la última columna.
            </p>
            <div
                className="overflow-x-auto rounded-xl border border-gray-200"
                onPaste={onProcessPaste}
                onCopy={onProcessCopy}
            >
                <table className="min-w-[1280px] w-full text-sm border-collapse">
                    <thead className="bg-slate-50 text-left text-slate-600">
                        <tr>
                            <th className="px-2 py-2 font-medium border-b border-slate-200 sticky left-0 bg-slate-50">Proceso</th>
                            <th className="px-2 py-2 font-medium border-b border-slate-200">Cliente</th>
                            <th className="px-2 py-2 font-medium border-b border-slate-200">Vacantes</th>
                            <th className="px-2 py-2 font-medium border-b border-slate-200">Sin movimiento</th>
                            {TEXT_COLUMNS.map(column => (
                                <th key={column} className="px-2 py-2 font-medium border-b border-slate-200 min-w-[160px]">{COLUMN_LABELS[column]}</th>
                            ))}
                            <th className="px-2 py-2 font-medium border-b border-slate-200">Sustento</th>
                        </tr>
                    </thead>
                    <tbody>
                        {entries.map((entry, rowIndex) => (
                            <tr key={entry.processId} className="align-top">
                                <td className="px-2 py-2 border-t border-slate-100 font-medium text-slate-900 sticky left-0 bg-white">{entry.processTitle}</td>
                                <td className="px-2 py-2 border-t border-slate-100 text-slate-600">{entry.clientName || '—'}</td>
                                <td className="px-2 py-2 border-t border-slate-100">{entry.vacancies}</td>
                                <td className="px-2 py-2 border-t border-slate-100">
                                    <input
                                        type="checkbox"
                                        checked={entry.noMovement}
                                        disabled={!canEdit}
                                        onChange={event => onEntriesChange(entries.map(item => item.processId === entry.processId ? { ...item, noMovement: event.target.checked } : item))}
                                    />
                                </td>
                                {TEXT_COLUMNS.map((column, colIndex) => (
                                    <td key={column} className="px-1 py-1 border-t border-slate-100">
                                        <textarea
                                            readOnly={!canEdit}
                                            rows={column === 'positionsCovered' || column === 'interviewsThisWeek' ? 1 : 3}
                                            value={cellText(entry, column)}
                                            onMouseDown={event => {
                                                mouseSelecting.current = true;
                                                selectCell(rowIndex, colIndex, event.shiftKey);
                                            }}
                                            onFocus={() => {
                                                if (mouseSelecting.current) {
                                                    mouseSelecting.current = false;
                                                    return;
                                                }
                                                selectCell(rowIndex, colIndex, false);
                                            }}
                                            onChange={event => onEntriesChange(entries.map(item => item.processId === entry.processId ? applyCell(item, column, event.target.value) : item))}
                                            className={`w-full min-w-[140px] px-2 py-1 border rounded text-sm resize-y ${inRange(rowIndex, colIndex) ? 'border-primary-500 ring-1 ring-primary-300' : 'border-slate-200'} ${canEdit ? 'bg-white' : 'bg-slate-50'}`}
                                        />
                                    </td>
                                ))}
                                <td
                                    className="px-2 py-2 border-t border-slate-100"
                                    onMouseDown={() => selectCell(rowIndex, TEXT_COLUMNS.length - 1, false)}
                                >
                                    <EvidenceList
                                        items={entry.evidence || []}
                                        canEdit={canEdit}
                                        uploading={uploadingKey === entry.processId}
                                        onAdd={files => void uploadInto(files, entry.evidence || [], next => {
                                            onEntriesChange(entries.map(item => item.processId === entry.processId ? { ...item, evidence: next } : item));
                                        }, entry.processId)}
                                        onRemove={id => onEntriesChange(entries.map(item => item.processId === entry.processId ? { ...item, evidence: (item.evidence || []).filter(file => file.id !== id) } : item))}
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div
                className="overflow-x-auto rounded-xl border border-gray-200"
                onPaste={onWeekPaste}
                onCopy={onWeekCopy}
            >
                <table className="min-w-[720px] w-full text-sm border-collapse">
                    <thead className="bg-slate-50 text-left text-slate-600">
                        <tr>
                            <th className="px-2 py-2 font-medium border-b border-slate-200 w-64">Cierre de la semana</th>
                            <th className="px-2 py-2 font-medium border-b border-slate-200">Detalle</th>
                        </tr>
                    </thead>
                    <tbody>
                        {WEEK_ROWS.map((row, index) => (
                            <tr key={row.key}>
                                <td className="px-2 py-2 border-t border-slate-100 text-slate-700">{row.label}</td>
                                <td className="px-1 py-1 border-t border-slate-100">
                                    <textarea
                                        readOnly={!canEdit}
                                        rows={row.key === 'interviewGoal' || row.key === 'interviewsDone' ? 1 : 2}
                                        value={week[row.key]}
                                        onFocus={() => setWeekFocus(index)}
                                        onChange={event => onWeekChange({ [row.key]: event.target.value })}
                                        className={`w-full px-2 py-1 border rounded text-sm resize-y ${weekFocus === index ? 'border-primary-500 ring-1 ring-primary-300' : 'border-slate-200'} ${canEdit ? 'bg-white' : 'bg-slate-50'}`}
                                    />
                                    {row.key === 'interviewsDone' && (
                                        <p className="px-2 text-xs text-slate-500">El calendario registra {calendarInterviews} esta semana.</p>
                                    )}
                                </td>
                            </tr>
                        ))}
                        <tr>
                            <td className="px-2 py-2 border-t border-slate-100 text-slate-700">Sustento de la semana</td>
                            <td className="px-2 py-2 border-t border-slate-100">
                                <EvidenceList
                                    items={weeklyEvidence}
                                    canEdit={canEdit}
                                    uploading={uploadingKey === 'week'}
                                    onAdd={files => void uploadInto(files, weeklyEvidence, onWeeklyEvidenceChange, 'week')}
                                    onRemove={id => onWeeklyEvidenceChange(weeklyEvidence.filter(file => file.id !== id))}
                                />
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export type { WeekKey };
