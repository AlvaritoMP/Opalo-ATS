import { ColumnRowPaint, CustomColumn } from '../types';
import { findSelectOptionStyle } from './selectOptionStyle';

/** Rojo claro de alerta crítica para no considerar el registro. */
export const ROW_PAINT_ALERT_COLOR = '#FEE2E2';

function normalized(value: unknown): string {
    return String(value ?? '').trim().toLowerCase();
}

/** La tabla muestra la celda vacía como «-». Ese guion, y los equivalentes, no son un dato. */
function isBlankPaintText(value: string): boolean {
    const text = value.trim().toLowerCase();
    return text === '' || text === '-' || text === '—' || text === '–' || text === 'n/a' || text === 'na' || text === 's/d';
}

export function cellCountsAsRowPaintValue(column: CustomColumn, value: unknown): boolean {
    if (column.type === 'checkbox') {
        return value === true || value === 'true' || value === '1' || value === 1;
    }
    if (value === undefined || value === null || value === false) return false;
    if (typeof value === 'string') return !isBlankPaintText(value);
    return true;
}

export function resolveColumnRowPaintColor(column: CustomColumn, value: unknown): string | undefined {
    const paint: ColumnRowPaint | undefined = column.rowPaint;
    if (!paint) return undefined;

    if (paint.mode === 'any') {
        if (!cellCountsAsRowPaintValue(column, value)) return undefined;
        return paint.color?.trim() || ROW_PAINT_ALERT_COLOR;
    }

    const raw = String(value ?? '').trim();
    if (isBlankPaintText(raw)) return undefined;
    const listed = paint.values || [];
    const match = listed.find(item => normalized(item) === normalized(raw));
    if (!match) return undefined;
    return findSelectOptionStyle(column, match)?.bgColor || paint.color?.trim() || ROW_PAINT_ALERT_COLOR;
}

/** La alerta de «cualquier valor» gana sobre un color de una opción concreta. */
export function resolveCandidateRowPaintColor(
    columns: CustomColumn[],
    getValue: (columnId: string) => unknown
): string | undefined {
    let specific: string | undefined;
    for (const column of columns) {
        if (!column.rowPaint) continue;
        const color = resolveColumnRowPaintColor(column, getValue(column.id));
        if (!color) continue;
        if (column.rowPaint.mode === 'any') return color;
        if (!specific) specific = color;
    }
    return specific;
}
