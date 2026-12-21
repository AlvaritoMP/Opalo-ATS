import { APP_NAME } from '../appConfig';
import { supabase } from '../supabase';
import { isMissingTableError } from '../supabaseColumnErrors';
import type {
    WorkControlDailyPulse,
    WorkControlEvidence,
    WorkControlMonitoringSnapshot,
    WorkControlProcessEntry,
    WorkControlReportStatus,
    WorkControlWeeklyReport,
} from '../workControl';
import { emptyMonitoringSnapshot } from '../workControl';

const PULSE_SELECT =
    'id, user_id, user_name, pulse_date, process_ids, process_titles, note, created_at, updated_at';
const REPORT_SELECT =
    'id, user_id, user_name, week_start, week_end, status, interview_goal, interviews_done, previous_goal, previous_compliance, next_week_plan, weekly_summary, process_entries, monitoring_snapshot, submitted_at, reviewed_at, reviewed_by, reviewed_by_name, review_note, created_at, updated_at';

function asStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.map(item => String(item)) : [];
}

function asEvidence(value: unknown): WorkControlEvidence[] {
    if (!Array.isArray(value)) return [];
    return value.map(item => {
        const row = (item || {}) as Record<string, unknown>;
        return {
            id: String(row.id || ''),
            name: String(row.name || 'sustento'),
            mime: String(row.mime || ''),
            url: String(row.url || ''),
            uploadedAt: String(row.uploadedAt || ''),
        };
    }).filter(item => item.url);
}

function asProcessEntries(value: unknown): WorkControlProcessEntry[] {
    if (!Array.isArray(value)) return [];
    return value.map(item => {
        const row = (item || {}) as Record<string, unknown>;
        return {
            processId: String(row.processId || ''),
            processTitle: String(row.processTitle || 'Proceso'),
            clientName: String(row.clientName || ''),
            vacancies: Number(row.vacancies || 0),
            status: String(row.status || ''),
            noMovement: Boolean(row.noMovement),
            progress: String(row.progress || ''),
            plan: String(row.plan || ''),
            finalistsPresentationDate: String(row.finalistsPresentationDate || ''),
            clientCoordination: String(row.clientCoordination || ''),
            positionsCovered: Number(row.positionsCovered || 0),
            interviewsThisWeek: Number(row.interviewsThisWeek || 0),
            evidence: asEvidence(row.evidence),
        };
    });
}

function asSnapshot(value: unknown, weekStart: string): WorkControlMonitoringSnapshot {
    const row = (value || {}) as Record<string, unknown>;
    const days = Array.isArray(row.days) ? row.days : [];
    if (days.length === 0) {
        return { ...emptyMonitoringSnapshot(weekStart), weeklyEvidence: asEvidence(row.weeklyEvidence) };
    }
    return {
        days: days.map(item => {
            const day = (item || {}) as Record<string, unknown>;
            return {
                date: String(day.date || ''),
                firstAt: day.firstAt ? String(day.firstAt) : undefined,
                lastAt: day.lastAt ? String(day.lastAt) : undefined,
                connectedMinutes: Number(day.connectedMinutes || 0),
                actionCount: Number(day.actionCount || 0),
            };
        }),
        totalConnectedMinutes: Number(row.totalConnectedMinutes || 0),
        totalActions: Number(row.totalActions || 0),
        interviewsInCalendar: Number(row.interviewsInCalendar || 0),
        capturedAt: String(row.capturedAt || new Date().toISOString()),
        weeklyEvidence: asEvidence(row.weeklyEvidence),
    };
}

function mapPulse(row: Record<string, unknown>): WorkControlDailyPulse {
    return {
        id: String(row.id),
        userId: String(row.user_id),
        userName: String(row.user_name || ''),
        pulseDate: String(row.pulse_date),
        processIds: asStringArray(row.process_ids),
        processTitles: asStringArray(row.process_titles),
        note: row.note ? String(row.note) : undefined,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
    };
}

function mapReport(row: Record<string, unknown>): WorkControlWeeklyReport {
    const weekStart = String(row.week_start);
    const statusRaw = String(row.status || 'draft');
    const status: WorkControlReportStatus =
        statusRaw === 'submitted' || statusRaw === 'reviewed' ? statusRaw : 'draft';
    return {
        id: String(row.id),
        userId: String(row.user_id),
        userName: String(row.user_name || ''),
        weekStart,
        weekEnd: String(row.week_end),
        status,
        interviewGoal: row.interview_goal == null ? undefined : Number(row.interview_goal),
        interviewsDone: row.interviews_done == null ? undefined : Number(row.interviews_done),
        previousGoal: row.previous_goal == null ? undefined : Number(row.previous_goal),
        previousCompliance: row.previous_compliance ? String(row.previous_compliance) : undefined,
        nextWeekPlan: row.next_week_plan ? String(row.next_week_plan) : undefined,
        weeklySummary: row.weekly_summary ? String(row.weekly_summary) : undefined,
        processEntries: asProcessEntries(row.process_entries),
        monitoringSnapshot: asSnapshot(row.monitoring_snapshot, weekStart),
        weeklyEvidence: asEvidence((row.monitoring_snapshot as Record<string, unknown> | undefined)?.weeklyEvidence),
        submittedAt: row.submitted_at ? String(row.submitted_at) : undefined,
        reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
        reviewedBy: row.reviewed_by ? String(row.reviewed_by) : undefined,
        reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : undefined,
        reviewNote: row.review_note ? String(row.review_note) : undefined,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
    };
}

function missingMessage(error: { message?: string } | null): string {
    const msg = String(error?.message || '');
    if (msg.toLowerCase().includes('requires_work_control')) {
        return 'Ejecute MIGRATION_ADD_WORK_CONTROL.sql en Supabase para habilitar el control de gestión.';
    }
    return 'Ejecute MIGRATION_ADD_WORK_CONTROL.sql en Supabase para habilitar el control de gestión.';
}

export const workControlApi = {
    async isAvailable(): Promise<boolean> {
        const { error } = await supabase
            .from('work_control_weekly_reports')
            .select('id')
            .eq('app_name', APP_NAME)
            .limit(1);
        if (error && isMissingTableError(error)) return false;
        return !error;
    },

    async listPulses(input: { userId?: string; fromDate: string; toDate: string }): Promise<WorkControlDailyPulse[]> {
        let query = supabase
            .from('work_control_daily_pulses')
            .select(PULSE_SELECT)
            .eq('app_name', APP_NAME)
            .gte('pulse_date', input.fromDate)
            .lte('pulse_date', input.toDate)
            .order('pulse_date', { ascending: false });
        if (input.userId) query = query.eq('user_id', input.userId);
        const { data, error } = await query;
        if (error) {
            if (isMissingTableError(error)) return [];
            throw error;
        }
        return (data || []).map(row => mapPulse(row as Record<string, unknown>));
    },

    async upsertPulse(input: {
        userId: string;
        userName: string;
        pulseDate: string;
        processIds: string[];
        processTitles: string[];
        note?: string;
    }): Promise<WorkControlDailyPulse> {
        const now = new Date().toISOString();
        const { data, error } = await supabase
            .from('work_control_daily_pulses')
            .upsert({
                app_name: APP_NAME,
                user_id: input.userId,
                user_name: input.userName,
                pulse_date: input.pulseDate,
                process_ids: input.processIds,
                process_titles: input.processTitles,
                note: input.note?.trim() || null,
                updated_at: now,
            }, { onConflict: 'app_name,user_id,pulse_date' })
            .select(PULSE_SELECT)
            .single();
        if (error) {
            if (isMissingTableError(error)) throw new Error(missingMessage(error));
            throw error;
        }
        return mapPulse(data as Record<string, unknown>);
    },

    async listReports(input: { userId?: string; weekStart?: string } = {}): Promise<WorkControlWeeklyReport[]> {
        let query = supabase
            .from('work_control_weekly_reports')
            .select(REPORT_SELECT)
            .eq('app_name', APP_NAME)
            .order('week_start', { ascending: false })
            .limit(200);
        if (input.userId) query = query.eq('user_id', input.userId);
        if (input.weekStart) query = query.eq('week_start', input.weekStart);
        const { data, error } = await query;
        if (error) {
            if (isMissingTableError(error)) return [];
            throw error;
        }
        return (data || []).map(row => mapReport(row as Record<string, unknown>));
    },

    async getReport(userId: string, weekStart: string): Promise<WorkControlWeeklyReport | null> {
        const { data, error } = await supabase
            .from('work_control_weekly_reports')
            .select(REPORT_SELECT)
            .eq('app_name', APP_NAME)
            .eq('user_id', userId)
            .eq('week_start', weekStart)
            .maybeSingle();
        if (error) {
            if (isMissingTableError(error)) return null;
            throw error;
        }
        return data ? mapReport(data as Record<string, unknown>) : null;
    },

    async saveReport(input: {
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
        weeklyEvidence?: WorkControlEvidence[];
        submittedAt?: string | null;
    }): Promise<WorkControlWeeklyReport> {
        const now = new Date().toISOString();
        const { data, error } = await supabase
            .from('work_control_weekly_reports')
            .upsert({
                app_name: APP_NAME,
                user_id: input.userId,
                user_name: input.userName,
                week_start: input.weekStart,
                week_end: input.weekEnd,
                status: input.status,
                interview_goal: input.interviewGoal ?? null,
                interviews_done: input.interviewsDone ?? null,
                previous_goal: input.previousGoal ?? null,
                previous_compliance: input.previousCompliance?.trim() || null,
                next_week_plan: input.nextWeekPlan?.trim() || null,
                weekly_summary: input.weeklySummary?.trim() || null,
                process_entries: input.processEntries,
                monitoring_snapshot: {
                    ...input.monitoringSnapshot,
                    weeklyEvidence: input.weeklyEvidence || [],
                },
                submitted_at: input.status === 'draft' ? null : (input.submittedAt || now),
                updated_at: now,
            }, { onConflict: 'app_name,user_id,week_start' })
            .select(REPORT_SELECT)
            .single();
        if (error) {
            if (isMissingTableError(error)) throw new Error(missingMessage(error));
            throw error;
        }
        return mapReport(data as Record<string, unknown>);
    },

    async reviewReport(input: {
        id: string;
        reviewedBy: string;
        reviewedByName: string;
        reviewNote?: string;
    }): Promise<WorkControlWeeklyReport> {
        const now = new Date().toISOString();
        const { data, error } = await supabase
            .from('work_control_weekly_reports')
            .update({
                status: 'reviewed',
                reviewed_at: now,
                reviewed_by: input.reviewedBy,
                reviewed_by_name: input.reviewedByName,
                review_note: input.reviewNote?.trim() || null,
                updated_at: now,
            })
            .eq('id', input.id)
            .eq('app_name', APP_NAME)
            .select(REPORT_SELECT)
            .single();
        if (error) throw error;
        return mapReport(data as Record<string, unknown>);
    },

    async reopenReport(id: string): Promise<WorkControlWeeklyReport> {
        const now = new Date().toISOString();
        const { data, error } = await supabase
            .from('work_control_weekly_reports')
            .update({
                status: 'draft',
                submitted_at: null,
                reviewed_at: null,
                reviewed_by: null,
                reviewed_by_name: null,
                updated_at: now,
            })
            .eq('id', id)
            .eq('app_name', APP_NAME)
            .select(REPORT_SELECT)
            .single();
        if (error) throw error;
        return mapReport(data as Record<string, unknown>);
    },
};
