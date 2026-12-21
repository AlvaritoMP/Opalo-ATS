import React, { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { useAppState } from '../App';
import { workControlApi } from '../lib/api/workControl';
import {
    dueWeeklyReportWeekStart,
    formatWeekLabel,
    isWeeklyReportComplete,
    isWorkControlSubject,
    limaDateKey,
    limaWeekday,
    startOfLimaWeek,
} from '../lib/workControl';

export const WorkControlBanner: React.FC = () => {
    const { state, actions } = useAppState();
    const user = state.currentUser;
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!user || !isWorkControlSubject(user) || user.role === 'admin') {
            setMessage(null);
            return;
        }
        let cancelled = false;
        const today = limaDateKey();
        const weekStart = startOfLimaWeek(today);
        const dueWeek = dueWeeklyReportWeekStart(today);
        const isSunday = limaWeekday(today) === 0;
        void Promise.all([
            workControlApi.getReport(user.id, weekStart),
            dueWeek ? workControlApi.getReport(user.id, dueWeek) : Promise.resolve(null),
            workControlApi.listPulses({ userId: user.id, fromDate: today, toDate: today }),
        ]).then(([currentReport, dueReport, pulses]) => {
            if (cancelled) return;
            if (dueWeek && !isWeeklyReportComplete(dueReport)) {
                setMessage(`Debe terminar el informe semanal de ${formatWeekLabel(dueWeek)}. Mientras tanto puede usar el ATS solo para completar ese informe.`);
                return;
            }
            const missingPulse = pulses.length === 0;
            const missingCurrent = !isWeeklyReportComplete(currentReport);
            if (isSunday && missingCurrent) {
                setMessage('El informe semanal debe quedar enviado antes del lunes. Si se pasa esa fecha, podrá entrar al ATS solo para terminarlo.');
            } else if (missingPulse && missingCurrent) {
                setMessage('Hoy falta su pulso diario. El informe de esta semana debe quedar enviado antes del lunes.');
            } else if (missingPulse) {
                setMessage('Falta el pulso diario de hoy. Toma uno o dos minutos en Control de gestión.');
            } else if (missingCurrent) {
                setMessage('El informe de esta semana debe quedar enviado antes del lunes. Si se pasa esa fecha, el ATS quedará disponible solo para terminarlo.');
            } else {
                setMessage(null);
            }
        }).catch(() => {
            if (!cancelled) setMessage(null);
        });
        return () => {
            cancelled = true;
        };
    }, [user]);

    if (!message) return null;

    return (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2">
                <ClipboardList className="w-5 h-5 text-amber-700 mt-0.5" />
                <p className="text-sm text-amber-900">{message}</p>
            </div>
            <button
                type="button"
                onClick={() => actions.setView('work-control')}
                className="px-3 py-1.5 text-sm font-medium text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 self-start"
            >
                Ir a Control de gestión
            </button>
        </div>
    );
};
