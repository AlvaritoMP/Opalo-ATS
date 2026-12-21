import type { Process, User } from '../types';
import type { UserActivityEvent } from './api/userActivity';
import { SESSION_INACTIVITY_MS } from './sessionActivity';
import { isProcessOperational } from './processStatus';
import { filterProcessesForUser } from './demoProcessAccess';

export const WORK_CONTROL_TIMEZONE = 'America/Lima';
export const WORK_CONTROL_HEARTBEAT_MS = 10 * 60 * 1000;
export const WORK_CONTROL_MIN_SESSION_MS = 60 * 1000;
/** Primera semana cuyo informe debe estar enviado antes del lunes siguiente. */
export const WORK_CONTROL_FIRST_OBLIGATED_WEEK = '2026-12-21';
export const WORK_CONTROL_LOCK_EVENT = 'opalo-work-control-lock-refresh';

export type WorkControlReportStatus = 'draft' | 'submitted' | 'reviewed';

export interface WorkControlEvidence {
    id: string;
    name: string;
    mime: string;
    url: string;
    uploadedAt: string;
}

export interface WorkControlProcessEntry {
    processId: string;
    processTitle: string;
    clientName: string;
    vacancies: number;
    status: string;
    noMovement: boolean;
    progress: string;
    plan: string;
    finalistsPresentationDate: string;
    clientCoordination: string;
    positionsCovered: number;
    interviewsThisWeek: number;
    evidence: WorkControlEvidence[];
}

export interface WorkControlDayConnection {
    date: string;
    firstAt?: string;
    lastAt?: string;
    connectedMinutes: number;
    actionCount: number;
}

export interface WorkControlMonitoringSnapshot {
    days: WorkControlDayConnection[];
    totalConnectedMinutes: number;
    totalActions: number;
    interviewsInCalendar: number;
    capturedAt: string;
    weeklyEvidence?: WorkControlEvidence[];
}

export interface WorkControlDailyPulse {
    id: string;
    userId: string;
    userName: string;
    pulseDate: string;
    processIds: string[];
    processTitles: string[];
    note?: string;
    createdAt: string;
    updatedAt: string;
}

export interface WorkControlWeeklyReport {
    id: string;
    userId: string;
    userName: string;
    weekStart: string;
    weekEnd: string;
    status: WorkControlReportStatus;
    interviewGoal?: number;
    interviewsDone?: number;
    previousGoal?: number;
    previousCompliance?: string;
    nextWeekPlan?: string;
    weeklySummary?: string;
    processEntries: WorkControlProcessEntry[];
    monitoringSnapshot: WorkControlMonitoringSnapshot;
    weeklyEvidence: WorkControlEvidence[];
    submittedAt?: string;
    reviewedAt?: string;
    reviewedBy?: string;
    reviewedByName?: string;
    reviewNote?: string;
    createdAt: string;
    updatedAt: string;
}

export function limaDateKey(value: Date | string | number = new Date()): string {
    const date = value instanceof Date ? value : new Date(value);
    return date.toLocaleDateString('en-CA', { timeZone: WORK_CONTROL_TIMEZONE });
}

export function limaWeekday(dateKey: string): number {
    const noon = new Date(`${dateKey}T12:00:00-05:00`);
    return noon.getUTCDay();
}

export function addLimaDays(dateKey: string, days: number): string {
    const noon = new Date(`${dateKey}T12:00:00-05:00`);
    noon.setUTCDate(noon.getUTCDate() + days);
    return limaDateKey(noon);
}

export function startOfLimaWeek(dateKey = limaDateKey()): string {
    const weekday = limaWeekday(dateKey);
    const diff = weekday === 0 ? -6 : 1 - weekday;
    return addLimaDays(dateKey, diff);
}

export function previousLimaWeekStart(dateKey = limaDateKey()): string {
    return addLimaDays(startOfLimaWeek(dateKey), -7);
}

/** Semana cuyo informe ya venció: la anterior, desde el lunes 00:00 de Lima. */
export function dueWeeklyReportWeekStart(dateKey = limaDateKey()): string | null {
    const previous = previousLimaWeekStart(dateKey);
    if (previous < WORK_CONTROL_FIRST_OBLIGATED_WEEK) return null;
    return previous;
}

export function isWeeklyReportComplete(report: { status?: string } | null | undefined): boolean {
    return report?.status === 'submitted' || report?.status === 'reviewed';
}

export function shouldLockForMissingWeeklyReport(user: User | null | undefined): boolean {
    if (!user || user.role === 'admin') return false;
    return user.requiresWorkControl === true;
}

export function notifyWorkControlLockRefresh(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new Event(WORK_CONTROL_LOCK_EVENT));
}

export function endOfLimaWeek(weekStart: string): string {
    return addLimaDays(weekStart, 6);
}

export function limaDayStartIso(dateKey: string): string {
    return `${dateKey}T00:00:00-05:00`;
}

export function limaDayEndIso(dateKey: string): string {
    return `${dateKey}T23:59:59.999-05:00`;
}

export function weekDateKeys(weekStart: string): string[] {
    return Array.from({ length: 7 }, (_, index) => addLimaDays(weekStart, index));
}

export function formatLimaDateLabel(dateKey: string): string {
    return new Date(`${dateKey}T12:00:00-05:00`).toLocaleDateString('es-PE', {
        timeZone: WORK_CONTROL_TIMEZONE,
        weekday: 'short',
        day: '2-digit',
        month: 'short',
    });
}

export function formatWeekLabel(weekStart: string): string {
    const weekEnd = endOfLimaWeek(weekStart);
    const start = new Date(`${weekStart}T12:00:00-05:00`).toLocaleDateString('es-PE', {
        timeZone: WORK_CONTROL_TIMEZONE,
        day: '2-digit',
        month: 'short',
    });
    const end = new Date(`${weekEnd}T12:00:00-05:00`).toLocaleDateString('es-PE', {
        timeZone: WORK_CONTROL_TIMEZONE,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
    return `${start} – ${end}`;
}

export function formatConnectedMinutes(minutes: number): string {
    const safe = Math.max(0, Math.round(minutes));
    const hours = Math.floor(safe / 60);
    const rest = safe % 60;
    if (hours === 0) return `${rest} min`;
    if (rest === 0) return `${hours} h`;
    return `${hours} h ${rest} min`;
}

export function canAccessWorkControl(user: User | null | undefined): boolean {
    if (!user) return false;
    return user.role === 'admin' || user.requiresWorkControl === true;
}

export function isWorkControlSubject(user: User | null | undefined): boolean {
    return Boolean(user?.requiresWorkControl);
}

export function processesForWorkControl(user: User, processes: Process[]): Process[] {
    return filterProcessesForUser(user, processes)
        .filter(process => isProcessOperational(process.status))
        .sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

export function emptyProcessEntry(process: Process, clientName: string): WorkControlProcessEntry {
    return {
        processId: process.id,
        processTitle: process.title,
        clientName,
        vacancies: process.vacancies || 0,
        status: process.status,
        noMovement: false,
        progress: '',
        plan: '',
        finalistsPresentationDate: '',
        clientCoordination: '',
        positionsCovered: process.hiredCandidateIds?.length || 0,
        interviewsThisWeek: 0,
        evidence: [],
    };
}

export function mergeProcessEntries(
    processes: Process[],
    clientNameById: Record<string, string>,
    existing: WorkControlProcessEntry[] | undefined,
    interviewsByProcess: Record<string, number>,
): WorkControlProcessEntry[] {
    const previous = new Map((existing || []).map(entry => [entry.processId, entry]));
    return processes.map(process => {
        const saved = previous.get(process.id);
        const clientName = process.clientId ? (clientNameById[process.clientId] || process.client?.razonSocial || '') : (process.client?.razonSocial || '');
        const base = emptyProcessEntry(process, clientName);
        return {
            ...base,
            ...saved,
            processTitle: process.title,
            clientName: saved?.clientName || clientName,
            vacancies: process.vacancies || 0,
            status: process.status,
            interviewsThisWeek: saved?.interviewsThisWeek ?? interviewsByProcess[process.id] ?? 0,
            positionsCovered: saved?.positionsCovered ?? (process.hiredCandidateIds?.length || 0),
            evidence: Array.isArray(saved?.evidence) ? saved.evidence : [],
        };
    });
}

function eventTime(event: UserActivityEvent): number {
    return new Date(event.createdAt).getTime();
}

export function isHeartbeatEvent(event: Pick<UserActivityEvent, 'action'>): boolean {
    return event.action === 'heartbeat';
}

export function computeDayConnection(
    events: UserActivityEvent[],
    dateKey: string,
    now = Date.now(),
): WorkControlDayConnection {
    const dayEvents = events
        .filter(event => limaDateKey(event.createdAt) === dateKey)
        .sort((a, b) => eventTime(a) - eventTime(b));

    if (dayEvents.length === 0) {
        return { date: dateKey, connectedMinutes: 0, actionCount: 0 };
    }

    const clusters: UserActivityEvent[][] = [];
    for (const event of dayEvents) {
        const current = clusters[clusters.length - 1];
        if (!current) {
            clusters.push([event]);
            continue;
        }
        const last = current[current.length - 1];
        if (eventTime(event) - eventTime(last) > SESSION_INACTIVITY_MS) {
            clusters.push([event]);
        } else {
            current.push(event);
        }
    }

    let connectedMs = 0;
    const today = limaDateKey(now);
    for (const cluster of clusters) {
        const start = eventTime(cluster[0]);
        let end = eventTime(cluster[cluster.length - 1]);
        const lastAction = cluster[cluster.length - 1].action;
        const closed = lastAction === 'logout' || lastAction === 'session_timeout';
        if (!closed && dateKey === today && now - end <= SESSION_INACTIVITY_MS) {
            end = now;
        }
        connectedMs += Math.max(end - start, WORK_CONTROL_MIN_SESSION_MS);
    }

    return {
        date: dateKey,
        firstAt: dayEvents[0].createdAt,
        lastAt: dayEvents[dayEvents.length - 1].createdAt,
        connectedMinutes: Math.round(connectedMs / 60000),
        actionCount: dayEvents.filter(event => !isHeartbeatEvent(event)).length,
    };
}

export function computeWeekMonitoring(
    events: UserActivityEvent[],
    weekStart: string,
    interviewsInCalendar: number,
    now = Date.now(),
): WorkControlMonitoringSnapshot {
    const days = weekDateKeys(weekStart).map(dateKey => computeDayConnection(events, dateKey, now));
    return {
        days,
        totalConnectedMinutes: days.reduce((sum, day) => sum + day.connectedMinutes, 0),
        totalActions: days.reduce((sum, day) => sum + day.actionCount, 0),
        interviewsInCalendar,
        capturedAt: new Date(now).toISOString(),
        weeklyEvidence: [],
    };
}

export function emptyMonitoringSnapshot(weekStart: string): WorkControlMonitoringSnapshot {
    return {
        days: weekDateKeys(weekStart).map(date => ({ date, connectedMinutes: 0, actionCount: 0 })),
        totalConnectedMinutes: 0,
        totalActions: 0,
        interviewsInCalendar: 0,
        capturedAt: new Date().toISOString(),
    };
}

export function validateWeeklyReport(report: {
    processEntries: WorkControlProcessEntry[];
    interviewGoal?: number;
    interviewsDone?: number;
    previousGoal?: number;
    previousCompliance?: string;
    nextWeekPlan?: string;
}): string | null {
    if (!report.processEntries.length) {
        return 'No hay procesos vigentes para informar. Revise con su administrador qué procesos tiene a cargo.';
    }
    for (const entry of report.processEntries) {
        if (entry.noMovement) continue;
        if (!entry.progress.trim()) {
            return `Indique el avance de ${entry.processTitle}, o marque que no hubo movimiento.`;
        }
        if (!entry.plan.trim()) {
            return `Indique el plan de ${entry.processTitle}.`;
        }
        if (!entry.clientCoordination.trim()) {
            return `Indique las coordinaciones con el cliente de ${entry.processTitle}, o escriba que no hubo.`;
        }
    }
    if (report.interviewGoal == null || Number.isNaN(report.interviewGoal) || report.interviewGoal < 0) {
        return 'Indique la meta de entrevistas de esta semana.';
    }
    if (report.interviewsDone == null || Number.isNaN(report.interviewsDone) || report.interviewsDone < 0) {
        return 'Indique cuántas entrevistas se cumplieron esta semana.';
    }
    if (report.previousGoal != null && report.previousGoal > 0 && !report.previousCompliance?.trim()) {
        return 'Detalle el cumplimiento de la meta de entrevistas de la semana anterior.';
    }
    if (!report.nextWeekPlan?.trim()) {
        return 'Indique el plan para la siguiente semana.';
    }
    return null;
}
