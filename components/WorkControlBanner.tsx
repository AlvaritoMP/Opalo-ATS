import React, { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { useAppState } from '../App';
import { workControlApi } from '../lib/api/workControl';
import { isWorkControlSubject, limaDateKey, startOfLimaWeek } from '../lib/workControl';

export const WorkControlBanner: React.FC = () => {
    const { state, actions } = useAppState();
    const user = state.currentUser;
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!user || !isWorkControlSubject(user)) {
            setMessage(null);
            return;
        }
        let cancelled = false;
        const today = limaDateKey();
        const weekStart = startOfLimaWeek(today);
        void Promise.all([
            workControlApi.getReport(user.id, weekStart),
            workControlApi.listPulses({ userId: user.id, fromDate: today, toDate: today }),
        ]).then(([report, pulses]) => {
            if (cancelled) return;
            const missingPulse = pulses.length === 0;
            const missingReport = !report || report.status === 'draft';
            if (missingPulse && missingReport) {
                setMessage('Hoy falta su pulso diario y el informe semanal sigue pendiente. El sistema ya registra su conexión y actividades.');
            } else if (missingPulse) {
                setMessage('Falta el pulso diario de hoy. Toma uno o dos minutos en Control de gestión.');
            } else if (missingReport) {
                setMessage('El informe semanal de gestión sigue pendiente. Ábralo en Control de gestión.');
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
