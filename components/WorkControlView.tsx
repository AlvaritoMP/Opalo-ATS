import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CheckCircle2,
    ClipboardList,
    Clock,
    Eye,
    RefreshCw,
    Save,
    Send,
} from 'lucide-react';
import { useAppState } from '../App';
import { SectionHelpButton } from './AppHelpManual';
import { workControlApi } from '../lib/api/workControl';
import { userActivityApi, type UserActivityEvent } from '../lib/api/userActivity';
import { workPlanningApi } from '../lib/api/workPlanning';
import { clientsApi } from '../lib/api/clients';
import {
    canAccessWorkControl,
    computeDayConnection,
    computeWeekMonitoring,
    emptyMonitoringSnapshot,
    endOfLimaWeek,
    formatConnectedMinutes,
    formatLimaDateLabel,
    formatWeekLabel,
    notifyWorkControlLockRefresh,
    isHeartbeatEvent,
    isWorkControlSubject,
    limaDateKey,
    limaDayStartIso,
    mergeProcessEntries,
    processesForWorkControl,
    startOfLimaWeek,
    validateWeeklyReport,
    type WorkControlDailyPulse,
    type WorkControlMonitoringSnapshot,
    type WorkControlProcessEntry,
    type WorkControlWeeklyReport,
} from '../lib/workControl';
import { eventBelongsToUser, formatActivityDateTime, formatActivityTime, USER_ACTIVITY_CATEGORY_LABELS } from '../lib/userActivity';
import type { Process, User } from '../types';

type AdminTab = 'hoy' | 'informes' | 'historial';
type UserTab = 'semana' | 'historial';
type ReportFilter = 'draft' | 'submitted' | 'reviewed' | 'all';

function interviewsForUserWeek(
    events: { interviewerId: string; start: Date; candidateId: string }[],
    userId: string,
    weekStart: string,
    candidates: { id: string; processId: string }[],
): { total: number; byProcess: Record<string, number> } {
    const weekEnd = endOfLimaWeek(weekStart);
    const startMs = new Date(limaDayStartIso(weekStart)).getTime();
    const endMs = new Date(`${weekEnd}T23:59:59.999-05:00`).getTime();
    const byProcess: Record<string, number> = {};
    let total = 0;
    for (const event of events) {
        if (event.interviewerId !== userId) continue;
        const time = event.start instanceof Date ? event.start.getTime() : new Date(event.start).getTime();
        if (time < startMs || time > endMs) continue;
        total += 1;
        const processId = candidates.find(candidate => candidate.id === event.candidateId)?.processId;
        if (processId) byProcess[processId] = (byProcess[processId] || 0) + 1;
    }
    return { total, byProcess };
}

const StatusBadge: React.FC<{ status?: WorkControlWeeklyReport['status'] | 'missing' }> = ({ status }) => {
    if (status === 'reviewed') return <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-emerald-100 text-emerald-800">Revisado</span>;
    if (status === 'submitted') return <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800">Enviado</span>;
    if (status === 'draft') return <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-amber-100 text-amber-800">Borrador</span>;
    return <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-slate-100 text-slate-700">Pendiente</span>;
};

const MonitoringPanel: React.FC<{
    snapshot: WorkControlMonitoringSnapshot;
    events: UserActivityEvent[];
    pulses: WorkControlDailyPulse[];
}> = ({ snapshot, events, pulses }) => {
    const visibleEvents = events.filter(event => !isHeartbeatEvent(event));
    return (
        <div className="space-y-4">
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-4">
                <p className="text-sm font-semibold text-teal-900">Datos de seguimiento que el sistema ya tiene</p>
                <p className="text-sm text-teal-800 mt-1">
                    Esta persona ve el mismo registro. El tiempo de conexión y las actividades salen de ingresos, acciones y permanencia en el ATS. Úselos para cotejar el informe.
                </p>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-white rounded-lg border border-teal-100 p-3">
                        <p className="text-xs text-slate-500">Conexión de la semana</p>
                        <p className="text-lg font-semibold text-slate-900">{formatConnectedMinutes(snapshot.totalConnectedMinutes)}</p>
                    </div>
                    <div className="bg-white rounded-lg border border-teal-100 p-3">
                        <p className="text-xs text-slate-500">Actividades registradas</p>
                        <p className="text-lg font-semibold text-slate-900">{snapshot.totalActions}</p>
                    </div>
                    <div className="bg-white rounded-lg border border-teal-100 p-3">
                        <p className="text-xs text-slate-500">Entrevistas en calendario</p>
                        <p className="text-lg font-semibold text-slate-900">{snapshot.interviewsInCalendar}</p>
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100">
                    <h3 className="text-sm font-semibold text-gray-800">Tiempo de conexión por día</h3>
                </div>
                <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                        <thead className="bg-slate-50 text-left text-slate-600">
                            <tr>
                                <th className="px-3 py-2 font-medium">Día</th>
                                <th className="px-3 py-2 font-medium">Primera conexión</th>
                                <th className="px-3 py-2 font-medium">Última actividad</th>
                                <th className="px-3 py-2 font-medium">Tiempo</th>
                                <th className="px-3 py-2 font-medium">Actividades</th>
                                <th className="px-3 py-2 font-medium">Pulso diario</th>
                            </tr>
                        </thead>
                        <tbody>
                            {snapshot.days.map(day => {
                                const pulse = pulses.find(item => item.pulseDate === day.date);
                                return (
                                    <tr key={day.date} className="border-t border-slate-100">
                                        <td className="px-3 py-2 text-slate-800">{formatLimaDateLabel(day.date)}</td>
                                        <td className="px-3 py-2">{day.firstAt ? formatActivityTime(day.firstAt) : '—'}</td>
                                        <td className="px-3 py-2">{day.lastAt ? formatActivityTime(day.lastAt) : '—'}</td>
                                        <td className="px-3 py-2">{formatConnectedMinutes(day.connectedMinutes)}</td>
                                        <td className="px-3 py-2">{day.actionCount}</td>
                                        <td className="px-3 py-2">{pulse ? 'Registrado' : 'Sin pulso'}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100">
                    <h3 className="text-sm font-semibold text-gray-800">Historial de actividades de la semana</h3>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {visibleEvents.length === 0 ? (
                        <p className="px-4 py-6 text-sm text-slate-500">No hay actividades registradas en esta semana.</p>
                    ) : visibleEvents.slice(0, 80).map(event => (
                        <div key={event.id} className="px-4 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                            <div>
                                <p className="text-sm text-slate-800">{event.summary}</p>
                                <p className="text-xs text-slate-500">{USER_ACTIVITY_CATEGORY_LABELS[event.category]}</p>
                            </div>
                            <p className="text-xs text-slate-500 whitespace-nowrap">{formatActivityDateTime(event.createdAt)}</p>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export const WorkControlView: React.FC = () => {
    const { state, actions, getLabel } = useAppState();
    const currentUser = state.currentUser;
    const isAdmin = currentUser?.role === 'admin';
    const isSubject = isWorkControlSubject(currentUser);

    const [available, setAvailable] = useState(true);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [adminTab, setAdminTab] = useState<AdminTab>('hoy');
    const [userTab, setUserTab] = useState<UserTab>('semana');
    const [reportFilter, setReportFilter] = useState<ReportFilter>('draft');
    const [weekStart, setWeekStart] = useState(() => startOfLimaWeek());
    const [selectedUserId, setSelectedUserId] = useState<string>('');
    const [reports, setReports] = useState<WorkControlWeeklyReport[]>([]);
    const [pulses, setPulses] = useState<WorkControlDailyPulse[]>([]);
    const [events, setEvents] = useState<UserActivityEvent[]>([]);
    const [clientNames, setClientNames] = useState<Record<string, string>>({});
    const [assignedProcessIds, setAssignedProcessIds] = useState<string[]>([]);
    const [reviewNote, setReviewNote] = useState('');
    const [todayEvents, setTodayEvents] = useState<UserActivityEvent[]>([]);

    const [pulseProcessIds, setPulseProcessIds] = useState<string[]>([]);
    const [pulseNote, setPulseNote] = useState('');
    const [processEntries, setProcessEntries] = useState<WorkControlProcessEntry[]>([]);
    const [interviewGoal, setInterviewGoal] = useState('');
    const [interviewsDone, setInterviewsDone] = useState('');
    const [previousCompliance, setPreviousCompliance] = useState('');
    const [nextWeekPlan, setNextWeekPlan] = useState('');
    const [weeklySummary, setWeeklySummary] = useState('');

    const controlledUsers = useMemo(
        () => state.users.filter(user => user.requiresWorkControl).sort((a, b) => a.name.localeCompare(b.name, 'es')),
        [state.users],
    );

    const subjectUser: User | null = useMemo(() => {
        if (isAdmin) {
            return controlledUsers.find(user => user.id === selectedUserId) || controlledUsers[0] || null;
        }
        return currentUser;
    }, [isAdmin, controlledUsers, selectedUserId, currentUser]);

    const weekEnd = endOfLimaWeek(weekStart);
    const todayKey = limaDateKey();
    const currentReport = reports.find(report => report.userId === subjectUser?.id && report.weekStart === weekStart) || null;
    const previousReport = reports.find(report => report.userId === subjectUser?.id && report.weekStart === addWeek(weekStart, -1)) || null;
    const visibleReports = reports.filter(report => reportFilter === 'all' || report.status === reportFilter);
    const draftCount = reports.filter(report => report.status === 'draft').length;
    const locked = Boolean(currentReport && currentReport.status !== 'draft' && !isAdmin);
    const canEditForm = Boolean(subjectUser && isSubject && currentUser?.id === subjectUser.id && !locked);

    const load = useCallback(async () => {
        if (!currentUser || !canAccessWorkControl(currentUser)) return;
        setLoading(true);
        setError(null);
        try {
            const ok = await workControlApi.isAvailable();
            setAvailable(ok);
            if (!ok) {
                setReports([]);
                setPulses([]);
                return;
            }
            const [reportRows, pulseRows, clients] = await Promise.all([
                workControlApi.listReports(isAdmin ? {} : { userId: currentUser.id }),
                workControlApi.listPulses({
                    userId: isAdmin ? undefined : currentUser.id,
                    fromDate: addWeek(weekStart, -1),
                    toDate: weekEnd,
                }),
                clientsApi.getAll().catch(() => []),
            ]);
            setReports(reportRows);
            setPulses(pulseRows);
            if (isAdmin) {
                const todayRows = await userActivityApi.getSince(limaDayStartIso(limaDateKey()));
                setTodayEvents(todayRows);
            }
            const names: Record<string, string> = {};
            for (const client of clients) names[client.id] = client.razonSocial;
            setClientNames(names);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'No se pudo cargar el control de gestión.');
        } finally {
            setLoading(false);
        }
    }, [currentUser, isAdmin, weekStart, weekEnd]);

    useEffect(() => {
        void load();
    }, [load]);

    useEffect(() => {
        if (state.workControlLocked && state.workControlDueWeekStart) {
            setWeekStart(state.workControlDueWeekStart);
            setUserTab('semana');
        }
    }, [state.workControlLocked, state.workControlDueWeekStart]);

    useEffect(() => {
        if (isAdmin && !selectedUserId && controlledUsers[0]) {
            setSelectedUserId(controlledUsers[0].id);
        }
    }, [isAdmin, selectedUserId, controlledUsers]);

    useEffect(() => {
        if (!subjectUser) {
            setEvents([]);
            return;
        }
        let cancelled = false;
        void userActivityApi.getForUser({
            userId: subjectUser.id,
            userName: subjectUser.name,
            sinceIso: limaDayStartIso(addWeek(weekStart, -1)),
        }).then(rows => {
            if (!cancelled) setEvents(rows);
        }).catch(() => {
            if (!cancelled) setEvents([]);
        });
        void workPlanningApi.list().then(result => {
            if (cancelled) return;
            const ids = result.items
                .filter(item => item.userIds.includes(subjectUser.id))
                .filter(item => item.startsAt.slice(0, 10) <= weekEnd && item.endsAt.slice(0, 10) >= weekStart)
                .map(item => item.processId)
                .filter(Boolean);
            setAssignedProcessIds([...new Set(ids)]);
        }).catch(() => {
            if (!cancelled) setAssignedProcessIds([]);
        });
        return () => {
            cancelled = true;
        };
    }, [subjectUser, weekStart, weekEnd]);

    const subjectProcesses = useMemo(() => {
        if (!subjectUser) return [] as Process[];
        const visible = processesForWorkControl(subjectUser, state.processes);
        if (assignedProcessIds.length === 0) return visible;
        const assigned = visible.filter(process => assignedProcessIds.includes(process.id));
        return assigned.length > 0 ? assigned : visible;
    }, [subjectUser, state.processes, assignedProcessIds]);

    const interviewStats = useMemo(() => {
        if (!subjectUser) return { total: 0, byProcess: {} as Record<string, number> };
        return interviewsForUserWeek(state.interviewEvents, subjectUser.id, weekStart, state.candidates);
    }, [state.interviewEvents, state.candidates, subjectUser, weekStart]);

    const liveSnapshot = useMemo(
        () => computeWeekMonitoring(events, weekStart, interviewStats.total),
        [events, weekStart, interviewStats.total],
    );

    const displaySnapshot = currentReport && currentReport.status !== 'draft'
        ? currentReport.monitoringSnapshot
        : liveSnapshot;

    useEffect(() => {
        if (!subjectUser) return;
        const merged = mergeProcessEntries(
            subjectProcesses,
            clientNames,
            currentReport?.processEntries,
            interviewStats.byProcess,
        );
        setProcessEntries(currentReport?.status !== 'draft' && currentReport ? currentReport.processEntries : merged);
        setInterviewGoal(currentReport?.interviewGoal != null ? String(currentReport.interviewGoal) : '');
        setInterviewsDone(
            currentReport?.interviewsDone != null
                ? String(currentReport.interviewsDone)
                : String(interviewStats.total || 0),
        );
        setPreviousCompliance(currentReport?.previousCompliance || '');
        setNextWeekPlan(currentReport?.nextWeekPlan || '');
        setWeeklySummary(currentReport?.weeklySummary || '');
        const todayPulse = pulses.find(pulse => pulse.userId === subjectUser.id && pulse.pulseDate === todayKey);
        setPulseProcessIds(todayPulse?.processIds || []);
        setPulseNote(todayPulse?.note || '');
        setReviewNote(currentReport?.reviewNote || '');
    }, [subjectUser, subjectProcesses, clientNames, currentReport, interviewStats, pulses, todayKey]);

    const updateEntry = (processId: string, patch: Partial<WorkControlProcessEntry>) => {
        setProcessEntries(prev => prev.map(entry => entry.processId === processId ? { ...entry, ...patch } : entry));
    };

    const savePulse = async () => {
        if (!currentUser || !isSubject) return;
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const titles = subjectProcesses.filter(process => pulseProcessIds.includes(process.id)).map(process => process.title);
            await workControlApi.upsertPulse({
                userId: currentUser.id,
                userName: currentUser.name,
                pulseDate: todayKey,
                processIds: pulseProcessIds,
                processTitles: titles,
                note: pulseNote,
            });
            setNotice('Pulso diario guardado.');
            await load();
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'No se pudo guardar el pulso diario.');
        } finally {
            setSaving(false);
        }
    };

    const saveReport = async (submit: boolean) => {
        if (!currentUser || !subjectUser || currentUser.id !== subjectUser.id) return;
        const payload = {
            processEntries,
            interviewGoal: interviewGoal === '' ? undefined : Number(interviewGoal),
            interviewsDone: interviewsDone === '' ? undefined : Number(interviewsDone),
            previousGoal: previousReport?.interviewGoal,
            previousCompliance,
            nextWeekPlan,
        };
        if (submit) {
            const problem = validateWeeklyReport(payload);
            if (problem) {
                setError(problem);
                return;
            }
        }
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            await workControlApi.saveReport({
                userId: currentUser.id,
                userName: currentUser.name,
                weekStart,
                weekEnd,
                status: submit ? 'submitted' : 'draft',
                interviewGoal: payload.interviewGoal,
                interviewsDone: payload.interviewsDone,
                previousGoal: previousReport?.interviewGoal,
                previousCompliance,
                nextWeekPlan,
                weeklySummary,
                processEntries,
                monitoringSnapshot: liveSnapshot,
                submittedAt: submit ? new Date().toISOString() : null,
            });
            setNotice(submit ? 'Informe semanal enviado y almacenado.' : 'Borrador guardado.');
            await load();
            if (submit) {
                notifyWorkControlLockRefresh();
                await actions.refreshWorkControlLock();
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'No se pudo guardar el informe.');
        } finally {
            setSaving(false);
        }
    };

    const reviewCurrent = async () => {
        if (!currentUser || !currentReport) return;
        setSaving(true);
        setError(null);
        try {
            await workControlApi.reviewReport({
                id: currentReport.id,
                reviewedBy: currentUser.id,
                reviewedByName: currentUser.name,
                reviewNote,
            });
            setNotice('Informe marcado como revisado.');
            await load();
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'No se pudo revisar el informe.');
        } finally {
            setSaving(false);
        }
    };

    const reopenCurrent = async () => {
        if (!currentReport) return;
        setSaving(true);
        setError(null);
        try {
            await workControlApi.reopenReport(currentReport.id);
            setNotice('El informe volvió a borrador para que la persona lo corrija.');
            await load();
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'No se pudo reabrir el informe.');
        } finally {
            setSaving(false);
        }
    };

    if (!currentUser || !canAccessWorkControl(currentUser)) {
        return (
            <div className="p-8">
                <p className="text-sm text-gray-600">Esta sección es para administración y para usuarios con control de gestión reforzado.</p>
            </div>
        );
    }

    const todaySnapshot = computeWeekMonitoring(events, startOfLimaWeek(todayKey), 0).days.find(day => day.date === todayKey);

    return (
        <div className="p-4 md:p-8 h-full flex flex-col overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <div>
                    <div className="flex items-center gap-3">
                        <h1 className="text-2xl md:text-3xl font-bold text-gray-800">{getLabel('sidebar_work_control', 'Control de gestión')}</h1>
                        <SectionHelpButton sectionId="control-gestion" />
                    </div>
                    <p className="text-sm text-gray-500 mt-1">
                        Informe semanal prediseñado, pulso diario y registro de conexión. Los reportes quedan almacenados para consulta.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void load()}
                    className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 self-start"
                >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    Actualizar
                </button>
            </div>

            {!available && (
                <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    Ejecute MIGRATION_ADD_WORK_CONTROL.sql en Supabase para habilitar esta sección.
                </div>
            )}
            {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
            {notice && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
            {state.workControlLocked && state.workControlDueWeekStart && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                    Puede seguir usando el ATS solo para terminar el informe semanal de {formatWeekLabel(state.workControlDueWeekStart)}.
                    Cuando lo envíe, volverá a tener acceso a procesos y al resto de pantallas.
                </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                {isAdmin && (
                    <div className="flex flex-wrap gap-2">
                        {([
                            ['hoy', 'Control diario'],
                            ['informes', 'Informe semanal'],
                            ['historial', draftCount > 0 ? `Informes (${draftCount} en construcción)` : 'Informes'],
                        ] as [AdminTab, string][]).map(([id, label]) => (
                            <button
                                key={id}
                                type="button"
                                onClick={() => setAdminTab(id)}
                                className={`px-3 py-1.5 text-sm rounded-lg border ${adminTab === id ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300'}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                )}

                {!isAdmin && !state.workControlLocked && (
                    <div className="flex flex-wrap gap-2">
                        {([
                            ['semana', 'Mi semana'],
                            ['historial', 'Mis informes'],
                        ] as [UserTab, string][]).map(([id, label]) => (
                            <button
                                key={id}
                                type="button"
                                onClick={() => setUserTab(id)}
                                className={`px-3 py-1.5 text-sm rounded-lg border ${userTab === id ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300'}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                )}

                {isAdmin && adminTab === 'hoy' && (
                    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                        <div className="px-4 py-3 border-b border-gray-100">
                            <h2 className="text-sm font-semibold text-gray-800">Control diario de hoy, {formatLimaDateLabel(todayKey)}</h2>
                            <p className="text-xs text-gray-500 mt-1">El pulso diario toma uno o dos minutos. El tiempo de conexión se calcula solo.</p>
                        </div>
                        {controlledUsers.length === 0 ? (
                            <p className="px-4 py-6 text-sm text-gray-500">Marque en Usuarios a quien requiere control reforzado, por ejemplo trabajo remoto.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 text-left text-slate-600">
                                        <tr>
                                            <th className="px-3 py-2 font-medium">Usuario</th>
                                            <th className="px-3 py-2 font-medium">Conexión de hoy</th>
                                            <th className="px-3 py-2 font-medium">Actividades</th>
                                            <th className="px-3 py-2 font-medium">Pulso de hoy</th>
                                            <th className="px-3 py-2 font-medium">Informe de la semana</th>
                                            <th className="px-3 py-2 font-medium">Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {controlledUsers.map(user => {
                                            const pulse = pulses.find(item => item.userId === user.id && item.pulseDate === todayKey);
                                            const report = reports.find(item => item.userId === user.id && item.weekStart === startOfLimaWeek(todayKey));
                                            const day = computeDayConnection(
                                                todayEvents.filter(event => eventBelongsToUser(event, user)),
                                                todayKey,
                                            );
                                            return (
                                                <tr key={user.id} className="border-t border-slate-100">
                                                    <td className="px-3 py-2 font-medium text-slate-800">{user.name}</td>
                                                    <td className="px-3 py-2">{formatConnectedMinutes(day.connectedMinutes)}</td>
                                                    <td className="px-3 py-2">{day.actionCount}</td>
                                                    <td className="px-3 py-2">{pulse ? (pulse.note || 'Registrado') : 'Pendiente'}</td>
                                                    <td className="px-3 py-2"><StatusBadge status={report?.status || 'missing'} /></td>
                                                    <td className="px-3 py-2">
                                                        <button
                                                            type="button"
                                                            className="text-primary-700 text-sm font-medium"
                                                            onClick={() => {
                                                                setSelectedUserId(user.id);
                                                                setWeekStart(startOfLimaWeek(todayKey));
                                                                setAdminTab('informes');
                                                            }}
                                                        >
                                                            {report?.status === 'draft' ? 'Ver borrador' : 'Ver seguimiento'}
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {((isAdmin && adminTab === 'informes') || (!isAdmin && userTab === 'semana')) && (
                    <>
                        <div className="flex flex-col md:flex-row gap-3 md:items-end">
                            {isAdmin && (
                                <label className="text-sm text-gray-700">
                                    Usuario
                                    <select
                                        value={subjectUser?.id || ''}
                                        onChange={event => setSelectedUserId(event.target.value)}
                                        className="mt-1 block w-full md:w-64 px-3 py-2 border border-gray-300 rounded-lg"
                                    >
                                        {controlledUsers.map(user => (
                                            <option key={user.id} value={user.id}>{user.name}</option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            <label className="text-sm text-gray-700">
                                Semana
                                <input
                                    type="date"
                                    value={weekStart}
                                    disabled={state.workControlLocked}
                                    onChange={event => setWeekStart(startOfLimaWeek(event.target.value))}
                                    className="mt-1 block px-3 py-2 border border-gray-300 rounded-lg"
                                />
                            </label>
                            <div className="text-sm text-gray-600 pb-2">
                                {formatWeekLabel(weekStart)} · <StatusBadge status={currentReport?.status || 'missing'} />
                            </div>
                        </div>
                        {isAdmin && currentReport?.status === 'draft' && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                                Este informe está en construcción. La persona ya guardó un borrador
                                {currentReport.updatedAt ? ` el ${formatActivityDateTime(currentReport.updatedAt)}` : ''},
                                pero todavía no lo ha enviado. Puede leer lo que lleva escrito.
                            </div>
                        )}
                        {isAdmin && !currentReport && subjectUser && (
                            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                                {subjectUser.name} todavía no ha empezado el informe de esta semana.
                            </div>
                        )}

                        {!subjectUser ? (
                            <p className="text-sm text-gray-500">No hay usuarios con control reforzado.</p>
                        ) : (
                            <>
                                {isSubject && currentUser.id === subjectUser.id && !state.workControlLocked && (
                                    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                                        <div className="flex items-center gap-2">
                                            <Clock className="w-4 h-4 text-gray-600" />
                                            <h2 className="text-sm font-semibold text-gray-800">Pulso diario de hoy</h2>
                                        </div>
                                        <p className="text-sm text-gray-600">
                                            Marque los procesos en los que trabajó hoy y deje una línea. El sistema ya registra su conexión y sus actividades.
                                        </p>
                                        {todaySnapshot && (
                                            <p className="text-xs text-slate-500">
                                                Hoy: {formatConnectedMinutes(todaySnapshot.connectedMinutes)} de conexión y {todaySnapshot.actionCount} actividades.
                                            </p>
                                        )}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                            {subjectProcesses.map(process => (
                                                <label key={process.id} className="flex items-center gap-2 text-sm text-gray-700">
                                                    <input
                                                        type="checkbox"
                                                        checked={pulseProcessIds.includes(process.id)}
                                                        onChange={event => {
                                                            setPulseProcessIds(prev => event.target.checked
                                                                ? [...prev, process.id]
                                                                : prev.filter(id => id !== process.id));
                                                        }}
                                                    />
                                                    {process.title}
                                                </label>
                                            ))}
                                        </div>
                                        <textarea
                                            value={pulseNote}
                                            onChange={event => setPulseNote(event.target.value)}
                                            rows={2}
                                            placeholder="Qué avancé hoy, en una o dos líneas."
                                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                                        />
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => void savePulse()}
                                            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-white bg-primary-600 rounded-lg hover:bg-primary-700 disabled:opacity-60"
                                        >
                                            <Save className="w-4 h-4" />
                                            Guardar pulso de hoy
                                        </button>
                                    </div>
                                )}

                                <MonitoringPanel
                                    snapshot={displaySnapshot.days?.length ? displaySnapshot : emptyMonitoringSnapshot(weekStart)}
                                    events={events.filter(event => limaDateKey(event.createdAt) >= weekStart && limaDateKey(event.createdAt) <= weekEnd)}
                                    pulses={pulses.filter(pulse => pulse.userId === subjectUser.id)}
                                />

                                <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
                                    <div className="flex items-center gap-2">
                                        <ClipboardList className="w-4 h-4 text-gray-600" />
                                        <h2 className="text-sm font-semibold text-gray-800">Informe semanal prediseñado</h2>
                                    </div>
                                    <p className="text-sm text-gray-600">
                                        Complete un bloque por cada proceso vigente. El sistema ya cargó vacantes, entrevistas del calendario y posiciones cubiertas.
                                    </p>

                                    {processEntries.map(entry => (
                                        <div key={entry.processId} className="rounded-lg border border-slate-200 p-3 space-y-2">
                                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                                <div>
                                                    <p className="text-sm font-semibold text-slate-900">{entry.processTitle}</p>
                                                    <p className="text-xs text-slate-500">
                                                        {entry.clientName || 'Sin cliente'} · {entry.vacancies} vacante{entry.vacancies === 1 ? '' : 's'} · cubiertas {entry.positionsCovered}
                                                    </p>
                                                </div>
                                                <label className="flex items-center gap-2 text-xs text-slate-600">
                                                    <input
                                                        type="checkbox"
                                                        disabled={!canEditForm}
                                                        checked={entry.noMovement}
                                                        onChange={event => updateEntry(entry.processId, { noMovement: event.target.checked })}
                                                    />
                                                    Sin movimiento esta semana
                                                </label>
                                            </div>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                <label className="text-xs text-slate-600">
                                                    Avance logrado
                                                    <textarea
                                                        disabled={!canEditForm || entry.noMovement}
                                                        value={entry.progress}
                                                        onChange={event => updateEntry(entry.processId, { progress: event.target.value })}
                                                        rows={2}
                                                        className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                                    />
                                                </label>
                                                <label className="text-xs text-slate-600">
                                                    Plan del proceso
                                                    <textarea
                                                        disabled={!canEditForm || entry.noMovement}
                                                        value={entry.plan}
                                                        onChange={event => updateEntry(entry.processId, { plan: event.target.value })}
                                                        rows={2}
                                                        className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                                    />
                                                </label>
                                                <label className="text-xs text-slate-600">
                                                    Coordinaciones con el cliente
                                                    <textarea
                                                        disabled={!canEditForm || entry.noMovement}
                                                        value={entry.clientCoordination}
                                                        onChange={event => updateEntry(entry.processId, { clientCoordination: event.target.value })}
                                                        rows={2}
                                                        className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                                    />
                                                </label>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <label className="text-xs text-slate-600">
                                                        Presentación de finalistas
                                                        <input
                                                            type="date"
                                                            disabled={!canEditForm || entry.noMovement}
                                                            value={entry.finalistsPresentationDate}
                                                            onChange={event => updateEntry(entry.processId, { finalistsPresentationDate: event.target.value })}
                                                            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                                        />
                                                    </label>
                                                    <label className="text-xs text-slate-600">
                                                        Posiciones cubiertas
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            disabled={!canEditForm}
                                                            value={entry.positionsCovered}
                                                            onChange={event => updateEntry(entry.processId, { positionsCovered: Number(event.target.value) })}
                                                            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                                        />
                                                    </label>
                                                    <label className="text-xs text-slate-600 col-span-2">
                                                        Entrevistas de este proceso
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            disabled={!canEditForm}
                                                            value={entry.interviewsThisWeek}
                                                            onChange={event => updateEntry(entry.processId, { interviewsThisWeek: Number(event.target.value) })}
                                                            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                                        />
                                                    </label>
                                                </div>
                                            </div>
                                        </div>
                                    ))}

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                        <label className="text-sm text-gray-700">
                                            Meta de entrevistas de esta semana
                                            <input
                                                type="number"
                                                min={0}
                                                disabled={!canEditForm}
                                                value={interviewGoal}
                                                onChange={event => setInterviewGoal(event.target.value)}
                                                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                            />
                                        </label>
                                        <label className="text-sm text-gray-700">
                                            Entrevistas cumplidas
                                            <input
                                                type="number"
                                                min={0}
                                                disabled={!canEditForm}
                                                value={interviewsDone}
                                                onChange={event => setInterviewsDone(event.target.value)}
                                                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                            />
                                            <span className="text-xs text-slate-500">El calendario registra {interviewStats.total} esta semana.</span>
                                        </label>
                                    </div>

                                    {(previousReport?.interviewGoal != null) && (
                                        <label className="text-sm text-gray-700 block">
                                            Cumplimiento de la meta anterior ({previousReport.interviewGoal} entrevistas)
                                            <textarea
                                                disabled={!canEditForm}
                                                value={previousCompliance}
                                                onChange={event => setPreviousCompliance(event.target.value)}
                                                rows={2}
                                                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                            />
                                        </label>
                                    )}

                                    <label className="text-sm text-gray-700 block">
                                        Plan para la siguiente semana
                                        <textarea
                                            disabled={!canEditForm}
                                            value={nextWeekPlan}
                                            onChange={event => setNextWeekPlan(event.target.value)}
                                            rows={3}
                                            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                        />
                                    </label>
                                    <label className="text-sm text-gray-700 block">
                                        Comentario general de la semana
                                        <textarea
                                            disabled={!canEditForm}
                                            value={weeklySummary}
                                            onChange={event => setWeeklySummary(event.target.value)}
                                            rows={2}
                                            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-slate-50"
                                        />
                                    </label>

                                    {canEditForm && (
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => void saveReport(false)}
                                                className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-60"
                                            >
                                                <Save className="w-4 h-4" />
                                                Guardar borrador
                                            </button>
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => void saveReport(true)}
                                                className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-white bg-primary-600 rounded-lg hover:bg-primary-700 disabled:opacity-60"
                                            >
                                                <Send className="w-4 h-4" />
                                                Enviar informe
                                            </button>
                                        </div>
                                    )}

                                    {isAdmin && currentReport && currentReport.status !== 'draft' && (
                                        <div className="border-t pt-3 space-y-2">
                                            <label className="text-sm text-gray-700 block">
                                                Nota de revisión
                                                <textarea
                                                    value={reviewNote}
                                                    onChange={event => setReviewNote(event.target.value)}
                                                    rows={2}
                                                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                                                />
                                            </label>
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() => void reviewCurrent()}
                                                    className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-60"
                                                >
                                                    <CheckCircle2 className="w-4 h-4" />
                                                    Marcar revisado
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() => void reopenCurrent()}
                                                    className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-60"
                                                >
                                                    Devolver a borrador
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </>
                )}

                {((isAdmin && adminTab === 'historial') || (!isAdmin && userTab === 'historial')) && (
                    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                        <div className="px-4 py-3 border-b border-gray-100 space-y-3">
                            <h2 className="text-sm font-semibold text-gray-800">
                                {isAdmin ? 'Informes en construcción y almacenados' : 'Informes almacenados'}
                            </h2>
                            {isAdmin && (
                                <div className="flex flex-wrap gap-2">
                                    {([
                                        ['draft', 'En construcción'],
                                        ['submitted', 'Enviados'],
                                        ['reviewed', 'Revisados'],
                                        ['all', 'Todos'],
                                    ] as [ReportFilter, string][]).map(([id, label]) => (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => setReportFilter(id)}
                                            className={`px-3 py-1.5 text-sm rounded-lg border ${reportFilter === id ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300'}`}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="overflow-x-auto">
                            <table className="min-w-full text-sm">
                                <thead className="bg-slate-50 text-left text-slate-600">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">Semana</th>
                                        <th className="px-3 py-2 font-medium">Usuario</th>
                                        <th className="px-3 py-2 font-medium">Estado</th>
                                        <th className="px-3 py-2 font-medium">Meta / cumplidas</th>
                                        <th className="px-3 py-2 font-medium">Conexión</th>
                                        <th className="px-3 py-2 font-medium">Último guardado</th>
                                        <th className="px-3 py-2 font-medium">Consulta</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(isAdmin ? visibleReports : reports).length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="px-3 py-6 text-slate-500">
                                                {isAdmin && reportFilter === 'draft'
                                                    ? 'No hay informes en construcción. Cuando alguien pulse Guardar borrador, aparecerá aquí.'
                                                    : 'Todavía no hay informes en esta lista.'}
                                            </td>
                                        </tr>
                                    ) : (isAdmin ? visibleReports : reports).map(report => (
                                        <tr key={report.id} className="border-t border-slate-100">
                                            <td className="px-3 py-2">{formatWeekLabel(report.weekStart)}</td>
                                            <td className="px-3 py-2">{report.userName}</td>
                                            <td className="px-3 py-2"><StatusBadge status={report.status} /></td>
                                            <td className="px-3 py-2">{report.interviewGoal ?? '—'} / {report.interviewsDone ?? '—'}</td>
                                            <td className="px-3 py-2">{formatConnectedMinutes(report.monitoringSnapshot.totalConnectedMinutes)}</td>
                                            <td className="px-3 py-2">{formatActivityDateTime(report.updatedAt)}</td>
                                            <td className="px-3 py-2">
                                                <button
                                                    type="button"
                                                    className="inline-flex items-center gap-1 text-primary-700 font-medium"
                                                    onClick={() => {
                                                        setSelectedUserId(report.userId);
                                                        setWeekStart(report.weekStart);
                                                        if (isAdmin) setAdminTab('informes');
                                                        else setUserTab('semana');
                                                    }}
                                                >
                                                    <Eye className="w-4 h-4" />
                                                    {report.status === 'draft' ? 'Ver borrador' : 'Abrir'}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

function addWeek(weekStart: string, weeks: number): string {
    return startOfLimaWeek(
        limaDateKey(new Date(`${weekStart}T12:00:00-05:00`).getTime() + weeks * 7 * 24 * 60 * 60 * 1000),
    );
}
