import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import { initialProcesses, initialCandidates, initialUsers, initialSettings, initialFormIntegrations, initialInterviewEvents } from './lib/data';
import { Process, Candidate, User, AppSettings, FormIntegration, InterviewEvent, CandidateHistory, Application, PostIt, Comment, Section, UserRole, ProcessStatus } from './types';
import { getSettings, saveSettings as saveSettingsToStorage } from './lib/settings';
import { usersApi, processesApi, candidatesApi, postItsApi, commentsApi, interviewsApi, settingsApi, formIntegrationsApi, setCurrentUser, logUserActivitySafe, logUserActivityAwait, mattermostAuthApi } from './lib/api/index';
import { navigationActivityForView, type UserActivityCategory } from './lib/userActivity';
import { isCorsError, getErrorMessage, isSupabaseConfigured } from './lib/supabase';
import { googleDriveService } from './lib/googleDrive';
import { debugLog } from './lib/debugLog';
import {
    getStoredUserId,
    establishSession,
    clearStoredSession,
    ensureSessionActivityBaseline,
    isSessionExpired,
    expireSessionDueToInactivity,
    touchSessionActivity,
    consumeSessionExpiredNotice,
    SESSION_STORAGE_QUOTA_ERROR,
} from './lib/sessionActivity';
import { freeLocalStorageQuota, isQuotaExceededError } from './lib/localStorageQuota';
import { clearMattermostSession } from './lib/mattermostSession';
import { runWithAbortTimeout, isAbortOrTimeoutError } from './lib/runWithAbortTimeout';
import { toUuidOrNull } from './lib/uuid';
import { isProcessActive } from './lib/processStatus';
import { canViewDemoOnlyContent, excludeDemoInterviewEvents, filterProcessesForUser, isCandidateHiddenAsDemo, isDemoProcessId } from './lib/demoProcessAccess';
import {
    clearAllLocalBulkColumnValues,
    getBulkSelectedProcessId,
    setBulkSelectedProcessId,
} from './lib/bulkTableColumns';
import {
    loadDashboardFilters,
    saveDashboardFilters,
    type DashboardFiltersState,
} from './lib/dashboardFilters';
import { fetchDashboardData, type DashboardDataCache } from './lib/dashboardDataLoader';
import { Dashboard } from './components/Dashboard';
import { IntelligenceView } from './components/IntelligenceView';
import { ProcessList } from './components/ProcessList';
import { ProcessView } from './components/ProcessView';
import { ReportsView } from './components/ReportsView';
import { Settings } from './components/Settings';
import { Users } from './components/Users';
import { UserActivityView } from './components/UserActivityView';
import { WorkControlView } from './components/WorkControlView';
import { Candidates as CandidatesView } from './components/Candidates';
import { Forms } from './components/Forms';
import { CalendarView } from './components/CalendarView';
import { TeamPlanningView } from './components/TeamPlanningView';
import { BulkImportView } from './components/BulkImportView';
import { BulkProcessesView } from './components/BulkProcessesView';
import { OpsFlowHandoffHistory } from './components/OpsFlowHandoffHistory';
import { ShortlistsView } from './components/ShortlistsView';
import { Spinner } from './components/Spinner';
import { ArchivedCandidates } from './components/ArchivedCandidates';
import { Letters } from './components/Letters';
import { ToastContainer } from './components/Toast';
import { MessagingBar } from './components/MessagingBar';
import { UserAlertsPanel } from './components/UserAlertsPanel';
import { AppHelpManual, helpSectionIdForView } from './components/AppHelpManual';
import { LayoutDashboard, Briefcase, FileText, Settings as SettingsIcon, Users as UsersIcon, ChevronsLeft, ChevronsRight, BarChart2, Calendar, CalendarDays, LogOut, X, Archive, RefreshCw, Menu, Grid3x3, Send, Brain, Activity, CircleHelp, Presentation, ClipboardList } from 'lucide-react';
import { workControlApi } from './lib/api/workControl';
import {
    WORK_CONTROL_HEARTBEAT_MS,
    WORK_CONTROL_LOCK_EVENT,
    dueWeeklyReportWeekStart,
    formatWeekLabel,
    isWeeklyReportComplete,
    shouldLockForMissingWeeklyReport,
} from './lib/workControl';
import { CandidateComparator } from './components/CandidateComparator';


// State and Actions types
interface AppState {
    processes: Process[];
    candidates: Candidate[];
    users: User[];
    applications: Application[];
    settings: AppSettings | null;
    formIntegrations: FormIntegration[];
    interviewEvents: InterviewEvent[];
    currentUser: User | null;
    view: { type: string; payload?: any };
    lastViewedProcessId: string | null; // ID del último proceso visto
    /** Sala de shortlist abierta; null = lista de salas */
    lastViewedShortlistId: string | null;
    /** Proceso masivo abierto; '' = lista de procesos masivos */
    lastViewedBulkProcessId: string;
    dashboardFilters: DashboardFiltersState;
    dashboardCache: DashboardDataCache | null;
    dashboardCacheLoading: boolean;
    /** Procesos estándar cuyos candidatos ya se cargaron bajo demanda (incluye vacíos). */
    loadedStandardProcessIds: string[];
    loading: boolean;
    toasts: Array<{ id: string; message: string; type: 'success' | 'error' | 'loading' | 'info'; duration?: number }>;
    /** Proceso específico abierto en modo tabla embebida (layout pantalla completa) */
    processEmbeddedTableActive: boolean;
    /** El informe semanal vencido no está enviado: solo puede completar Control de gestión. */
    workControlLocked: boolean;
    workControlDueWeekStart: string | null;
}

interface AppActions {
    login: (email: string, password: string) => Promise<boolean>;
    completeExternalLogin: (user: User) => Promise<boolean>;
    logout: () => void;
    addProcess: (processData: Omit<Process, 'id'>) => Promise<Process>;
    updateProcess: (processData: Process, options?: { silent?: boolean }) => Promise<void>;
    deleteProcess: (processId: string) => Promise<void>;
    reloadProcesses: () => Promise<void>;
    reloadCandidates: () => Promise<void>;
    ensureProcessCandidatesLoaded: (processId: string, force?: boolean) => Promise<void>;
    /** Carga bajo demanda procesos de un estado no activo (p. ej. Stand By). */
    ensureProcessesWithStatus: (status: ProcessStatus) => Promise<void>;
    /** Asegura que Stand By / cerrados también estén en el listado (sin precargar candidatos). */
    ensureAllProcessesLoaded: () => Promise<void>;
    addCandidate: (candidateData: Omit<Candidate, 'id' | 'history'>, options?: { skipGoogleDrive?: boolean; silent?: boolean }) => Promise<Candidate>;
    updateCandidate: (candidateData: Candidate, movedBy?: string) => Promise<void>;
    deleteCandidate: (candidateId: string) => Promise<void>;
    moveCandidateToProcess: (candidateId: string, targetProcessId: string) => Promise<void>;
    duplicateCandidateToProcess: (candidateId: string, targetProcessId: string) => Promise<void>;
    addUser: (userData: Omit<User, 'id'>) => Promise<void>;
    updateUser: (userData: User) => Promise<void>;
    deleteUser: (userId: string) => Promise<void>;
    saveSettings: (settings: AppSettings) => Promise<void>;
    addFormIntegration: (integrationData: Omit<FormIntegration, 'id' | 'webhookUrl'>) => Promise<FormIntegration>;
    updateFormIntegration: (integrationId: string, integrationData: Partial<FormIntegration>) => Promise<void>;
    deleteFormIntegration: (integrationId: string) => Promise<void>;
    addInterviewEvent: (eventData: Omit<InterviewEvent, 'id'>) => Promise<InterviewEvent>;
    updateInterviewEvent: (eventData: InterviewEvent) => Promise<void>;
    deleteInterviewEvent: (eventId: string) => Promise<void>;
    refreshInterviewEvents: () => Promise<void>;
    loadFormIntegrations: () => Promise<void>;
    addPostIt: (candidateId: string, postIt: Omit<PostIt, 'id' | 'createdAt'>) => Promise<void>;
    deletePostIt: (candidateId: string, postItId: string) => Promise<void>;
    addComment: (candidateId: string, comment: Omit<Comment, 'id' | 'createdAt'>) => Promise<void>;
    deleteComment: (candidateId: string, commentId: string) => Promise<void>;
    archiveCandidate: (candidateId: string) => Promise<void>;
    restoreCandidate: (candidateId: string) => Promise<void>;
    discardCandidate: (candidateId: string, reason: string) => Promise<void>;
    loadArchivedCandidates: () => Promise<void>;
    setView: (type: string, payload?: any) => void;
    setLastViewedBulkProcessId: (processId: string) => void;
    setDashboardFilters: (patch: Partial<DashboardFiltersState>) => void;
    loadDashboardCache: (force?: boolean) => Promise<void>;
    showToast: (message: string, type: 'success' | 'error' | 'loading' | 'info', duration?: number) => string;
    hideToast: (id: string) => void;
    setProcessEmbeddedTableActive: (active: boolean) => void;
    /** Actualiza candidatos en memoria sin llamar a la API (p. ej. tras editar en tabla embebida). */
    patchCandidatesLocal: (patches: Array<{ id: string; patch: Partial<Candidate> }>) => void;
    refreshWorkControlLock: () => Promise<void>;
}

interface AppContextType {
    state: AppState;
    actions: AppActions;
    getLabel: (key: string, fallback: string) => string;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const MATTERMOST_LOGIN_ERRORS: Record<string, string> = {
    not_configured: 'Mattermost no está configurado en el servidor. Usa el acceso local o avisa a un administrador.',
    denied: 'No se autorizó el acceso a Mattermost.',
    no_user: 'Ese correo existe en Mattermost pero no en el ATS. Pide a un administrador que cree tu usuario aquí con el mismo email.',
    mm_inactive: 'Tu usuario está desactivado en Mattermost. No puedes entrar al ATS.',
    no_email: 'Mattermost no devolvió un correo electrónico.',
    oauth_failed: 'No se pudo iniciar sesión con Mattermost. Intenta de nuevo.',
};

const ForgotPasswordModal: React.FC<{ onClose: () => void; resetUrl?: string }> = ({ onClose, resetUrl }) => {
    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="w-full max-w-sm p-8 space-y-4 bg-white rounded-xl shadow-lg relative">
                <button onClick={onClose} className="absolute top-2 right-2 p-2 rounded-full hover:bg-gray-100"><X className="w-5 h-5"/></button>
                <div className="text-center">
                    <h1 className="text-2xl font-bold text-gray-900">Recuperar contraseña</h1>
                    <p className="mt-2 text-sm text-gray-600">
                        El ATS usa tu clave de Mattermost. Recupérala ahí; con la nueva clave entras al ATS, al chat y a la app de escritorio.
                    </p>
                </div>
                {resetUrl ? (
                    <a
                        href={resetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block w-full text-center py-2 px-4 rounded-md text-sm font-medium text-white bg-primary-600 hover:bg-primary-700"
                    >
                        Abrir recuperación de Mattermost
                    </a>
                ) : (
                    <p className="text-sm text-gray-600 text-center">
                        Abre Mattermost en el navegador y usa «¿Olvidaste tu contraseña?».
                    </p>
                )}
            </div>
        </div>
    );
};

const LoginPage: React.FC = () => {
    const { state, actions } = useAppState();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [sessionExpiredInfo, setSessionExpiredInfo] = useState(false);
    const [isLoggingIn, setIsLoggingIn] = useState(false);
    const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);
    const [mmEnabled, setMmEnabled] = useState(false);
    const [mmResetUrl, setMmResetUrl] = useState('');
    const ticketHandledRef = useRef(false);
    const [mmCompleting, setMmCompleting] = useState(() => {
        try {
            return new URLSearchParams(window.location.search).has('mm_ticket');
        } catch {
            return false;
        }
    });
    const [showLocalLogin, setShowLocalLogin] = useState(false);

    useEffect(() => {
        if (consumeSessionExpiredNotice()) {
            setSessionExpiredInfo(true);
        }
        void mattermostAuthApi.getStatus().then(status => {
            setMmEnabled(status.enabled);
            setMmResetUrl(status.passwordResetUrl || '');
            if (!status.enabled) setShowLocalLogin(true);
        });
    }, []);

    useEffect(() => {
        if (ticketHandledRef.current) return;
        const params = new URLSearchParams(window.location.search);
        const mmError = params.get('mm_error');
        const ticket = params.get('mm_ticket');
        if (mmError || ticket) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        if (mmError) {
            ticketHandledRef.current = true;
            setError(MATTERMOST_LOGIN_ERRORS[mmError] || MATTERMOST_LOGIN_ERRORS.oauth_failed);
            setMmCompleting(false);
            return;
        }
        if (!ticket) {
            setMmCompleting(false);
            return;
        }
        ticketHandledRef.current = true;
        setMmCompleting(true);
        void mattermostAuthApi.completeTicket(ticket)
            .then(({ user }) => actions.completeExternalLogin(user))
            .catch(err => {
                setError(err instanceof Error ? err.message : 'No se pudo completar el login de Mattermost.');
                setMmCompleting(false);
            });
    }, [actions]);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setIsLoggingIn(true);
        try {
            const success = await actions.login(email, password);
            if (!success) {
                setError('Credenciales inválidas. Si usas Mattermost, entra con el botón de arriba.');
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : '';
            if (message === SESSION_STORAGE_QUOTA_ERROR || isQuotaExceededError(err)) {
                setError('El almacenamiento del navegador está lleno. Limpia la caché local e intenta de nuevo.');
            } else {
                setError('No se pudo iniciar sesión. Intenta de nuevo.');
            }
        } finally {
            setIsLoggingIn(false);
        }
    };

    const handleClearLocalCache = () => {
        freeLocalStorageQuota({ preserveSession: false });
        window.location.reload();
    };

    const handleMattermostLogin = () => {
        setError('');
        window.location.href = mattermostAuthApi.startLoginUrl();
    };

    return (
        <>
            <div className="flex items-center justify-center min-h-screen bg-gray-100 p-4">
                <div className="w-full max-w-sm p-8 space-y-6 bg-white rounded-xl shadow-lg">
                    <div className="text-center">
                        {state.settings?.logoUrl && <img src={state.settings.logoUrl} alt="Logo" className="h-12 mx-auto mb-4 object-contain" />}
                        <h1 className="text-3xl font-bold text-gray-900">{state.settings?.appName || 'Opalo ATS'}</h1>
                        <p className="mt-2 text-sm text-gray-600">Entra con tu cuenta de Mattermost</p>
                    </div>
                    {sessionExpiredInfo && (
                        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-center">
                            Tu sesión se cerró por inactividad (más de 1 hora). Vuelve a iniciar sesión.
                        </p>
                    )}
                    {error && <p className="text-sm text-red-600 text-center">{error}</p>}
                    {mmCompleting ? (
                        <p className="text-sm text-gray-600 text-center">Completando inicio de sesión con Mattermost…</p>
                    ) : (
                        <>
                            {mmEnabled && (
                                <button
                                    type="button"
                                    onClick={handleMattermostLogin}
                                    className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary-600 hover:bg-primary-700"
                                >
                                    Entrar con Mattermost
                                </button>
                            )}
                            <div className="text-center">
                                <button
                                    type="button"
                                    onClick={() => setShowLocalLogin(v => !v)}
                                    className="text-xs text-gray-500 hover:text-gray-700 underline"
                                >
                                    {showLocalLogin ? 'Ocultar acceso local' : 'Acceso local de emergencia'}
                                </button>
                            </div>
                            {showLocalLogin && (
                                <form className="space-y-4" onSubmit={handleLogin}>
                                    <div>
                                        <label htmlFor="email" className="block text-sm font-medium text-gray-700">Email</label>
                                        <input
                                            id="email"
                                            name="email"
                                            type="email"
                                            autoComplete="email"
                                            required
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-primary-500 focus:border-primary-500"
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between">
                                            <label htmlFor="password" className="block text-sm font-medium text-gray-700">Contraseña</label>
                                            <button
                                                type="button"
                                                onClick={() => setIsForgotPasswordOpen(true)}
                                                className="text-sm font-medium text-primary-600 hover:text-primary-500"
                                            >
                                                ¿Olvidaste tu clave?
                                            </button>
                                        </div>
                                        <input
                                            id="password"
                                            name="password"
                                            type="password"
                                            autoComplete="current-password"
                                            required
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-primary-500 focus:border-primary-500"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        disabled={isLoggingIn}
                                        className="w-full flex justify-center py-2 px-4 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50"
                                    >
                                        {isLoggingIn ? 'Entrando…' : 'Entrar con clave local'}
                                    </button>
                                </form>
                            )}
                            <button
                                type="button"
                                onClick={handleClearLocalCache}
                                className="w-full text-xs text-gray-500 hover:text-gray-700 underline"
                            >
                                Limpiar caché local del navegador
                            </button>
                        </>
                    )}
                </div>
            </div>
            {isForgotPasswordOpen && (
                <ForgotPasswordModal onClose={() => setIsForgotPasswordOpen(false)} resetUrl={mmResetUrl} />
            )}
        </>
    );
};

// --- Sidebar Components (defined in App.tsx to avoid creating new files) ---

// Helper para obtener las secciones visibles de un usuario
// Helper para obtener las secciones visibles de un usuario
const getVisibleSections = (user: User | null): Section[] => {
    if (!user) return [];
    let sections: Section[];
    if (user.visibleSections && user.visibleSections.length > 0) {
        sections = [...user.visibleSections];
    } else {
        const defaultSections: Record<UserRole, Section[]> = {
            admin: ['dashboard', 'intelligence', 'processes', 'shortlists', 'archived', 'candidates', 'forms', 'letters', 'calendar', 'planning', 'reports', 'compare', 'bulk-processes', 'opsflow-handoffs', 'user-activity', 'work-control', 'users', 'settings'],
            recruiter: ['dashboard', 'processes', 'shortlists', 'archived', 'candidates', 'forms', 'letters', 'calendar', 'planning', 'reports', 'compare', 'bulk-processes', 'opsflow-handoffs'],
            client: ['dashboard', 'processes', 'candidates', 'calendar', 'reports', 'compare'],
            viewer: ['dashboard', 'processes', 'candidates', 'calendar', 'planning', 'reports']
        };
        sections = defaultSections[user.role] || [];
    }
    // Admin siempre tiene Inteligencia y Actividad de usuarios
    if (user.role === 'admin' && !sections.includes('intelligence')) {
        sections = [...sections, 'intelligence'];
    }
    if (user.role === 'admin' && !sections.includes('user-activity')) {
        sections = [...sections, 'user-activity'];
    }
    if (user.role !== 'admin') {
        sections = sections.filter(s => s !== 'user-activity');
    }
    if (user.role === 'admin' && !sections.includes('work-control')) {
        sections = [...sections, 'work-control'];
    }
    if (user.requiresWorkControl && !sections.includes('work-control')) {
        sections = [...sections, 'work-control'];
    }
    if (user.role !== 'admin' && !user.requiresWorkControl) {
        sections = sections.filter(s => s !== 'work-control');
    }
    if ((user.role === 'admin' || user.role === 'recruiter') && !sections.includes('planning')) {
        sections = [...sections, 'planning'];
    }
    if ((user.role === 'admin' || user.role === 'recruiter') && !sections.includes('shortlists')) {
        sections = [...sections, 'shortlists'];
    }
    return sections;
};

const NavItem: React.FC<{
    icon: React.ElementType,
    label: string,
    view: string,
    currentView: string,
    setView: (view: string) => void,
    isCollapsed: boolean,
}> = ({ icon: Icon, label, view, currentView, setView, isCollapsed }) => {
    const isActive = currentView === view;
    return (
        <button
            onClick={() => setView(view)}
            className={`w-full flex items-center px-4 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                isActive
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'text-gray-600 hover:bg-gray-100'
            } ${isCollapsed ? 'justify-center' : ''}`}
            title={isCollapsed ? label : undefined}
        >
            <Icon className={`w-5 h-5 ${isCollapsed ? '' : 'mr-3'}`} />
            {!isCollapsed && label}
        </button>
    );
};

const Sidebar: React.FC = () => {
    const { state, actions, getLabel } = useAppState();
    const [isCollapsed, setIsCollapsed] = React.useState(false);
    const [isMobileOpen, setIsMobileOpen] = React.useState(false);
    const [helpOpen, setHelpOpen] = React.useState(false);
    
    if (!state.currentUser) return null;
    
    const visibleSections = getVisibleSections(state.currentUser);
    const locked = state.workControlLocked;
    const canSeeSection = (section: Section) => {
        if (locked) return section === 'work-control';
        return visibleSections.includes(section);
    };

    return (
        <>
            {/* Botón hamburguesa para móvil */}
            <button
                onClick={() => setIsMobileOpen(true)}
                className="fixed top-4 left-4 z-50 md:hidden p-2 bg-white rounded-lg shadow-lg border border-gray-200 hover:bg-gray-50"
                aria-label="Abrir menú"
            >
                <Menu className="w-6 h-6 text-gray-700" />
            </button>
            
            {/* Overlay para móvil */}
            {isMobileOpen && (
                <div
                    className="fixed inset-0 bg-black bg-opacity-50 z-40 md:hidden"
                    onClick={() => setIsMobileOpen(false)}
                />
            )}
            
            {/* Sidebar */}
            <div className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col bg-white border-r transition-all duration-300 ${
                isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
            } ${isCollapsed ? 'w-20' : 'w-64'}`}>
                <div className={`flex items-center border-b p-4 h-16 ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
                    {!isCollapsed && (
                         <div className="flex items-center overflow-hidden">
                            {state.settings?.logoUrl && <img src={state.settings.logoUrl} alt="Logo" className="h-8 mr-2 object-contain" />}
                            <span className="font-bold text-xl text-gray-800 truncate">{state.settings?.appName || 'Opalo ATS'}</span>
                        </div>
                    )}
                    <button 
                        onClick={() => {
                            setIsCollapsed(!isCollapsed);
                            if (isMobileOpen) setIsMobileOpen(false);
                        }} 
                        className="p-2 rounded-md hover:bg-gray-100 flex-shrink-0"
                    >
                        {isCollapsed ? <ChevronsRight className="w-5 h-5 text-gray-600" /> : <ChevronsLeft className="w-5 h-5 text-gray-600" />}
                    </button>
                    {/* Botón cerrar para móvil */}
                    <button
                        onClick={() => setIsMobileOpen(false)}
                        className="md:hidden p-2 rounded-md hover:bg-gray-100 ml-2"
                        aria-label="Cerrar menú"
                    >
                        <X className="w-5 h-5 text-gray-600" />
                    </button>
                </div>
            <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
                {canSeeSection('dashboard') && <NavItem icon={LayoutDashboard} label={getLabel('sidebar_dashboard', 'Panel')} view="dashboard" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('intelligence') && <NavItem icon={Brain} label={getLabel('sidebar_intelligence', 'Inteligencia')} view="intelligence" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('processes') && <NavItem icon={Briefcase} label={getLabel('sidebar_processes', 'Procesos')} view="processes" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('shortlists') && <NavItem icon={Presentation} label={getLabel('sidebar_shortlists', 'Shortlists')} view="shortlists" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('bulk-processes') && <NavItem icon={Grid3x3} label={getLabel('sidebar_bulk_processes', 'Procesos Masivos')} view="bulk-processes" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('archived') && <NavItem icon={Archive} label={getLabel('sidebar_archived', 'Archivados')} view="archived" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('candidates') && <NavItem icon={UsersIcon} label={getLabel('menu_candidates', 'Candidatos')} view="candidates" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('opsflow-handoffs') && <NavItem icon={Send} label={getLabel('sidebar_opsflow_handoffs', 'Envíos OpsFlow')} view="opsflow-handoffs" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('forms') && <NavItem icon={FileText} label={getLabel('sidebar_forms', 'Formularios')} view="forms" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('letters') && <NavItem icon={FileText} label={getLabel('sidebar_letters', 'Cartas')} view="letters" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('calendar') && <NavItem icon={Calendar} label={getLabel('sidebar_calendar', 'Calendario')} view="calendar" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('planning') && <NavItem icon={CalendarDays} label={getLabel('sidebar_planning', 'Planeamiento')} view="planning" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('work-control') && <NavItem icon={ClipboardList} label={getLabel('sidebar_work_control', 'Control de gestión')} view="work-control" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('reports') && <NavItem icon={BarChart2} label={getLabel('sidebar_reports', 'Reportes')} view="reports" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                {canSeeSection('compare') && <NavItem icon={BarChart2} label={getLabel('sidebar_compare', 'Comparador')} view="compare" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
            </nav>
            <div className="p-2 border-t space-y-2">
                <div className="px-2">
                    <button
                        type="button"
                        onClick={() => setHelpOpen(true)}
                        className={`w-full flex items-center px-4 py-2.5 text-sm font-medium rounded-lg transition-colors text-teal-800 hover:bg-teal-50 ${isCollapsed ? 'justify-center' : ''}`}
                        title="Ayuda de la sección en la que está"
                    >
                        <CircleHelp className={`w-5 h-5 ${isCollapsed ? '' : 'mr-3'}`} />
                        {!isCollapsed && 'Ayuda'}
                    </button>
                </div>
                 <div className="p-2">
                    {canSeeSection('user-activity') && <NavItem icon={Activity} label={getLabel('sidebar_user_activity', 'Actividad')} view="user-activity" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                    {canSeeSection('users') && <NavItem icon={UsersIcon} label={getLabel('sidebar_users', 'Usuarios')} view="users" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                    {canSeeSection('settings') && <NavItem icon={SettingsIcon} label={getLabel('sidebar_settings', 'Configuración')} view="settings" currentView={state.view.type} setView={actions.setView} isCollapsed={isCollapsed} />}
                </div>
                <div className="p-2 border-t">
                    {!locked && <button
                        onClick={async () => {
                            const refreshToastId = actions.showToast('Actualizando datos...', 'loading', 0);
                            try {
                                await actions.reloadProcesses();
                                await actions.reloadCandidates();
                                actions.hideToast(refreshToastId);
                                actions.showToast('Datos actualizados', 'success', 2000);
                            } catch (error: any) {
                                actions.hideToast(refreshToastId);
                                const errorMessage = error?.message || '';
                                const isQuotaError = errorMessage.includes('quota') || 
                                                    errorMessage.includes('egress') || 
                                                    errorMessage.includes('limit') ||
                                                    errorMessage.includes('exceeded');
                                if (isQuotaError) {
                                    actions.showToast('⚠️ Límite de transferencia alcanzado. Intenta más tarde.', 'error', 5000);
                                } else {
                                    actions.showToast('Error al actualizar. Intenta nuevamente.', 'error', 3000);
                                }
                            }
                        }}
                        className={`w-full flex items-center px-4 py-2.5 text-sm font-medium rounded-lg transition-colors text-gray-600 hover:bg-gray-100 ${isCollapsed ? 'justify-center' : ''}`}
                        title="Actualizar datos"
                    >
                        <RefreshCw className={`w-5 h-5 ${isCollapsed ? '' : 'mr-3'}`} />
                        {!isCollapsed && 'Actualizar'}
                    </button>}
                </div>
                 <div className="p-2 border-t">
                    <div className="flex items-center">
                        <div className={`overflow-hidden transition-opacity duration-300 ${isCollapsed ? 'opacity-0 w-0' : 'opacity-100 flex-1'}`}>
                            <p className="font-semibold text-sm text-gray-800 truncate">{state.currentUser.name}</p>
                            <p className="text-xs text-gray-500 capitalize">{state.currentUser.role}</p>
                        </div>
                        <div className={`flex items-center ${isCollapsed ? 'flex-col gap-1 w-full' : 'gap-1 ml-auto'}`}>
                            {!locked && <div className="relative">
                                <UserAlertsPanel
                                    currentUser={state.currentUser}
                                    processes={state.processes}
                                    alertSettings={state.settings?.userAlertSettings}
                                    onNavigateToShortlist={(shortlistId) => actions.setView('shortlists', shortlistId)}
                                    onNavigateToProcess={(processId) => {
                                        const process = state.processes.find(p => p.id === processId);
                                        if (process?.isBulkProcess) {
                                            actions.setLastViewedBulkProcessId(processId);
                                            actions.setView('bulk-processes');
                                        } else {
                                            actions.setView('process-view', processId);
                                        }
                                    }}
                                />
                            </div>}
                            <button 
                                onClick={() => actions.logout()} 
                                className="p-2 rounded-md hover:bg-red-100 hover:text-red-600 text-gray-500 transition-colors"
                                title="Logout"
                            >
                                <LogOut className="w-5 h-5" />
                            </button>
                        </div>
                    </div>
                </div>
                {/* POWERED BY Logo Section */}
                {state.settings?.poweredByLogoUrl && (
                    <div className="p-4 border-t bg-gray-50 dark:bg-gray-800">
                        {!isCollapsed ? (
                            <div className="flex flex-col items-center space-y-2">
                                <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide font-medium">POWERED BY</p>
                                <img 
                                    src={state.settings.poweredByLogoUrl} 
                                    alt="Powered By" 
                                    className="h-8 object-contain max-w-full opacity-80 hover:opacity-100 transition-opacity"
                                />
                            </div>
                        ) : (
                            <div className="flex justify-center">
                                <img 
                                    src={state.settings.poweredByLogoUrl} 
                                    alt="Powered By" 
                                    className="h-6 object-contain opacity-80"
                                />
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
        {helpOpen && (
            <AppHelpManual
                initialSectionId={helpSectionIdForView(state.view.type)}
                onClose={() => setHelpOpen(false)}
            />
        )}
        </>
    );
};

// --- Main App Component ---

const App: React.FC = () => {
    const [state, setState] = useState<AppState>({
        processes: [],
        candidates: [],
        users: [],
        applications: [],
        settings: null,
        formIntegrations: [],
        interviewEvents: [],
        currentUser: null,
        view: { type: 'dashboard' },
        lastViewedProcessId: null,
        lastViewedShortlistId: null,
        lastViewedBulkProcessId: '',
        dashboardFilters: loadDashboardFilters(),
        dashboardCache: null,
        dashboardCacheLoading: false,
        loadedStandardProcessIds: [],
        loading: true,
        toasts: [],
        processEmbeddedTableActive: false,
        workControlLocked: false,
        workControlDueWeekStart: null,
    });

    // Referencia para evitar mostrar el mensaje de CORS repetidamente
    const lastCorsErrorTime = useRef<number>(0);
    const CORS_ERROR_DEBOUNCE_MS = 5 * 60 * 1000; // 5 minutos
    const backgroundLoadStartedRef = useRef(false);
    /** Evita cargas concurrentes duplicadas del mismo proceso estándar. */
    const loadingStandardProcessIdsRef = useRef<Set<string>>(new Set());

    const INITIAL_LOAD_TIMEOUT_MS = 60_000;
    const BACKGROUND_LOAD_TIMEOUT_MS = 120_000;

    useEffect(() => {
        clearAllLocalBulkColumnValues();
    }, []);

    useEffect(() => {
        const loadData = async () => {
            try {
                if (!isSupabaseConfigured()) {
                    console.warn('⚠️ Supabase no está configurado. La aplicación funcionará en modo limitado.');
                    console.warn('Por favor, configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env.local');
                    
                    const localSettings = getSettings();
                    setState(s => ({
                        ...s,
                        settings: localSettings || initialSettings,
                        loading: false,
                    }));
                    return;
                }
                
                debugLog('Loading data from Supabase (phased)...');

                const loadStep = async <T,>(
                    apiCall: (signal: AbortSignal) => Promise<T>,
                    name: string,
                    emptyFallback: T,
                    timeoutMs: number = INITIAL_LOAD_TIMEOUT_MS,
                ): Promise<T> => {
                    try {
                        const result = await runWithAbortTimeout(apiCall, timeoutMs);
                        debugLog(`Loaded ${name} from Supabase`);
                        return result;
                    } catch (error) {
                        console.error(`❌ Failed to load ${name} from Supabase:`, error);
                        if (isAbortOrTimeoutError(error)) {
                            console.warn(`⚠ ${name}: consulta cancelada por timeout (no queda ejecutándose en BD)`);
                        }
                        return emptyFallback;
                    }
                };

                const filterByUserClients = (
                    processes: Process[],
                    candidates: Candidate[],
                    currentUser: User | null
                ) => {
                    const filteredProcesses = filterProcessesForUser(currentUser, processes);
                    const allowedProcessIds = new Set(filteredProcesses.map(p => p.id));
                    const filteredCandidates = candidates.filter(c => allowedProcessIds.has(c.processId));
                    return { processes: filteredProcesses, candidates: filteredCandidates };
                };

                // Fase 1 — settings (rápido, necesario para Google Drive)
                const settings = await loadStep(
                    () => settingsApi.get(),
                    'settings',
                    getSettings() || initialSettings
                );

                // Fase 2 — usuarios y procesos en paralelo (2 consultas, no 5)
                const [users, processes] = await Promise.all([
                    loadStep(
                        () => usersApi.getAll(),
                        'users',
                        [] as User[]
                    ),
                    loadStep(
                        () => processesApi.getAllIncludingBulkSequential(false),
                        'processes',
                        [] as Process[]
                    ),
                ]);

                let sessionUserId = getStoredUserId();
                if (sessionUserId && isSessionExpired()) {
                    const expiredUser = users.find(u => u.id === sessionUserId);
                    if (expiredUser) {
                        await logUserActivityAwait({
                            userId: expiredUser.id,
                            userName: expiredUser.name,
                            category: 'session',
                            action: 'session_timeout',
                            summary: 'Sesión cerrada por inactividad',
                        });
                    }
                    expireSessionDueToInactivity();
                    sessionUserId = null;
                } else if (sessionUserId) {
                    ensureSessionActivityBaseline();
                }

                let currentUser: User | null = null;
                if (sessionUserId) {
                    currentUser = users.find(u => u.id === sessionUserId) || null;
                    if (!currentUser) {
                        try {
                            currentUser = await usersApi.getById(sessionUserId);
                        } catch {
                            currentUser = null;
                        }
                    }
                    if (currentUser) {
                        touchSessionActivity();
                        await setCurrentUser(currentUser.id).catch(() => {});
                    }
                }

                if (settings?.googleDrive?.connected && settings.googleDrive.accessToken) {
                    googleDriveService.setTokenUpdateCallback(async (accessToken, refreshToken, expiresIn) => {
                        try {
                            const updatedGoogleDrive = {
                                ...settings.googleDrive!,
                                accessToken,
                                refreshToken: refreshToken || settings.googleDrive!.refreshToken,
                                tokenExpiry: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : settings.googleDrive!.tokenExpiry,
                            };
                            const updatedSettings = await settingsApi.update({ googleDrive: updatedGoogleDrive });
                            setState(s => ({ ...s, settings: updatedSettings }));
                        } catch (error) {
                            console.error('Error actualizando token en settings:', error);
                        }
                    });
                    try {
                        await googleDriveService.initialize(settings.googleDrive);
                    } catch (error: any) {
                        console.error('❌ Error inicializando Google Drive:', error);
                        if (error.message?.includes('refresh token')) {
                            console.warn('⚠️ Google Drive requiere reconexión. El usuario deberá reconectar en Settings.');
                        }
                    }
                }

                const { processes: filteredProcesses } = filterByUserClients(
                    processes,
                    [],
                    currentUser
                );

                const bulkProcessId = currentUser
                    ? getBulkSelectedProcessId(currentUser.id) ?? ''
                    : '';

                // UI inmediata: candidatos solo al entrar a cada proceso (no precargar todos).
                setState({
                    processes: filteredProcesses,
                    candidates: [],
                    users,
                    applications: [],
                    settings,
                    formIntegrations: [],
                    interviewEvents: [],
                    currentUser,
                    view: { type: 'dashboard' },
                    lastViewedProcessId: null,
                    lastViewedShortlistId: null,
                    lastViewedBulkProcessId: bulkProcessId,
                    dashboardFilters: loadDashboardFilters(currentUser?.id),
                    dashboardCache: null,
                    dashboardCacheLoading: false,
                    loadedStandardProcessIds: [],
                    loading: false,
                    toasts: [],
                    processEmbeddedTableActive: false,
                });

                debugLog('Shell ready — loading interviews in background (candidates on demand)');

                if (!backgroundLoadStartedRef.current) {
                    backgroundLoadStartedRef.current = true;

                    void (async () => {
                        try {
                            const interviewEvents = await excludeDemoInterviewEvents(
                                currentUser,
                                await loadStep(
                                    signal => interviewsApi.getForAppWindow(signal),
                                    'interviewEvents',
                                    [] as InterviewEvent[],
                                    BACKGROUND_LOAD_TIMEOUT_MS
                                )
                            );
                            setState(s => ({ ...s, interviewEvents }));
                        } catch (error) {
                            console.warn('No se pudieron cargar entrevistas en segundo plano:', error);
                        }
                    })();

                    // Las integraciones se cargan al abrir Formularios (evita select masivo en cada sesión).
                }            } catch (error) {
                console.error('Error loading data:', error);
                // NO usar datos de prueba como fallback - usar arrays vacíos
                const loadedSettings = getSettings();
                let sessionUserId = getStoredUserId();
                if (sessionUserId && isSessionExpired()) {
                    expireSessionDueToInactivity();
                    sessionUserId = null;
                }

                let currentUser: User | null = null;
                
                if (sessionUserId) {
                    try {
                        currentUser = await usersApi.getById(sessionUserId);
                        if (currentUser) ensureSessionActivityBaseline();
                    } catch (err) {
                        console.error('Error loading current user:', err);
                    }
                }
                
                console.warn('⚠ Using empty arrays - no fallback data');
                setState({
                    processes: [],
                    candidates: [],
                    users: [],
                    applications: [],
                    settings: loadedSettings || initialSettings,
                    formIntegrations: [],
                    interviewEvents: [],
                    currentUser,
                    view: { type: 'dashboard' },
                    lastViewedProcessId: null,
                    lastViewedShortlistId: null,
                    lastViewedBulkProcessId: currentUser
                        ? getBulkSelectedProcessId(currentUser.id) ?? ''
                        : '',
                    dashboardFilters: loadDashboardFilters(currentUser?.id),
                    dashboardCache: null,
                    dashboardCacheLoading: false,
                    loadedStandardProcessIds: [],
                    loading: false,
                    toasts: [],
                    processEmbeddedTableActive: false,
                });
            }
        };

        loadData();
    }, []);

    // Helper functions para toasts (deben estar fuera de actions para evitar dependencias circulares)
    const showToastHelper = (message: string, type: 'success' | 'error' | 'loading' | 'info', duration?: number) => {
        const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        setState(s => ({
            ...s,
            toasts: [...s.toasts, { id, message, type, duration }]
        }));
        return id;
    };

    const hideToastHelper = (id: string) => {
        setState(s => ({
            ...s,
            toasts: s.toasts.filter(t => t.id !== id)
        }));
    };

    const stateRef = useRef(state);
    stateRef.current = state;
    const dashboardLoadInFlightRef = useRef(false);
    const dashboardAbortRef = useRef<AbortController | null>(null);

    const trackActivity = (
        category: UserActivityCategory,
        action: string,
        summary: string,
        details?: Record<string, unknown>,
        actor?: { id: string; name: string },
    ) => {
        const user = actor || (stateRef.current.currentUser
            ? { id: stateRef.current.currentUser.id, name: stateRef.current.currentUser.name }
            : null);
        if (!user) return;
        logUserActivitySafe({
            userId: user.id,
            userName: user.name,
            category,
            action,
            summary,
            details,
        });
    };

    const actions: AppActions = useMemo(() => ({
        login: async (email, password) => {
            const persistAndEnter = async (user: User) => {
                if (!establishSession(user.id)) {
                    throw new Error(SESSION_STORAGE_QUOTA_ERROR);
                }
                await setCurrentUser(user.id);
                await logUserActivityAwait({
                    userId: user.id,
                    userName: user.name,
                    category: 'session',
                    action: 'login',
                    summary: 'Inició sesión',
                });
                window.location.reload();
                return true;
            };
            try {
                clearMattermostSession();
                const user = await usersApi.login(email, password);
                if (user) {
                    return await persistAndEnter(user);
                }
                return false;
            } catch (error) {
                if (error instanceof Error && error.message === SESSION_STORAGE_QUOTA_ERROR) {
                    throw error;
                }
                console.error('Login error:', error);
                const user = state.users.find(u => u.email.toLowerCase() === email.toLowerCase());
                if (user && user.password === password) {
                    return await persistAndEnter(user);
                }
                return false;
            }
        },
        completeExternalLogin: async (user) => {
            if (!establishSession(user.id)) {
                throw new Error(SESSION_STORAGE_QUOTA_ERROR);
            }
            await setCurrentUser(user.id);
            await logUserActivityAwait({
                userId: user.id,
                userName: user.name,
                category: 'session',
                action: 'login',
                summary: 'Inició sesión con Mattermost',
            });
            window.location.reload();
            return true;
        },
        logout: () => {
            const user = stateRef.current.currentUser;
            const finish = () => {
                clearStoredSession();
                window.location.reload();
            };
            const revokeMm = mattermostAuthApi.logout();
            if (user) {
                void Promise.all([
                    logUserActivityAwait({
                        userId: user.id,
                        userName: user.name,
                        category: 'session',
                        action: 'logout',
                        summary: 'Cerró sesión',
                    }),
                    revokeMm,
                ]).finally(finish);
                return;
            }
            void revokeMm.finally(finish);
        },
        setView: (type, payload) => {
            if (stateRef.current.workControlLocked && type !== 'work-control') {
                type = 'work-control';
                payload = undefined;
            }
            if (type !== 'dashboard' && type !== 'intelligence') {
                dashboardAbortRef.current?.abort();
            }
            const prev = stateRef.current.view;
            setState(s => {
                // Si se está navegando a un proceso específico, guardar como último proceso visto
                if (type === 'process-view' && payload) {
                    return { ...s, view: { type, payload }, lastViewedProcessId: payload };
                }
                if (type === 'processes') {
                    if (payload === null) {
                        return { ...s, view: { type, payload: undefined }, lastViewedProcessId: null };
                    }
                    if (s.lastViewedProcessId) {
                        const processExists = s.processes.some(p => p.id === s.lastViewedProcessId);
                        if (processExists) {
                            return { ...s, view: { type: 'process-view', payload: s.lastViewedProcessId } };
                        }
                        return { ...s, view: { type, payload: undefined }, lastViewedProcessId: null };
                    }
                    return { ...s, view: { type, payload: undefined } };
                }
                if (type === 'shortlists') {
                    if (payload === null) {
                        return { ...s, view: { type, payload: undefined }, lastViewedShortlistId: null };
                    }
                    if (typeof payload === 'string' && payload) {
                        return { ...s, view: { type, payload }, lastViewedShortlistId: payload };
                    }
                    if (s.lastViewedShortlistId) {
                        return { ...s, view: { type, payload: s.lastViewedShortlistId } };
                    }
                    return { ...s, view: { type, payload: undefined } };
                }
                return { ...s, view: { type, payload } };
            });
            const nextType = type === 'processes' && payload !== null && stateRef.current.lastViewedProcessId
                ? (stateRef.current.processes.some(p => p.id === stateRef.current.lastViewedProcessId) ? 'process-view' : 'processes')
                : type;
            if (prev.type !== nextType || prev.payload !== payload) {
                const nav = navigationActivityForView(nextType);
                if (nav) {
                    const processTitle = nextType === 'process-view'
                        ? stateRef.current.processes.find(p => p.id === (payload || stateRef.current.lastViewedProcessId))?.title
                        : undefined;
                    trackActivity(
                        'navigation',
                        nav.action,
                        processTitle ? `Abrió el proceso ${processTitle}` : nav.summary,
                        processTitle ? { processTitle } : undefined,
                    );
                }
            }
        },
        setLastViewedBulkProcessId: (processId) => {
            setState(s => {
                setBulkSelectedProcessId(processId, s.currentUser?.id);
                return { ...s, lastViewedBulkProcessId: processId };
            });
        },
        setDashboardFilters: (patch) => {
            setState(s => {
                const dashboardFilters = { ...s.dashboardFilters, ...patch };
                saveDashboardFilters(dashboardFilters, s.currentUser?.id);
                return { ...s, dashboardFilters };
            });
        },
        loadDashboardCache: async (force = false) => {
            const s = stateRef.current;
            if (!force && s.dashboardCache) return;
            if (dashboardLoadInFlightRef.current && !dashboardAbortRef.current?.signal.aborted) return;

            dashboardAbortRef.current?.abort();
            const dashboardAbort = new AbortController();
            dashboardAbortRef.current = dashboardAbort;
            dashboardLoadInFlightRef.current = true;
            setState(prev => ({ ...prev, dashboardCacheLoading: true }));
            const toastId = force
                ? showToastHelper('Actualizando panel de datos...', 'loading', 0)
                : null;
            let toastCleared = false;
            const clearLoadingToast = () => {
                if (!toastId || toastCleared) return;
                toastCleared = true;
                hideToastHelper(toastId);
            };
            try {
                const cache = await fetchDashboardData(
                    s.processes,
                    s.users,
                    s.currentUser,
                    dashboardAbort.signal,
                    partial => {
                        if (dashboardAbort.signal.aborted) return;
                        setState(prev => {
                            const previous = prev.dashboardCache;
                            const cache = previous && partial.contactAttempts.length === 0
                                ? {
                                    ...partial,
                                    contactAttempts: previous.contactAttempts,
                                    schedulingLogs: previous.schedulingLogs,
                                    schedulingCycles: previous.schedulingCycles,
                                    bulkHiringActorsByProcess: Object.keys(partial.bulkHiringActorsByProcess).length > 0
                                        ? partial.bulkHiringActorsByProcess
                                        : previous.bulkHiringActorsByProcess,
                                }
                                : partial;
                            return {
                                ...prev,
                                dashboardCache: cache,
                                dashboardCacheLoading: true,
                            };
                        });
                    }
                );
                setState(prev => ({
                    ...prev,
                    dashboardCache: cache,
                    dashboardCacheLoading: false,
                }));
                clearLoadingToast();
                if (toastId) {
                    showToastHelper('Panel de datos actualizado', 'success', 2500);
                }
            } catch (error) {
                if (isAbortOrTimeoutError(error) && dashboardAbort.signal.aborted) {
                    setState(prev => ({ ...prev, dashboardCacheLoading: false }));
                    clearLoadingToast();
                    return;
                }
                console.error('Error cargando datos del panel:', error);
                setState(prev => ({ ...prev, dashboardCacheLoading: false }));
                clearLoadingToast();
                showToastHelper('No se pudo actualizar el panel de datos', 'error', 4000);
            } finally {
                if (dashboardAbortRef.current === dashboardAbort) {
                    dashboardLoadInFlightRef.current = false;
                }
            }
        },
        saveSettings: async (settings) => {
            try {
                // Actualizar en Supabase y obtener los settings actualizados
                const updatedSettings = await settingsApi.update(settings);
                
                // Inicializar Google Drive si está configurado
                if (updatedSettings?.googleDrive?.connected && updatedSettings.googleDrive.accessToken) {
                    googleDriveService.initialize(updatedSettings.googleDrive);
                } else {
                    // Limpiar si se desconectó
                    googleDriveService.setTokens('', '');
                }
                
                saveSettingsToStorage(updatedSettings); // Backup local
                setState(s => ({ ...s, settings: updatedSettings }));
                trackActivity('settings', 'save_settings', 'Actualizó la configuración');
                console.log('✅ Settings actualizados en el estado:', updatedSettings.googleDrive);
            } catch (error) {
                console.error('Error saving settings:', error);
                saveSettingsToStorage(settings);
                setState(s => ({ ...s, settings }));
            }
        },
        addProcess: async (processData) => {
            const loadingToastId = showToastHelper('Creando proceso...', 'loading', 0);
            try {
                // Si Google Drive está conectado, crear carpeta automáticamente
                let folderId = processData.googleDriveFolderId;
                let folderName = processData.googleDriveFolderName;
                
                const googleDriveConfig = state.settings?.googleDrive;
                const isGoogleDriveConnected = googleDriveConfig?.connected && googleDriveConfig?.accessToken;
                
                if (isGoogleDriveConnected && googleDriveConfig && !folderId) {
                    try {
                        hideToastHelper(loadingToastId);
                        const folderToastId = showToastHelper('Creando carpeta en Google Drive...', 'loading', 0);
                        const { googleDriveService } = await import('./lib/googleDrive');
                        googleDriveService.initialize(googleDriveConfig);
                        
                        // Crear carpeta con el nombre del proceso
                        const folderNameToCreate = processData.title || `Proceso ${Date.now()}`;
                        const rootFolderId = googleDriveConfig.rootFolderId;
                        const folder = await googleDriveService.createFolder(folderNameToCreate, rootFolderId);
                        folderId = folder.id;
                        folderName = folder.name;
                        console.log(`✅ Carpeta creada automáticamente en Google Drive: ${folderName}`);
                        hideToastHelper(folderToastId);
                        const savingToastId = showToastHelper('Guardando proceso...', 'loading', 0);
                        hideToastHelper(savingToastId);
                    } catch (error: any) {
                        console.error('Error creando carpeta automáticamente:', error);
                        // Continuar sin carpeta si falla
                    }
                }
                
                const processDataWithFolder = {
                    ...processData,
                    googleDriveFolderId: folderId,
                    googleDriveFolderName: folderName,
                };
                
                // Crear proceso en la base de datos
                const newProcess = await processesApi.create(processDataWithFolder, state.currentUser?.id);
                console.log('✅ Proceso creado en la base de datos:', newProcess.id);
                
                // Actualizar estado local
                setState(s => ({ ...s, processes: [...s.processes, newProcess] }));
                
                hideToastHelper(loadingToastId);
                showToastHelper('Proceso creado exitosamente', 'success');
                trackActivity('processes', 'create_process', `Creó el proceso ${newProcess.title || ''}`.trim(), { processTitle: newProcess.title });
                
                return newProcess;
            } catch (error: any) {
                console.error('Error adding process:', error);
                hideToastHelper(loadingToastId);
                // Verificar si es un error de permisos
                const errorMessage = error.message || 'No se pudo crear el proceso en la base de datos.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para crear procesos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al crear proceso: ${errorMessage}`, 'error', 7000);
                }
                
                // NO crear proceso local si falla en BD - esto causa que aparezca pero no se guarde
                // Re-lanzar el error para que el componente pueda manejarlo
                throw error;
            }
        },
        updateProcess: async (processData, options) => {
            const silent = options?.silent === true;
            const loadingToastId = silent ? null : showToastHelper('Guardando cambios del proceso...', 'loading', 0);
            const applyProcess = (patch: Partial<Process>) => {
                setState(s => {
                    const previous = s.processes.find(p => p.id === processData.id);
                    if (!previous && !patch.id) return s;
                    const nextProcess = {
                        ...(previous || { id: processData.id }),
                        ...patch,
                        flyerUrl: patch.flyerUrl ?? previous?.flyerUrl,
                        flyerPosition: patch.flyerPosition ?? previous?.flyerPosition,
                        bulkConfig: patch.bulkConfig ?? previous?.bulkConfig,
                    } as Process;
                    const processes = previous
                        ? s.processes.map(p => p.id === processData.id ? nextProcess : p)
                        : [...s.processes, nextProcess];
                    if (isProcessActive(nextProcess.status)) {
                        return { ...s, processes };
                    }
                    return {
                        ...s,
                        processes,
                        candidates: s.candidates.filter(c => c.processId !== processData.id),
                        loadedStandardProcessIds: s.loadedStandardProcessIds.filter(id => id !== processData.id),
                    };
                });
            };
            try {
                const updated = await processesApi.update(processData.id, processData);
                applyProcess(updated);
                
                if (loadingToastId) hideToastHelper(loadingToastId);
                if (!silent) showToastHelper('Proceso actualizado exitosamente', 'success');
                trackActivity('processes', 'update_process', `Actualizó el proceso ${processData.title || ''}`.trim());
            } catch (error: any) {
                console.error('Error updating process:', error);
                if (loadingToastId) hideToastHelper(loadingToastId);
                const persistedStatus = error?.statusPersisted as Process['status'] | undefined;
                if (persistedStatus) {
                    applyProcess({ id: processData.id, status: persistedStatus });
                } else if (processData.status) {
                    try {
                        const stored = await processesApi.getStatus(processData.id);
                        if (stored) applyProcess({ id: processData.id, status: stored });
                    } catch {
                        /* el listado se queda como estaba si no se puede confirmar */
                    }
                }
                
                if (!silent) {
                    const errorMessage = error.message || 'No se pudo actualizar el proceso en la base de datos.';
                    const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                    if (isPermissionError) {
                        showToastHelper('Error de permisos: No tienes permisos para actualizar procesos. Verifica tu rol de usuario.', 'error', 7000);
                    } else {
                        showToastHelper(`Error al actualizar proceso: ${errorMessage}`, 'error', 7000);
                    }
                }
                throw error;
            }
        },
        reloadProcesses: async () => {
            try {
                const processes = filterProcessesForUser(
                    state.currentUser,
                    await processesApi.getAllIncludingBulkSequential()
                );
                setState(s => ({ ...s, processes }));
            } catch (error: any) {
                console.error('Error reloading processes:', error);
                
                // Detectar errores de CORS (con debouncing para evitar mensajes repetitivos)
                if (isCorsError(error)) {
                    const now = Date.now();
                    const timeSinceLastError = now - lastCorsErrorTime.current;
                    
                    // Solo mostrar el mensaje si han pasado al menos 5 minutos desde el último
                    if (timeSinceLastError >= CORS_ERROR_DEBOUNCE_MS) {
                        lastCorsErrorTime.current = now;
                        const corsMessage = getErrorMessage(error);
                        showToastHelper(
                            corsMessage,
                            'error',
                            15000
                        );
                    } else {
                        // Silenciar el error si ya se mostró recientemente
                        console.warn('CORS error detected but message suppressed (debounced)');
                    }
                    return;
                }
                
                const errorMessage = error.message || '';
                const errorCode = error.code || '';
                
                // Detectar errores de límite de egress/quota de Supabase
                const isQuotaError = errorMessage.includes('quota') || 
                                    errorMessage.includes('egress') || 
                                    errorMessage.includes('limit') ||
                                    errorMessage.includes('exceeded') ||
                                    errorCode === 'PGRST301' ||
                                    errorCode === 'PGRST302';
                
                if (isQuotaError) {
                    showToastHelper(
                        '⚠️ Límite de transferencia de Supabase alcanzado. Algunos cambios pueden no verse. Considera actualizar tu plan.',
                        'error',
                        10000
                    );
                } else {
                    // Solo mostrar error si no es silencioso (errores de red, permisos, etc.)
                    const isNetworkError = errorMessage.includes('network') || 
                                         errorMessage.includes('timeout') ||
                                         errorMessage.includes('fetch');
                    if (isNetworkError) {
                        showToastHelper(
                            '⚠️ Problema de conexión. Los cambios pueden no verse en tiempo real.',
                            'info',
                            5000
                        );
                    }
                }
            }
        },
        reloadCandidates: async () => {
            try {
                const loadedIds = stateRef.current.loadedStandardProcessIds;
                if (loadedIds.length === 0) {
                    debugLog('reloadCandidates: no hay procesos estándar cargados aún');
                    return;
                }

                const activeCandidates = await candidatesApi.getAll(
                    false,
                    false,
                    undefined,
                    loadedIds
                );

                const loadedIdSet = new Set(loadedIds);
                const incomingCountByProcess = new Map<string, number>();
                for (const candidate of activeCandidates) {
                    if (!candidate.processId) continue;
                    incomingCountByProcess.set(
                        candidate.processId,
                        (incomingCountByProcess.get(candidate.processId) || 0) + 1
                    );
                }

                let candidatesForRelations: Candidate[] = [];
                setState(s => {
                    const archivedCandidates = s.candidates.filter(c => c.archived === true);
                    const activeIds = new Set(activeCandidates.map(c => c.id));
                    const preservedArchived = archivedCandidates.filter(c => !activeIds.has(c.id));
                    const keptFromLoadedProcesses = s.candidates.filter(c => {
                        if (c.archived || !loadedIdSet.has(c.processId)) return false;
                        // Una respuesta vacía (500, timeout) no debe borrar la lista ya visible.
                        return (incomingCountByProcess.get(c.processId) || 0) === 0;
                    });
                    const otherProcessCandidates = s.candidates.filter(
                        c =>
                            !c.archived &&
                            !loadedIds.includes(c.processId)
                    );
                    const incomingForLoaded = activeCandidates.filter(
                        c => c.processId && loadedIdSet.has(c.processId) && (incomingCountByProcess.get(c.processId) || 0) > 0
                    );
                    candidatesForRelations = [
                        ...incomingForLoaded,
                        ...keptFromLoadedProcesses,
                        ...otherProcessCandidates,
                        ...preservedArchived,
                    ];
                    return {
                        ...s,
                        candidates: candidatesForRelations,
                    };
                });

                void (async () => {
                    try {
                        const enriched = await runWithAbortTimeout(
                            signal => candidatesApi.enrichWithRelations(candidatesForRelations, signal),
                            BACKGROUND_LOAD_TIMEOUT_MS
                        );
                        setState(s => ({ ...s, candidates: enriched }));
                    } catch (error) {
                        console.warn('Error cargando relaciones de candidatos:', error);
                    }
                })();
            } catch (error: any) {
                console.error('Error reloading candidates:', error);
                
                // Detectar errores de CORS (con debouncing para evitar mensajes repetitivos)
                if (isCorsError(error)) {
                    const now = Date.now();
                    const timeSinceLastError = now - lastCorsErrorTime.current;
                    
                    // Solo mostrar el mensaje si han pasado al menos 5 minutos desde el último
                    if (timeSinceLastError >= CORS_ERROR_DEBOUNCE_MS) {
                        lastCorsErrorTime.current = now;
                        const corsMessage = getErrorMessage(error);
                        showToastHelper(
                            corsMessage,
                            'error',
                            15000
                        );
                    } else {
                        // Silenciar el error si ya se mostró recientemente
                        console.warn('CORS error detected but message suppressed (debounced)');
                    }
                    return;
                }
                
                const errorMessage = error.message || '';
                const errorCode = error.code || '';
                
                // Detectar errores de límite de egress/quota de Supabase
                const isQuotaError = errorMessage.includes('quota') || 
                                    errorMessage.includes('egress') || 
                                    errorMessage.includes('limit') ||
                                    errorMessage.includes('exceeded') ||
                                    errorCode === 'PGRST301' ||
                                    errorCode === 'PGRST302';
                
                if (isQuotaError) {
                    showToastHelper(
                        '⚠️ Límite de transferencia de Supabase alcanzado. Algunos cambios pueden no verse. Considera actualizar tu plan.',
                        'error',
                        10000
                    );
                } else {
                    // Solo mostrar error si no es silencioso (errores de red, permisos, etc.)
                    const isNetworkError = errorMessage.includes('network') || 
                                         errorMessage.includes('timeout') ||
                                         errorMessage.includes('fetch');
                    if (isNetworkError) {
                        showToastHelper(
                            '⚠️ Problema de conexión. Los cambios pueden no verse en tiempo real.',
                            'info',
                            5000
                        );
                    }
                }
            }
        },
        ensureProcessCandidatesLoaded: async (processId: string, force = false) => {
            const current = stateRef.current;
            const process = current.processes.find(p => p.id === processId);
            if (isDemoProcessId(processId) && !canViewDemoOnlyContent(current.currentUser)) return;
            if (process?.isBulkProcess) return;

            // Stand By / cerrados: sin precarga automática; solo si el usuario abre el proceso (force).
            if (!force && !isProcessActive(process?.status)) return;

            const alreadyLoaded = current.loadedStandardProcessIds.includes(processId);
            const existing = current.candidates.filter(c => c.processId === processId && !c.archived);
            // Lista vacía en memoria: volver a pedir, aunque el proceso figure como cargado.
            const needsLoad = force || !alreadyLoaded || existing.length === 0;
            const needsRelations =
                !force &&
                alreadyLoaded &&
                existing.some(
                    c =>
                        (c.history?.length ?? 0) === 0 &&
                        (c.postIts?.length ?? 0) === 0 &&
                        (c.comments?.length ?? 0) === 0
                );
            if (!needsLoad && !needsRelations) return;
            if (loadingStandardProcessIdsRef.current.has(processId)) return;

            loadingStandardProcessIdsRef.current.add(processId);
            try {
                const loaded = needsLoad
                    ? await candidatesApi.getByProcess(processId, false, true)
                    : await candidatesApi.enrichWithRelations(existing);
                setState(s => {
                    const currentForProcess = s.candidates.filter(c => c.processId === processId && !c.archived);
                    if (loaded.length === 0 && currentForProcess.length > 0) {
                        return s;
                    }
                    const others = s.candidates.filter(c => c.processId !== processId);
                    const archived = s.candidates.filter(c => c.processId === processId && c.archived);
                    const loadedIds = s.loadedStandardProcessIds.includes(processId)
                        ? s.loadedStandardProcessIds
                        : [...s.loadedStandardProcessIds, processId];
                    return {
                        ...s,
                        candidates: [...others, ...loaded, ...archived],
                        loadedStandardProcessIds: loadedIds,
                    };
                });
            } catch (error) {
                console.warn(`No se pudieron cargar candidatos del proceso ${processId}:`, error);
            } finally {
                loadingStandardProcessIdsRef.current.delete(processId);
            }
        },
        ensureProcessesWithStatus: async (status: ProcessStatus) => {
            if (isProcessActive(status)) return;
            try {
                const [regular, bulk] = await Promise.all([
                    processesApi.getAll(false, { statuses: [status] }),
                    processesApi.getAllBulkProcesses(false, { statuses: [status] }).catch(() => [] as Process[]),
                ]);
                const visible = filterProcessesForUser(stateRef.current.currentUser, [...regular, ...bulk]);
                setState(s => {
                    const byId = new Map(s.processes.map(p => [p.id, p]));
                    for (const p of visible) {
                        byId.set(p.id, p);
                    }
                    return { ...s, processes: Array.from(byId.values()) };
                });
            } catch (error) {
                console.warn(`No se pudieron cargar procesos en estado ${status}:`, error);
            }
        },
        ensureAllProcessesLoaded: async () => {
            try {
                const [regular, bulk] = await Promise.all([
                    processesApi.getAll(false, { activeOnly: false }),
                    processesApi.getAllBulkProcesses(false, { activeOnly: false }).catch(() => [] as Process[]),
                ]);
                const visible = filterProcessesForUser(stateRef.current.currentUser, [...regular, ...bulk]);
                setState(s => {
                    const byId = new Map(s.processes.map(p => [p.id, p]));
                    for (const p of visible) {
                        byId.set(p.id, p);
                    }
                    return { ...s, processes: Array.from(byId.values()) };
                });
            } catch (error) {
                console.warn('No se pudieron cargar todos los procesos:', error);
            }
        },
        deleteProcess: async (processId) => {
            try {
                // Obtener el proceso antes de eliminarlo para acceder a la carpeta de Google Drive
                const processToDelete = state.processes.find(p => p.id === processId);
                
                // Eliminar en la base de datos PRIMERO (esto también eliminará candidatos y relaciones)
                await processesApi.delete(processId);
                console.log(`✅ Proceso eliminado de la base de datos: ${processId}`);
                trackActivity('processes', 'delete_process', `Eliminó el proceso ${processToDelete?.title || ''}`.trim());
                
                // Eliminar carpeta de Google Drive si existe (después de eliminar en BD)
                if (processToDelete?.googleDriveFolderId) {
                    const googleDriveConfig = state.settings?.googleDrive;
                    const isGoogleDriveConnected = googleDriveConfig?.connected && googleDriveConfig?.accessToken;
                    
                    if (isGoogleDriveConnected && googleDriveConfig) {
                        try {
                            const { googleDriveService } = await import('./lib/googleDrive');
                            googleDriveService.initialize(googleDriveConfig);
                            await googleDriveService.deleteFolder(processToDelete.googleDriveFolderId);
                            console.log(`✅ Carpeta eliminada de Google Drive: ${processToDelete.googleDriveFolderName}`);
                        } catch (error: any) {
                            console.error('Error eliminando carpeta de Google Drive:', error);
                            // No lanzar error, la carpeta puede no existir o ya estar eliminada
                            // La eliminación del proceso ya fue exitosa
                        }
                    }
                }
                
                // Solo actualizar el estado local si la eliminación en BD fue exitosa
                setState(s => ({
                    ...s,
                    processes: s.processes.filter(p => p.id !== processId),
                    candidates: s.candidates.filter(c => c.processId !== processId),
                    loadedStandardProcessIds: s.loadedStandardProcessIds.filter(id => id !== processId),
                }));
            } catch (error: any) {
                console.error('Error deleting process:', error);
                // Mostrar error al usuario
                alert(`Error al eliminar el proceso: ${error.message || 'No se pudo eliminar el proceso. Verifique los permisos y la conexión a la base de datos.'}`);
                // NO actualizar el estado local si falla la eliminación en BD
                throw error; // Re-lanzar el error para que el componente pueda manejarlo
            }
        },
        addCandidate: async (candidateData, options) => {
            const silent = options?.silent ?? false;
            const skipGoogleDrive = options?.skipGoogleDrive ?? false;
            const loadingToastId = silent ? null : showToastHelper('Creando candidato...', 'loading', 0);
            try {
                // Si Google Drive está conectado y el proceso tiene carpeta, crear carpeta del candidato
                let folderId = candidateData.googleDriveFolderId;
                let folderName = candidateData.googleDriveFolderName;
                
                const googleDriveConfig = state.settings?.googleDrive;
                const isGoogleDriveConnected = googleDriveConfig?.connected && googleDriveConfig?.accessToken;
                const process = state.processes.find(p => p.id === candidateData.processId);
                const processHasFolder = process?.googleDriveFolderId;
                
                if (!skipGoogleDrive && isGoogleDriveConnected && googleDriveConfig && processHasFolder) {
                    try {
                        hideToastHelper(loadingToastId);
                        const folderToastId = showToastHelper('Verificando carpeta en Google Drive...', 'loading', 0);
                        const { googleDriveService } = await import('./lib/googleDrive');
                        googleDriveService.initialize(googleDriveConfig);
                        
                        // Usar getOrCreateCandidateFolder para evitar duplicados
                        // Si ya hay una carpeta guardada, la verifica. Si no, busca por nombre o crea una nueva.
                        const candidateFolderName = candidateData.name || `Candidato_${Date.now()}`;
                        const folder = await googleDriveService.getOrCreateCandidateFolder(
                            candidateFolderName,
                            process.googleDriveFolderId,
                            folderId // Pasar la carpeta existente si hay una
                        );
                        folderId = folder.id;
                        folderName = folder.name;
                        console.log(`✅ Carpeta del candidato identificada/creada en Google Drive: ${folderName} (${folderId}) dentro de ${process.googleDriveFolderName}`);
                        hideToastHelper(folderToastId);
                        const savingToastId = showToastHelper('Guardando candidato...', 'loading', 0);
                        hideToastHelper(savingToastId);
                    } catch (error: any) {
                        console.error('Error verificando/creando carpeta del candidato:', error);
                        // Continuar sin carpeta si falla
                    }
                }
                
                const candidateDataWithFolder = {
                    ...candidateData,
                    googleDriveFolderId: folderId,
                    googleDriveFolderName: folderName,
                };
                
                const newCandidate = await candidatesApi.create(candidateDataWithFolder, state.currentUser?.id, {
                    createdByName: state.currentUser?.name || state.currentUser?.email,
                });
                
                // Recargar el candidato desde la BD para asegurar que tiene todos los datos (attachments, history, etc.)
                let finalCandidate = newCandidate;
                const markProcessLoaded = (s: AppState, processId: string): string[] =>
                    s.loadedStandardProcessIds.includes(processId) ||
                    s.processes.find(p => p.id === processId)?.isBulkProcess
                        ? s.loadedStandardProcessIds
                        : [...s.loadedStandardProcessIds, processId];

                try {
                    const reloadedCandidate = await candidatesApi.getById(newCandidate.id);
                    if (reloadedCandidate) {
                        finalCandidate = reloadedCandidate;
                        // Actualizar estado con el candidato completo recargado desde la BD
                        setState(s => {
                            // Verificar si ya existe (por si acaso)
                            const existingIndex = s.candidates.findIndex(c => c.id === reloadedCandidate.id);
                            if (existingIndex >= 0) {
                                // Reemplazar el existente
                                const updated = [...s.candidates];
                                updated[existingIndex] = reloadedCandidate;
                                return {
                                    ...s,
                                    candidates: updated,
                                    loadedStandardProcessIds: markProcessLoaded(s, reloadedCandidate.processId),
                                };
                            } else {
                                // Agregar nuevo
                                return {
                                    ...s,
                                    candidates: [...s.candidates, reloadedCandidate],
                                    loadedStandardProcessIds: markProcessLoaded(s, reloadedCandidate.processId),
                                };
                            }
                        });
                    } else {
                        // Si no se puede recargar, usar el que se creó
                        setState(s => ({
                            ...s,
                            candidates: [...s.candidates, newCandidate],
                            loadedStandardProcessIds: markProcessLoaded(s, newCandidate.processId),
                        }));
                    }
                } catch (reloadError) {
                    console.warn('Error recargando candidato después de crear, usando el retornado:', reloadError);
                    // Si falla la recarga, usar el candidato retornado
                    setState(s => ({
                        ...s,
                        candidates: [...s.candidates, newCandidate],
                        loadedStandardProcessIds: markProcessLoaded(s, newCandidate.processId),
                    }));
                }
                
                if (loadingToastId) hideToastHelper(loadingToastId);
                if (!silent) showToastHelper('Candidato creado exitosamente', 'success');
                trackActivity('candidates', 'create_candidate', `Registró al candidato ${finalCandidate.name || ''}`.trim(), { candidateName: finalCandidate.name });
                
                // Retornar el candidato final para que pueda ser usado por quien llama
                return finalCandidate;
            } catch (error: any) {
                console.error('Error adding candidate:', error);
                if (loadingToastId) hideToastHelper(loadingToastId);
                
                // Verificar si es un error de permisos
                const errorMessage = error.message || 'No se pudo crear el candidato en la base de datos.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para crear candidatos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al crear candidato: ${errorMessage}`, 'error', 7000);
                }
                
                // NO crear candidato local si falla en BD - esto causa que aparezca pero no se guarde
                // Re-lanzar el error para que el componente pueda manejarlo si es necesario
                throw error;
            }
        },
        updateCandidate: async (candidateData, movedBy) => {
            const loadingToastId = showToastHelper('Guardando cambios del candidato...', 'loading', 0);
            try {
                // Si se está cambiando la etapa (stageId), limpiar criticalStageReviewedAt
                const currentCandidate = state.candidates.find(c => c.id === candidateData.id);
                let updatedCandidateData = candidateData;
                
                if (currentCandidate && candidateData.stageId !== currentCandidate.stageId) {
                    // El candidato se movió a otra etapa, limpiar la marca de revisado
                    updatedCandidateData = {
                        ...candidateData,
                        criticalStageReviewedAt: undefined
                    };
                }
                
                // IMPORTANTE: Si no se pasan attachments explícitamente, preservar los existentes
                // Esto evita que se eliminen attachments al cambiar de etapa u otros campos
                if (updatedCandidateData.attachments === undefined && currentCandidate) {
                    updatedCandidateData = {
                        ...updatedCandidateData,
                        attachments: currentCandidate.attachments || []
                    };
                }
                
                const actorId = toUuidOrNull(movedBy) || state.currentUser?.id;
                const updated = await candidatesApi.update(updatedCandidateData.id, updatedCandidateData, actorId);
                const previous = currentCandidate;
                const mergedUpdated = previous
                    ? {
                        ...previous,
                        ...updated,
                        processId: updated.processId || previous.processId,
                        stageId: updated.stageId || previous.stageId,
                        attachments: updated.attachments?.length ? updated.attachments : (previous.attachments || []),
                    }
                    : updated;
                const stageChanged = previous && previous.stageId !== updated.stageId;
                const processChanged = previous && previous.processId !== updated.processId;
                trackActivity(
                    'candidates',
                    processChanged ? 'transfer_candidate' : stageChanged ? 'change_stage' : 'edit_candidate',
                    processChanged
                        ? `Trasladó a ${updated.name}`
                        : stageChanged
                            ? `Cambió de etapa a ${updated.name}`
                            : `Editó a ${mergedUpdated.name}`,
                    { candidateName: mergedUpdated.name },
                );
                // Actualizar solo ese candidato. No reemplazar la lista del proceso.
                setState(s => {
                    const existingIndex = s.candidates.findIndex(c => c.id === candidateData.id);
                    if (existingIndex >= 0) {
                        const updatedCandidates = [...s.candidates];
                        updatedCandidates[existingIndex] = mergedUpdated;
                        return { ...s, candidates: updatedCandidates };
                    }
                    return { ...s, candidates: [...s.candidates, mergedUpdated] };
                });
                hideToastHelper(loadingToastId);
                showToastHelper('Candidato actualizado exitosamente', 'success');
            } catch (error: any) {
                console.error('Error updating candidate:', error);
                hideToastHelper(loadingToastId);
                
                // Verificar si es un error de permisos
                const errorMessage = error.message || 'No se pudo actualizar el candidato en la base de datos.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para actualizar candidatos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al actualizar candidato: ${errorMessage}`, 'error', 7000);
                }
                
                // NO actualizar estado local si falla en BD - esto causa que parezca guardado pero no se guarde
                // Re-lanzar el error para que el componente pueda manejarlo
                throw error;
            }
        },
        deleteCandidate: async (candidateId) => {
            try {
                await candidatesApi.delete(candidateId);
                const deletedName = stateRef.current.candidates.find(c => c.id === candidateId)?.name;
                trackActivity('candidates', 'delete_candidate', `Eliminó al candidato ${deletedName || ''}`.trim(), { candidateName: deletedName });
                setState(s => ({ ...s, candidates: s.candidates.filter(c => c.id !== candidateId) }));
            } catch (error: any) {
                console.error('Error deleting candidate:', error);
                // Verificar si es un error de permisos
                const errorMessage = error.message || 'No se pudo eliminar el candidato de la base de datos.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para eliminar candidatos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al eliminar candidato: ${errorMessage}`, 'error', 7000);
                }
                
                // NO eliminar del estado local si falla en BD - esto causa que parezca eliminado pero no se eliminó
                throw error;
            }
        },
        moveCandidateToProcess: async (candidateId, targetProcessId) => {
            const candidate = state.candidates.find(c => c.id === candidateId);
            const targetProcess = state.processes.find(p => p.id === targetProcessId);

            if (!candidate || !targetProcess || !targetProcess.stages.length) {
                throw new Error('Candidato o proceso no encontrado, o el proceso no tiene etapas');
            }

            const firstStageId = targetProcess.stages[0].id;
            const movedBy = state.currentUser?.id;

            try {
                // Actualizar en la base de datos usando updateCandidate
                const updatedCandidate: Candidate = {
                    ...candidate,
                    processId: targetProcessId,
                    stageId: firstStageId,
                };

                await actions.updateCandidate(updatedCandidate, movedBy);
                
                // Actualizar el estado local inmediatamente para reflejar el cambio
                setState(s => {
                    const existingIndex = s.candidates.findIndex(c => c.id === candidateId);
                    if (existingIndex >= 0) {
                        const updatedCandidates = [...s.candidates];
                        updatedCandidates[existingIndex] = {
                            ...updatedCandidates[existingIndex],
                            processId: targetProcessId,
                            stageId: firstStageId,
                        };
                        return { ...s, candidates: updatedCandidates };
                    }
                    return s;
                });
            } catch (error: any) {
                console.error('Error moving candidate to process:', error);
                const errorMessage = error.message || 'No se pudo mover el candidato al proceso.';
                showToastHelper(`Error al mover candidato: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        duplicateCandidateToProcess: async (candidateId, targetProcessId) => {
            const originalCandidate = state.candidates.find(c => c.id === candidateId);
            const targetProcess = state.processes.find(p => p.id === targetProcessId);

            if (!originalCandidate || !targetProcess || !targetProcess.stages.length) {
                throw new Error('Candidato o proceso no encontrado, o el proceso no tiene etapas');
            }

            const firstStageId = targetProcess.stages[0].id;

            try {
                // Crear nuevo candidato en la base de datos usando addCandidate
                const { id, history, ...candidateData } = originalCandidate;
                const newCandidate = await actions.addCandidate({
                    ...candidateData,
                    processId: targetProcessId,
                    stageId: firstStageId,
                    archived: false,
                });
                
                // El candidato ya se agregó al estado en addCandidate, no necesitamos hacer nada más aquí
                console.log('✅ Candidato duplicado exitosamente:', newCandidate.id);
            } catch (error: any) {
                console.error('Error duplicating candidate to process:', error);
                const errorMessage = error.message || 'No se pudo duplicar el candidato al proceso.';
                showToastHelper(`Error al duplicar candidato: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        addUser: async (userData) => {
            try {
                const newUser = await usersApi.create(userData);
                setState(s => ({ ...s, users: [...s.users, newUser] }));
                showToastHelper('Usuario creado correctamente', 'success', 3000);
                trackActivity('users', 'create_user', `Creó al usuario ${newUser.name}`);
            } catch (error: any) {
                console.error('Error adding user:', error);
                const errorMessage = error?.message || 'No se pudo guardar el usuario en la base de datos.';
                showToastHelper(`Error al crear usuario: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        updateUser: async (userData) => {
            try {
                const updated = await usersApi.update(userData.id, userData);
                setState(s => ({ ...s, users: s.users.map(u => u.id === userData.id ? updated : u) }));
                showToastHelper('Usuario actualizado correctamente', 'success', 3000);
                trackActivity('users', 'update_user', `Actualizó al usuario ${updated.name}`);
            } catch (error: any) {
                console.error('Error updating user:', error);
                const errorMessage = error?.message || 'No se pudo actualizar el usuario en la base de datos.';
                showToastHelper(`Error al actualizar usuario: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        deleteUser: async (userId) => {
            try {
                console.log('Deleting user:', userId);
                await usersApi.delete(userId);
                console.log('User deleted successfully from Supabase');
                const deletedName = stateRef.current.users.find(u => u.id === userId)?.name;
                trackActivity('users', 'delete_user', `Eliminó al usuario ${deletedName || ''}`.trim());
                // Actualizar estado local
                setState(s => ({ ...s, users: s.users.filter(u => u.id !== userId) }));
            } catch (error) {
                console.error('Error deleting user from Supabase:', error);
                // Aún así, actualizar el estado local para que la UI se actualice
                // El usuario verá que desapareció, aunque no se haya eliminado en la BD
                setState(s => ({ ...s, users: s.users.filter(u => u.id !== userId) }));
                // Mostrar mensaje de error al usuario
                alert('Error al eliminar el usuario. Por favor, verifica la consola para más detalles.');
            }
        },
        addFormIntegration: async (integrationData) => {
            try {
                const newIntegration = await formIntegrationsApi.create(integrationData);
                setState(s => ({ ...s, formIntegrations: [...s.formIntegrations, newIntegration] }));
                showToastHelper('Integración creada exitosamente', 'success', 3000);
                trackActivity('settings', 'create_form', 'Creó una integración de formulario');
                return newIntegration;
            } catch (error: any) {
                console.error('Error creating form integration:', error);
                const errorMessage = error.message || 'No se pudo crear la integración.';
                showToastHelper(`Error al crear integración: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        updateFormIntegration: async (integrationId, integrationData) => {
            try {
                const updated = await formIntegrationsApi.update(integrationId, integrationData);
                setState(s => ({ 
                    ...s, 
                    formIntegrations: s.formIntegrations.map(fi => 
                        fi.id === integrationId ? updated : fi
                    ) 
                }));
                showToastHelper('Integración actualizada exitosamente', 'success', 3000);
            } catch (error: any) {
                console.error('Error updating form integration:', error);
                const errorMessage = error.message || 'No se pudo actualizar la integración.';
                showToastHelper(`Error al actualizar integración: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        deleteFormIntegration: async (integrationId) => {
            try {
                await formIntegrationsApi.delete(integrationId);
                setState(s => ({ ...s, formIntegrations: s.formIntegrations.filter(fi => fi.id !== integrationId) }));
                showToastHelper('Integración eliminada exitosamente', 'success', 3000);
            } catch (error: any) {
                console.error('Error deleting form integration:', error);
                const errorMessage = error.message || 'No se pudo eliminar la integración.';
                showToastHelper(`Error al eliminar integración: ${errorMessage}`, 'error', 7000);
                throw error;
            }
        },
        addInterviewEvent: async (eventData) => {
            const actor = {
                userId: state.currentUser?.id,
                userName: state.currentUser?.name || state.currentUser?.email || undefined,
            };
            const processId = state.candidates.find(c => c.id === eventData.candidateId)?.processId;
            try {
                const newEvent = await interviewsApi.create(eventData, state.currentUser?.id);
                setState(s => ({ ...s, interviewEvents: [...s.interviewEvents, newEvent] }));
                trackActivity('calendar', 'schedule_interview', 'Agendó una entrevista');
                const { interviewSchedulingApi } = await import('./lib/api/interviewScheduling');
                void interviewSchedulingApi.recordScheduled(newEvent, actor, processId);
                return newEvent;
            } catch (error) {
                console.error('Error adding interview event:', error);
                const newEvent: InterviewEvent = { ...eventData, id: `evt-${Date.now()}` };
                setState(s => ({ ...s, interviewEvents: [...s.interviewEvents, newEvent] }));
                return newEvent;
            }
        },
        updateInterviewEvent: async (eventData) => {
            const previous = state.interviewEvents.find(e => e.id === eventData.id);
            const actor = {
                userId: state.currentUser?.id,
                userName: state.currentUser?.name || state.currentUser?.email || undefined,
            };
            const processId = state.candidates.find(c => c.id === eventData.candidateId)?.processId;
            try {
                const updated = await interviewsApi.update(eventData.id, eventData);
                setState(s => ({ ...s, interviewEvents: s.interviewEvents.map(e => e.id === eventData.id ? updated : e) }));
                const { interviewSchedulingApi } = await import('./lib/api/interviewScheduling');
                void interviewSchedulingApi.recordRescheduled(updated, actor, previous, processId);
            } catch (error) {
                console.error('Error updating interview event:', error);
                setState(s => ({ ...s, interviewEvents: s.interviewEvents.map(e => e.id === eventData.id ? eventData : e) }));
            }
        },
        deleteInterviewEvent: async (eventId) => {
            const previous = state.interviewEvents.find(e => e.id === eventId);
            const actor = {
                userId: state.currentUser?.id,
                userName: state.currentUser?.name || state.currentUser?.email || undefined,
            };
            const processId = previous
                ? state.candidates.find(c => c.id === previous.candidateId)?.processId
                : undefined;
            try {
                await interviewsApi.delete(eventId);
                setState(s => ({ ...s, interviewEvents: s.interviewEvents.filter(e => e.id !== eventId) }));
                if (previous) {
                    const { interviewSchedulingApi } = await import('./lib/api/interviewScheduling');
                    void interviewSchedulingApi.recordCancelled(previous, actor, processId);
                }
            } catch (error) {
                console.error('Error deleting interview event:', error);
                setState(s => ({ ...s, interviewEvents: s.interviewEvents.filter(e => e.id !== eventId) }));
            }
        },
        refreshInterviewEvents: async () => {
            try {
                const events = await excludeDemoInterviewEvents(
                    state.currentUser,
                    await interviewsApi.getForAppWindow()
                );
                setState(s => ({ ...s, interviewEvents: events }));
            } catch (error) {
                console.error('Error refreshing interview events:', error);
            }
        },
        loadFormIntegrations: async () => {
            try {
                const integrations = await runWithAbortTimeout(
                    signal => formIntegrationsApi.getAll(signal),
                    INITIAL_LOAD_TIMEOUT_MS
                );
                setState(s => ({ ...s, formIntegrations: integrations }));
            } catch (error) {
                console.error('Error loading form integrations:', error);
            }
        },
        addPostIt: async (candidateId, postItData) => {
            try {
                const newPostIt = await postItsApi.create(candidateId, postItData);
                const candidateName = stateRef.current.candidates.find(c => c.id === candidateId)?.name;
                trackActivity('comments', 'add_note', `Añadió una nota${candidateName ? ` a ${candidateName}` : ''}`, { candidateName });
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const updatedPostIts = [...(candidate.postIts || []), newPostIt];
                    const updatedCandidate = { ...candidate, postIts: updatedPostIts };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            } catch (error) {
                console.error('Error adding post-it:', error);
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const newPostIt: PostIt = { ...postItData, id: `postit-${Date.now()}`, createdAt: new Date().toISOString() };
                    const updatedPostIts = [...(candidate.postIts || []), newPostIt];
                    const updatedCandidate = { ...candidate, postIts: updatedPostIts };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            }
        },
        deletePostIt: async (candidateId, postItId) => {
            try {
                await postItsApi.delete(postItId);
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const updatedPostIts = (candidate.postIts || []).filter(p => p.id !== postItId);
                    const updatedCandidate = { ...candidate, postIts: updatedPostIts };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            } catch (error) {
                console.error('Error deleting post-it:', error);
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const updatedPostIts = (candidate.postIts || []).filter(p => p.id !== postItId);
                    const updatedCandidate = { ...candidate, postIts: updatedPostIts };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            }
        },
        addComment: async (candidateId, commentData) => {
            try {
                const newComment = await commentsApi.create(candidateId, commentData);
                const candidateName = stateRef.current.candidates.find(c => c.id === candidateId)?.name;
                trackActivity('comments', 'add_comment', `Comentó${candidateName ? ` a ${candidateName}` : ''}`, { candidateName });
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const updatedComments = [...(candidate.comments || []), newComment];
                    const updatedCandidate = { ...candidate, comments: updatedComments };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            } catch (error) {
                console.error('Error adding comment:', error);
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const newComment: Comment = { ...commentData, id: `comment-${Date.now()}`, createdAt: new Date().toISOString() };
                    const updatedComments = [...(candidate.comments || []), newComment];
                    const updatedCandidate = { ...candidate, comments: updatedComments };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            }
        },
        deleteComment: async (candidateId, commentId) => {
            try {
                await commentsApi.delete(commentId);
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const updatedComments = (candidate.comments || []).filter(c => c.id !== commentId);
                    const updatedCandidate = { ...candidate, comments: updatedComments };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            } catch (error) {
                console.error('Error deleting comment:', error);
                setState(s => {
                    const candidate = s.candidates.find(c => c.id === candidateId);
                    if (!candidate) return s;
                    const updatedComments = (candidate.comments || []).filter(c => c.id !== commentId);
                    const updatedCandidate = { ...candidate, comments: updatedComments };
                    return { ...s, candidates: s.candidates.map(c => c.id === candidateId ? updatedCandidate : c) };
                });
            }
        },
        archiveCandidate: async (candidateId) => {
            try {
                const updated = await candidatesApi.archive(candidateId);
                trackActivity('candidates', 'archive_candidate', `Archivó a ${updated.name}`, { candidateName: updated.name });
                setState(s => ({ ...s, candidates: s.candidates.map(c => c.id === candidateId ? updated : c) }));
            } catch (error: any) {
                console.error('Error archiving candidate:', error);
                const errorMessage = error.message || 'No se pudo archivar el candidato.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para archivar candidatos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al archivar candidato: ${errorMessage}`, 'error', 7000);
                }
                
                // NO actualizar estado local si falla en BD
                throw error;
            }
        },
        restoreCandidate: async (candidateId) => {
            try {
                const updated = await candidatesApi.restore(candidateId);
                trackActivity('candidates', 'restore_candidate', `Restauró a ${updated.name}`, { candidateName: updated.name });
                setState(s => ({ ...s, candidates: s.candidates.map(c => c.id === candidateId ? updated : c) }));
            } catch (error: any) {
                console.error('Error restoring candidate:', error);
                const errorMessage = error.message || 'No se pudo restaurar el candidato.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para restaurar candidatos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al restaurar candidato: ${errorMessage}`, 'error', 7000);
                }
                
                // NO actualizar estado local si falla en BD
                throw error;
            }
        },
        discardCandidate: async (candidateId, reason) => {
            const loadingToastId = showToastHelper('Descartando candidato...', 'loading', 0);
            try {
                const candidate = state.candidates.find(c => c.id === candidateId);
                if (!candidate) {
                    throw new Error('Candidato no encontrado');
                }

                // Marcar como descartado y archivado
                const updatedCandidate: Candidate = {
                    ...candidate,
                    discarded: true,
                    discardReason: reason,
                    discardedAt: new Date().toISOString(),
                    archived: true,
                    archivedAt: new Date().toISOString(),
                };

                const updated = await candidatesApi.update(candidateId, updatedCandidate, state.currentUser?.id);
                // Actualizar candidato en el estado, asegurándose de que se mantenga aunque esté archivado
                setState(s => {
                    const existingIndex = s.candidates.findIndex(c => c.id === candidateId);
                    if (existingIndex >= 0) {
                        // Reemplazar el candidato existente con el actualizado (que incluye discarded y archived)
                        const updatedCandidates = [...s.candidates];
                        updatedCandidates[existingIndex] = updated;
                        return { ...s, candidates: updatedCandidates };
                    } else {
                        // Si no existe (no debería pasar), agregarlo
                        return { ...s, candidates: [...s.candidates, updated] };
                    }
                });
                hideToastHelper(loadingToastId);
                showToastHelper('Candidato descartado y archivado exitosamente', 'success', 3000);
                trackActivity('candidates', 'discard_candidate', `Descartó a ${updated.name}`, { candidateName: updated.name });
            } catch (error: any) {
                console.error('Error discarding candidate:', error);
                hideToastHelper(loadingToastId);
                const errorMessage = error.message || 'No se pudo descartar el candidato.';
                const isPermissionError = error.code === '42501' || error.code === 'PGRST301' || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('permiso');
                
                if (isPermissionError) {
                    showToastHelper('Error de permisos: No tienes permisos para descartar candidatos. Verifica tu rol de usuario.', 'error', 7000);
                } else {
                    showToastHelper(`Error al descartar candidato: ${errorMessage}`, 'error', 7000);
                }
                
                throw error;
            }
        },
        loadArchivedCandidates: async () => {
            try {
                const archivedCandidates = (await candidatesApi.getAll(true, true))
                    .filter(candidate => !isCandidateHiddenAsDemo(state.currentUser, candidate, state.processes));
                // Agregar/actualizar candidatos archivados en el estado sin eliminar los no archivados
                setState(s => {
                    const updatedCandidates = [...s.candidates];
                    
                    // Actualizar candidatos existentes o agregar nuevos
                    archivedCandidates.forEach(archivedCandidate => {
                        const existingIndex = updatedCandidates.findIndex(c => c.id === archivedCandidate.id);
                        if (existingIndex >= 0) {
                            // Actualizar candidato existente (importante para mantener campos como discarded)
                            updatedCandidates[existingIndex] = archivedCandidate;
                        } else {
                            // Agregar nuevo candidato archivado
                            updatedCandidates.push(archivedCandidate);
                        }
                    });
                    
                    return {
                        ...s,
                        candidates: updatedCandidates
                    };
                });
            } catch (error: any) {
                console.error('Error loading archived candidates:', error);
                const errorMessage = error.message || '';
                const isQuotaError = errorMessage.includes('quota') || 
                                    errorMessage.includes('egress') || 
                                    errorMessage.includes('limit') ||
                                    errorMessage.includes('exceeded');
                if (isQuotaError) {
                    showToastHelper(
                        '⚠️ Límite de transferencia alcanzado. No se pudieron cargar candidatos archivados.',
                        'error',
                        5000
                    );
                } else {
                    showToastHelper('Error al cargar candidatos archivados', 'error', 3000);
                }
            }
        },
        showToast: (message: string, type: 'success' | 'error' | 'loading' | 'info', duration?: number) => {
            return showToastHelper(message, type, duration);
        },
        hideToast: (id: string) => {
            hideToastHelper(id);
        },
        setProcessEmbeddedTableActive: (active: boolean) => {
            setState(s => (s.processEmbeddedTableActive === active ? s : { ...s, processEmbeddedTableActive: active }));
        },
        patchCandidatesLocal: (patches) => {
            if (!patches.length) return;
            const byId = new Map(patches.map(p => [p.id, p.patch]));
            setState(s => ({
                ...s,
                candidates: s.candidates.map(c => {
                    const patch = byId.get(c.id);
                    return patch ? { ...c, ...patch } : c;
                }),
            }));
        },
        refreshWorkControlLock: async () => {
            window.dispatchEvent(new Event(WORK_CONTROL_LOCK_EVENT));
        },
    }), [state.currentUser, state.users, state.processes]);

    useEffect(() => {
        const user = state.currentUser;
        if (!user) {
            setState(s => (s.workControlLocked || s.workControlDueWeekStart)
                ? { ...s, workControlLocked: false, workControlDueWeekStart: null }
                : s);
            return;
        }

        let cancelled = false;
        const checkLock = async () => {
            if (!shouldLockForMissingWeeklyReport(user)) {
                if (!cancelled) {
                    setState(s => (s.workControlLocked || s.workControlDueWeekStart)
                        ? { ...s, workControlLocked: false, workControlDueWeekStart: null }
                        : s);
                }
                return;
            }
            const dueWeek = dueWeeklyReportWeekStart();
            if (!dueWeek) {
                if (!cancelled) {
                    setState(s => (s.workControlLocked || s.workControlDueWeekStart)
                        ? { ...s, workControlLocked: false, workControlDueWeekStart: null }
                        : s);
                }
                return;
            }
            try {
                const available = await workControlApi.isAvailable();
                if (!available) {
                    if (!cancelled) {
                        setState(s => (s.workControlLocked || s.workControlDueWeekStart)
                            ? { ...s, workControlLocked: false, workControlDueWeekStart: null }
                            : s);
                    }
                    return;
                }
                const report = await workControlApi.getReport(user.id, dueWeek);
                const locked = !isWeeklyReportComplete(report);
                if (cancelled) return;
                setState(s => {
                    const nextView = locked ? { type: 'work-control' } : s.view;
                    if (
                        s.workControlLocked === locked
                        && s.workControlDueWeekStart === dueWeek
                        && (!locked || s.view.type === 'work-control')
                    ) {
                        return s;
                    }
                    return {
                        ...s,
                        workControlLocked: locked,
                        workControlDueWeekStart: dueWeek,
                        view: nextView,
                    };
                });
            } catch {
                /* Si no se puede verificar, no se bloquea por un fallo de red. */
            }
        };

        void checkLock();
        const intervalId = window.setInterval(() => {
            void checkLock();
        }, 60_000);
        const onRefresh = () => {
            void checkLock();
        };
        window.addEventListener(WORK_CONTROL_LOCK_EVENT, onRefresh);
        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
            window.removeEventListener(WORK_CONTROL_LOCK_EVENT, onRefresh);
        };
    }, [state.currentUser?.id, state.currentUser?.requiresWorkControl, state.currentUser?.role]);

    // Cerrar sesión tras 1 hora sin actividad (clics, teclas, scroll)
    useEffect(() => {
        if (!state.currentUser) return;

        touchSessionActivity();

        let lastTouch = Date.now();
        const ACTIVITY_THROTTLE_MS = 30_000;

        const onActivity = () => {
            const now = Date.now();
            if (now - lastTouch < ACTIVITY_THROTTLE_MS) return;
            lastTouch = now;
            touchSessionActivity(now);
        };

        const activityEvents = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click'] as const;
        for (const eventName of activityEvents) {
            window.addEventListener(eventName, onActivity, { passive: true });
        }

        let lastHeartbeat = 0;
        const beat = () => {
            const user = stateRef.current.currentUser;
            if (!user?.requiresWorkControl) return;
            const now = Date.now();
            if (now - lastHeartbeat < WORK_CONTROL_HEARTBEAT_MS) return;
            lastHeartbeat = now;
            logUserActivitySafe({
                userId: user.id,
                userName: user.name,
                category: 'session',
                action: 'heartbeat',
                summary: 'Sigue conectado',
            });
        };
        beat();
        const heartbeatId = window.setInterval(beat, WORK_CONTROL_HEARTBEAT_MS);

        const intervalId = window.setInterval(() => {
            if (isSessionExpired()) {
                const user = stateRef.current.currentUser;
                const finish = () => {
                    expireSessionDueToInactivity();
                    window.location.reload();
                };
                if (user) {
                    void logUserActivityAwait({
                        userId: user.id,
                        userName: user.name,
                        category: 'session',
                        action: 'session_timeout',
                        summary: 'Sesión cerrada por inactividad',
                    }).finally(finish);
                    return;
                }
                finish();
            }
        }, 60_000);

        return () => {
            for (const eventName of activityEvents) {
                window.removeEventListener(eventName, onActivity);
            }
            window.clearInterval(intervalId);
            window.clearInterval(heartbeatId);
        };
    }, [state.currentUser?.id]);

    // Sincronización automática DESHABILITADA para reducir consumo de compute hours
    // La sincronización ahora es manual mediante el botón "Actualizar" en el sidebar
    // Esto evita llamadas innecesarias a Supabase cuando no hay usuarios activos
    // 
    // Si necesitas sincronización automática en el futuro, puedes:
    // 1. Habilitarla solo cuando detectes actividad del usuario (clicks, teclas, etc.)
    // 2. Usar un intervalo mucho más largo (ej: 10-15 minutos)
    // 3. Verificar que el usuario esté realmente activo (no solo la pestaña visible)
    //
    // useEffect(() => {
    //     if (!state.currentUser) return;
    //     // ... código de sincronización
    // }, [state.currentUser, actions]);

    const getLabel = (key: string, fallback: string): string => {
        return state.settings?.customLabels?.[key] || fallback;
    };

    const visibleSections = state.currentUser ? getVisibleSections(state.currentUser) : [];
    const canSeeBulkProcesses = visibleSections.includes('bulk-processes') && !state.workControlLocked;
    const isBulkProcessesView = state.view.type === 'bulk-processes' && !state.workControlLocked;
    const needsFixedViewport = isBulkProcessesView || state.processEmbeddedTableActive;
    
    const renderView = () => {
        // Verificar si el usuario tiene acceso a la sección actual
        if (state.workControlLocked) {
            return <WorkControlView />;
        }

        if (state.currentUser) {
            const visibleSections = getVisibleSections(state.currentUser);
            const viewSectionMap: Record<string, Section> = {
                'dashboard': 'dashboard',
                'intelligence': 'intelligence',
                'processes': 'processes',
                'process-view': 'processes',
                'archived': 'archived',
                'candidates': 'candidates',
                'forms': 'forms',
                'letters': 'letters',
                'calendar': 'calendar',
                'planning': 'planning',
                'work-control': 'work-control',
                'reports': 'reports',
                'compare': 'compare',
                'users': 'users',
                'settings': 'settings',
                'bulk-import': 'bulk-import',
                'bulk-processes': 'bulk-processes',
                'opsflow-handoffs': 'opsflow-handoffs',
                'shortlists': 'shortlists',
                'user-activity': 'user-activity',
            };
            
            const requiredSection = viewSectionMap[state.view.type];
            if (requiredSection && !visibleSections.includes(requiredSection)) {
                // Redirigir al dashboard si no tiene acceso
                actions.setView('dashboard');
                return <Dashboard />;
            }
        }
        
        switch (state.view.type) {
            case 'dashboard': return <Dashboard />;
            case 'intelligence': return <IntelligenceView />;
            case 'processes': return <ProcessList />;
            case 'process-view': 
                if (!state.view.payload) {
                    // Si no hay payload, redirigir a lista de procesos
                    actions.setView('processes', null);
                    return <ProcessList />;
                }
                return <ProcessView processId={state.view.payload} />;
            case 'reports': return <ReportsView />;
            case 'forms': return <Forms />;
            case 'letters': return <Letters />;
            case 'calendar': return <CalendarView />;
            case 'planning': return <TeamPlanningView />;
            case 'work-control': return <WorkControlView />;
            case 'candidates': return <CandidatesView />;
            case 'compare': return <CandidateComparator />;
            case 'users': return <Users />;
            case 'user-activity': return <UserActivityView />;
            case 'settings': return <Settings />;
            case 'bulk-import': return <BulkImportView />;
            case 'bulk-processes': return null;
            case 'opsflow-handoffs': return <OpsFlowHandoffHistory />;
            case 'shortlists': return <ShortlistsView />;
            case 'archived': return <ArchivedCandidates />;
            default: return <Dashboard />;
        }
    };

    if (state.loading) {
        return <div className="w-full h-screen flex items-center justify-center"><Spinner /></div>;
    }

    const appContextValue = { state, actions, getLabel };
    
    if (!state.currentUser) {
        return (
            <AppContext.Provider value={appContextValue}>
                <LoginPage />
            </AppContext.Provider>
        );
    }

    return (
        <AppContext.Provider value={appContextValue}>
            <div className="flex h-screen bg-gray-50 font-sans text-gray-900">
                <Sidebar />
                <div className={`flex-1 flex flex-col min-h-0 pt-16 md:pt-0 pb-10 ${needsFixedViewport ? 'overflow-hidden' : 'overflow-y-auto'}`}>
                    {canSeeBulkProcesses && (
                        <div
                            className={isBulkProcessesView ? 'flex flex-col flex-1 min-h-0' : 'hidden'}
                            aria-hidden={!isBulkProcessesView}
                        >
                            <BulkProcessesView />
                        </div>
                    )}
                    {!isBulkProcessesView && (
                        <div className={state.processEmbeddedTableActive ? 'flex flex-col flex-1 min-h-0' : undefined}>
                            {renderView()}
                        </div>
                    )}
                </div>
                <ToastContainer toasts={state.toasts || []} onClose={(id) => hideToastHelper(id)} />
                {!state.workControlLocked && (
                <MessagingBar
                    currentUser={state.currentUser}
                    users={state.users}
                    onNewMessage={(fromName) => {
                        showToastHelper(`Nuevo mensaje de ${fromName}`, 'info', 5000);
                    }}
                    onSendError={(message) => {
                        showToastHelper(message, 'error', 6000);
                    }}
                />
                )}
            </div>
        </AppContext.Provider>
    );
};

export const useAppState = () => {
    const context = useContext(AppContext);
    if (context === undefined) {
        throw new Error('useAppState must be used within an AppProvider');
    }
    return context;
};

export default App;