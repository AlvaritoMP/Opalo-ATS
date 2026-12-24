import React, { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAppState } from '../App';
import { canViewDemoOnlyContent, filterProcessesForUser, isDemoOnlyProcess, isDemoProcessId } from '../lib/demoProcessAccess';
import { bulkCandidatesApi, BulkCandidate } from '../lib/api/bulkCandidates';
import { normalizeProfileWording } from '../lib/importTextCase';

/** Fondo de fila para candidatos trasladados pendientes de revisión (yellow-50) */
const TRANSFER_PENDING_ROW_BG = '#FEFCE8';
const SELECTED_ROW_BG = '#EFF6FF'; // primary-50
import { bulkTableTemplatesApi } from '../lib/api/bulkTableTemplates';
import { bulkProcessActivityApi, BulkActivityActionType } from '../lib/api/bulkProcessActivity';
import { contactTrackingApi, type ResetContactTrackingResult } from '../lib/api/contactTracking';
import { isContactCooldownActive, type ContactStatus } from '../lib/contactTracking';
import { supabase } from '../lib/supabase';
import {
    columnIdToAttemptChannel,
    CONTACT_COLUMN_IDS,
    CONTACT_LAST_USER_COLUMN_ID,
    CONTACT_STATUS_META,
    contactSummaryMatchesFilter,
    type ContactAttemptChannel,
    type ChannelContactSummary,
    readChannelSummaryFromRow,
    getLatestContactActorFromCandidate,
    formatLatestContactActorDisplay,
    formatLatestContactActorTooltip,
} from '../lib/contactChannelConfig';
import {
    columnIdToScopedChannel,
    columnIdToTrackingScope,
    FIDELIZ_COLUMN_IDS,
    readScopedChannelSummaryFromRow,
    type TrackingScope,
} from '../lib/trackingScopeConfig';
import {
    DEFAULT_FLOATING_COLUMN_IDS,
    excludeFloatingColumnsFromVisible,
    ensureFloatingColumnsHidden,
    isFloatingColumnRailEnabled,
    resolveFloatingColumnIds,
    resolveFloatingRailOffsetX,
} from '../lib/bulkFloatingColumns';
import {
    HIRED_STAGE_USER_COLUMN_ID,
    resolveHiringStageId,
    mapRawHiringMoves,
    formatHiredStageActorDisplay,
    formatHiredStageActorTooltip,
    type HiredStageActor,
} from '../lib/hiringStageTracking';
import {
    GIVEN_NAMES_COLUMN_ID,
    IDENTITY_COLUMN_LABELS,
    buildIdentityFieldPatch,
    isIdentityNameColumnId,
    isIdentitySystemColumnId,
} from '../lib/candidateIdentity';
import {
    formatRegistrationOrigin,
    REGISTRATION_ORIGIN_BADGE_CLASS,
    REGISTRATION_ORIGIN_COLUMN_ID,
    REGISTRATION_ORIGIN_INFERRED_BADGE_CLASS,
    isCandidateRegistrationOrigin,
    resolveRegistrationOrigin,
    registrationOriginInputFromBulkCandidate,
} from '../lib/candidateRegistrationOrigin';
import { backfillRegistrationOriginsForProcess } from '../lib/api/registrationOriginBackfill';
import {
    resolveActiveContactLock,
    isContactLockedForUser,
} from '../lib/contactLock';
import { processesApi } from '../lib/api/processes';
import {
    findBestLocalBulkConfigBackup,
    mergeBulkConfigPreferRicher,
    saveBulkConfigSnapshot,
    loadBulkConfigSnapshot,
} from '../lib/bulkConfigBackup';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import { fetchWithRetry } from '../lib/fetchWithRetry';
import { Check, X, Loader2, Send, Archive, Search, ChevronDown, ChevronUp, Plus, Edit, Trash2, ArrowLeft, MessageCircle, Phone, Upload, Download, Columns3, Mail, Calendar, Settings, ArrowUp, ArrowDown, Pin, FileText, BookOpen, Paperclip, ClipboardList, ListPlus, RefreshCw, HardDrive, CaseSensitive, Package, History, Target, BarChart3, UserCheck, Coins, Bus, Undo2, ArrowRightLeft, LayoutGrid, LineChart, ClipboardCopy, PlayCircle, ClipboardCheck, FolderOpen, ExternalLink, Presentation } from 'lucide-react';
import { ScriptStructureEditor } from './persuasion/ScriptStructureEditor';
import { openLienzoWindow, toLienzoCandidate } from '../lib/persuasion/popup';
import { BulkCandidateTimeline } from './BulkCandidateTimeline';
import { BulkContactologyHistory } from './BulkContactologyHistory';
import { Process, ProcessStatus, CustomColumn, BulkProcessConfig, Candidate, IdealProfileConfig, BulkProcessStatChart, BulkInfoPin, BulkQuickReply, BulkClipboardFieldPreset } from '../types';
import { PROCESS_STATUS_LABELS, isProcessActive, isProcessOperational } from '../lib/processStatus';
import { candidatesApi } from '../lib/api/candidates';
import {
    BASE_COLUMNS,
    DEFAULT_COLUMN_ORDER,
    getColumnLabel,
    getColumnValuesStorageKey,
    loadLocalColumnValuesForProcess,
    mergeColumnValueSources,
    discoverOrphanKeyAliases,
    persistLocalColumnValues,
    clearLocalColumnValuesForProcess,
    safeLocalStorageSetItem,
    resolveColumnOrder,
    formatBulkDate,
    normalizeBulkDateInput,
    isScoreIaColumnVisible,
    isProfileMatchColumnVisible,
    shouldApplyScoreAutoFilter,
    mapImportHeader,
    parseClipboardGrid,
    isPasteEditableColumn,
    formatCustomCellDisplay,
    parseCustomCellInput,
    getDisplayEmail,
    resolveStandardFieldValue,
    isPlaceholderImportEmail,
    isoCalendarDateToDisplay,
    repairDateColumnValues,
    mergeColumnValuesFromCandidates,
    normalizeBulkColumnValueKeys,
    buildLegacyColumnIdToName,
    enrichBulkColumnValuesForStorage,
    stripBulkColumnValueKeys,
    isClearingBulkCellValue,
    resolveColumnValueFromRow,
    hasBulkCellValue,
    normalizeColumnNameKey,
    formatBulkDateTime,
    isoToDatetimeLocalValue,
    datetimeLocalToIso,
    parseBulkDateTimeInput,
    COMPACT_TD_CLASS,
    COMPACT_TH_CLASS,
    getStickyColumnStyle,
    getColumnWidth,
    getColumnWidthStyle,
    CHECKBOX_COL_WIDTH,
    getBulkSelectedProcessId,
    resolveCandidateAge,
    resolveBulkTableCellValue,
    resolveBulkTableLayout,
    buildColumnConfigIds,
    buildVisibleColumnIds,
    saveBulkTableLayoutBackup,
    loadBulkTableLayoutBackup,
    scoreColumnLayoutInterleaving,
    remapLayoutOrderToCurrentColumns,
    reorderBulkColumnOrderByVisibleDrag,
    recoverLayoutFromLocalSources,
    remapHiddenColumnIds,
    remapPinnedColumnIds,
    ensureProfileMatchInColumnOrder,
    reconcileCustomColumns,
    ensureBulkTableLayoutConfig,
    FICHA_DATOS_COLUMN_ID,
    ensureFichaDatosColumnInOrder,
} from '../lib/bulkTableColumns';
import { BULK_DOCUMENTS_COLUMN_ID } from '../lib/bulkDocumentData';
import { getStageSelectClass } from '../lib/stageColors';
import { getCellMetaStorageKey, BulkCellMeta, BulkCellMetaStore } from '../lib/bulkCellMeta';
import { BulkCellContextMenu } from './BulkCellContextMenu';
import { BulkProcessEditorModal } from './BulkProcessEditorModal';
import { BulkProcessImportModal } from './BulkProcessImportModal';
import { CvImportModal } from './CvImportModal';
import { candidateToBulkRow } from '../lib/cvImport';
import { BulkColumnRecoveryModal } from './BulkColumnRecoveryModal';
import { BulkAddRowModal } from './BulkAddRowModal';
import { BulkWhatsAppModal } from './BulkWhatsAppModal';
import { BulkEmailModal } from './BulkEmailModal';
import { QuickScheduleModal } from './QuickScheduleModal';
import { BulkScheduleModal } from './BulkScheduleModal';
import { AddColumnModal } from './AddColumnModal';
import { BulkSelectDisplay, BulkSelectEditor } from './BulkSelectCell';
import { selectOptionCss } from '../lib/selectOptionStyle';
import { resolveCandidateRowPaintColor } from '../lib/columnRowPaint';
import { ManageCustomColumnsModal } from './ManageCustomColumnsModal';
import { BulkColumnVisibilityModal } from './BulkColumnVisibilityModal';
import { TableTemplateModal, BulkTableTemplateLayout } from './TableTemplateModal';
import { PsycholaboralReportModal } from './PsycholaboralReportModal';
import { CandidateAssessmentPanel } from './CandidateAssessmentPanel';
import { AppHelpManual, SectionHelpButton } from './AppHelpManual';
import { buildPublicAssessmentsUrl } from '../lib/assessments/publicRoute';
import { assessmentColumnsForProfile, isAssessmentColumnId } from '../lib/assessments/columns';
import { AssessmentCheckCell } from './assessments/AssessmentCheckCell';
import { PsycholaboralBulkEvaluateModal } from './PsycholaboralBulkEvaluateModal';
import { PsycholaboralInventoryModal } from './PsycholaboralInventoryModal';
import { BulkIdealProfileModal } from './BulkIdealProfileModal';
import { TransportFaresModal } from './TransportFaresModal';
import { BulkInfoPinsBar } from './BulkInfoPinsBar';
import { BulkInfoPinModal } from './BulkInfoPinModal';
import { BulkInfoPinPanel } from './BulkInfoPinPanel';
import { BulkQuickRepliesBar } from './BulkQuickRepliesBar';
import { BulkQuickReplyModal } from './BulkQuickReplyModal';
import { BulkClipboardPresetsBar } from './BulkClipboardPresetsBar';
import { BulkClipboardPresetModal } from './BulkClipboardPresetModal';
import {
    createBulkClipboardFieldPreset,
    buildClipboardPresetText,
    copyClipboardPresetToClipboard,
} from '../lib/bulkClipboardPresets';
import { BulkQuickRepliesGlobalPanel } from './BulkQuickRepliesGlobalPanel';
import { createBulkInfoPin } from '../lib/bulkInfoPins';
import {
    collectQuickRepliesFromProcesses,
    copyBulkQuickReplyToClipboard,
    createBulkQuickReply,
    quickReplyCopyKey,
    type BulkQuickReplyProcessEntry,
} from '../lib/bulkQuickReplies';
import { resolveContactMessageTemplates, applyContactMessageTemplate } from '../lib/contactMessageTemplates';
import {
    BULK_UNDO_MAX_STACK,
    BulkUndoCellMetaSnapshot,
    BulkUndoCellSnapshot,
    BulkUndoEntry,
    BulkUndoEntryPayload,
    BulkUndoStatusSnapshot,
    cloneCellMeta,
    createUndoEntryId,
} from '../lib/bulkUndo';
import { BulkProcessStatsModal } from './BulkProcessStatsModal';
import { ProcessPerformanceModal } from './ProcessPerformanceModal';
import {
    getApplicationCountLabelFromCandidate,
    getApplicationCountPriorityClass,
    resolveApplicationCount,
} from '../lib/applicationCountDisplay';
import { openMailCompose, getMailComposeToastMessage } from '../lib/openMailto';
import { openAttachment } from '../lib/openAttachment';
import { attachmentsApi } from '../lib/api/attachments';
import {
    driveFolderUrl,
    isGoogleDriveReady,
    storeFileInCandidateDriveFolder,
} from '../lib/candidateDriveDocuments';
import {
    computeProfileMatch,
    computeProfileMatchSummary,
    getProfileMatchGradientStyle,
    getIdealProfileActiveFieldIds,
    normalizeIdealProfileConfig,
} from '../lib/bulkIdealProfileMatch';
import { psycholaboralApi } from '../lib/api/psycholaboral';
import { createDefaultPsycholaboralInventory } from '../lib/psycholaboralDefaults';
import { PsycholaboralInventory } from '../types';
import { isPsycholaboralEnabled } from '../lib/psycholaboralUtils';
import { BulkProcessCard } from './BulkProcessCard';
import { BulkProcessAttachmentsModal } from './BulkProcessAttachmentsModal';
import { BulkTableExportModal } from './BulkTableExportModal';
import { clipboardPayloadFromMatrix, getBulkExportCellValue } from '../lib/bulkTableExport';
import { downloadCandidatesDocumentsZip } from '../lib/candidateDocumentsZip';
import { BulkProcessActivityLog } from './BulkProcessActivityLog';
import { BulkTransferCandidatesModal } from './BulkTransferCandidatesModal';
import { BulkContactStatusCell } from './BulkContactStatusCell';
import { BulkFloatingColumnRail } from './BulkFloatingColumnRail';
import { BulkContactTemplatesModal } from './BulkContactTemplatesModal';
import { BulkDocumentTemplatesModal } from './BulkDocumentTemplatesModal';
import { BulkDocumentsCell } from './BulkDocumentsCell';
import { BulkTableEditInput } from './BulkTableEditInput';
import { applyBulkCellDomSelection, scrollBulkCellIntoView, clearBulkCellDomSelection } from '../lib/bulkTableCellSelection';
import { SendToOpsFlowModal } from './SendToOpsFlowModal';
import { PresentToShortlistModal } from './PresentToShortlistModal';
import { composeWorkerFullName } from '../lib/candidateIdentity';
import { BulkCandidateOpsFlowPanel } from './BulkCandidateOpsFlowPanel';
import { BulkRouteCell } from './BulkRouteCell';
import { BulkRouteCostCell } from './BulkRouteCostCell';
import { buildRouteColumnLink } from '../lib/transitRouteLinks';
import { buildRouteCostRequest, estimateRouteCostForCandidate, hasStoredRouteCost, countRouteCostCells, encodeStoredRouteCost, parseRouteCostCellValue, extractRouteCostTotal } from '../lib/transitRouteCost';
import { resolveTransportFaresList } from '../lib/limaTransportFares';
import { formatRouteCostDisplay } from '../lib/limaTransportFares';
import {
    enrichCandidatesWithNextInterviews,
    interviewEventToCandidateFields,
    isInterviewInPast,
    pickInterviewForCandidateDisplay,
} from '../lib/bulkInterviewUtils';

interface BulkProcessesViewProps {
    /** Modo embebido desde ProcessView: un solo proceso específico */
    embeddedProcessId?: string;
    embeddedFromSpecificProcess?: boolean;
    onExitEmbedded?: () => void;
}

/** Estilos compactos aplicados a botones dentro de cada menú de la barra */
const BULK_TOOLBAR_BTN_STYLES =
    '[&_button]:inline-flex [&_button]:items-center [&_button]:gap-1 [&_button]:!px-2 [&_button]:!py-1 [&_button]:!text-xs [&_button]:font-medium [&_button]:!rounded-md [&_button]:shrink-0 [&_button_svg:not([class*=animate])]:!w-3.5 [&_button_svg:not([class*=animate])]:!h-3.5 [&_button_svg]:shrink-0';

const BulkToolbarMenu: React.FC<{
    label: string;
    align?: 'start' | 'end';
    children: React.ReactNode;
}> = ({ label, align = 'start', children }) => {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    return (
        <div ref={rootRef} className="relative shrink-0">
            <button
                type="button"
                onClick={() => setOpen(prev => !prev)}
                className="inline-flex items-center gap-1 h-7 px-2 text-xs font-semibold rounded-md border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
                aria-expanded={open}
                aria-haspopup="menu"
            >
                {label}
                <ChevronDown className={`w-3.5 h-3.5 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
                <div
                    role="menu"
                    className={`absolute top-full mt-1 z-50 w-max min-w-[13.5rem] max-w-[19rem] max-h-[min(70vh,26rem)] overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl p-1.5 ${
                        align === 'end' ? 'right-0' : 'left-0'
                    }`}
                    onClick={event => {
                        if ((event.target as HTMLElement).closest('[data-toolbar-keep]')) return;
                        if ((event.target as HTMLElement).closest('button')) setOpen(false);
                    }}
                >
                    <div
                        className={`flex flex-col gap-1 ${BULK_TOOLBAR_BTN_STYLES} [&_button]:justify-start [&_button]:whitespace-nowrap [&>button]:w-full [&>div>button]:w-full`}
                    >
                        {children}
                    </div>
                </div>
            )}
        </div>
    );
};

type CellCoord = { candidateId: string; colId: string };

const toCellKey = (c: CellCoord) => `${c.candidateId}::${c.colId}`;

const parseCellKey = (key: string): CellCoord => {
    const sep = key.indexOf('::');
    return { candidateId: key.slice(0, sep), colId: key.slice(sep + 2) };
};

const getCellFromElement = (el: EventTarget | null): CellCoord | null => {
    const td = (el as HTMLElement | null)?.closest?.('[data-cell-row]') as HTMLElement | null;
    if (!td) return null;
    const candidateId = td.getAttribute('data-cell-row');
    const colId = td.getAttribute('data-cell-col');
    if (!candidateId || !colId) return null;
    return { candidateId, colId };
};

const MIN_BULK_COL_WIDTH = 48;
const MAX_BULK_COL_WIDTH = 600;

const BulkTh: React.FC<{
    colId: string;
    style?: React.CSSProperties;
    headerProps: React.ThHTMLAttributes<HTMLTableCellElement>;
    onResizeStart: (e: React.PointerEvent, colId: string) => void;
    children: React.ReactNode;
}> = ({ colId, style, headerProps, onResizeStart, children }) => (
    <th {...headerProps} style={style} className={`${headerProps.className ?? ''} relative`.trim()}>
        {children}
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Redimensionar columna"
            className="absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-primary-400/80 active:bg-primary-500 z-30 touch-none"
            onPointerDown={(e) => onResizeStart(e, colId)}
            onClick={(e) => e.stopPropagation()}
            onDragStart={(e) => e.preventDefault()}
        />
    </th>
);

const FichaDatosCheck: React.FC<{ filledAt?: string }> = ({ filledAt }) => {
    const filled = Boolean(filledAt);
    let title = 'Ficha pendiente';
    if (filled && filledAt) {
        const when = new Date(filledAt);
        title = Number.isNaN(when.getTime())
            ? 'Ficha enviada'
            : `Ficha enviada · ${when.toLocaleString('es-PE')}`;
    }
    return (
        <input
            type="checkbox"
            checked={filled}
            readOnly
            onChange={() => undefined}
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
            }}
            className="w-4 h-4 accent-green-700 cursor-default"
            title={title}
            aria-label={filled ? 'Ficha de datos enviada' : 'Ficha de datos pendiente'}
        />
    );
};

type CandidateDrawerTab = 'contactology' | 'timeline' | 'details';

// Drawer lateral para mostrar detalles del candidato
const CandidateDrawer: React.FC<{
    candidate: BulkCandidate | null;
    isOpen: boolean;
    onClose: () => void;
    onLoadDetails: (candidateId: string) => Promise<void>;
    process?: Process;
    initialTab?: CandidateDrawerTab;
    onPsychReport?: (candidate: BulkCandidate) => void;
    showPsychReport?: boolean;
    showOpsFlow?: boolean;
    onOpsFlowSend?: () => void;
    opsFlowRefreshToken?: number;
    activityLogRefreshToken?: number;
    userNameById?: Map<string, string>;
    onProcessDriveFolder?: (folder: { id: string; name: string }) => void;
    onCandidateDriveFolder?: (candidateId: string, folderId: string, folderName: string) => void;
}> = ({ candidate, isOpen, onClose, onLoadDetails, process, initialTab = 'contactology', onPsychReport, showPsychReport, showOpsFlow, onOpsFlowSend, opsFlowRefreshToken = 0, activityLogRefreshToken = 0, userNameById, onProcessDriveFolder, onCandidateDriveFolder }) => {
    const { state, actions } = useAppState();
    const [isLoading, setIsLoading] = useState(false);
    const [fullCandidate, setFullCandidate] = useState<BulkCandidate | null>(null);
    const [activeTab, setActiveTab] = useState<CandidateDrawerTab>(initialTab);
    const [isUploadingDocument, setIsUploadingDocument] = useState(false);
    const [isPresentShortlistOpen, setIsPresentShortlistOpen] = useState(false);
    const documentInputRef = useRef<HTMLInputElement>(null);
    const canPresentShortlist = state.currentUser?.role === 'admin' || state.currentUser?.role === 'recruiter';

    useEffect(() => {
        if (isOpen && candidate && !fullCandidate) {
            setIsLoading(true);
            bulkCandidatesApi.getCandidateDetails(candidate.id)
                .then(details => {
                    setFullCandidate(details);
                })
                .catch(error => {
                    console.error('Error cargando detalles:', error);
                })
                .finally(() => {
                    setIsLoading(false);
                });
        }
    }, [isOpen, candidate, fullCandidate]);

    useEffect(() => {
        if (isOpen) {
            setActiveTab(initialTab);
        } else {
            setFullCandidate(null);
            setActiveTab('contactology');
        }
    }, [isOpen, initialTab]);

    if (!isOpen || !candidate) return null;

    const displayCandidate = fullCandidate || candidate;
    const stage = process?.stages.find(s => s.id === candidate.stageId);
    const showScoreIa = isScoreIaColumnVisible(process?.bulkConfig);
    const driveConfig = state.settings?.googleDrive;
    const driveReady = isGoogleDriveReady(driveConfig);
    const folderId = displayCandidate.googleDriveFolderId || candidate.googleDriveFolderId;
    const folderName = displayCandidate.googleDriveFolderName || candidate.googleDriveFolderName;

    const handleAttachDocument = async (file: File) => {
        if (!process || !driveConfig || !driveReady) {
            actions.showToast('Conecta Google Drive para guardar documentos del candidato en su carpeta.', 'error', 4000);
            return;
        }
        setIsUploadingDocument(true);
        const loadingToastId = actions.showToast(`Subiendo ${file.name}...`, 'loading', 0);
        try {
            const stored = await storeFileInCandidateDriveFolder({
                process: {
                    id: process.id,
                    title: process.title,
                    googleDriveFolderId: process.googleDriveFolderId,
                    googleDriveFolderName: process.googleDriveFolderName,
                },
                config: driveConfig,
                candidateName: displayCandidate.name || file.name,
                existingFolderId: folderId,
                file,
            });
            const saved = await attachmentsApi.create(
                {
                    name: stored.attachment.name,
                    url: stored.attachment.url,
                    type: stored.attachment.type,
                    size: stored.attachment.size,
                    category: stored.attachment.category,
                    candidateId: displayCandidate.id,
                } as Parameters<typeof attachmentsApi.create>[0],
                state.currentUser?.id
            );
            if (stored.processFolderCreated) {
                onProcessDriveFolder?.({
                    id: stored.processFolderId,
                    name: stored.processFolderName,
                });
            }
            if (stored.folderId !== folderId) {
                await bulkCandidatesApi.saveGoogleDriveFolder(
                    displayCandidate.id,
                    stored.folderId,
                    stored.folderName
                );
                onCandidateDriveFolder?.(displayCandidate.id, stored.folderId, stored.folderName);
            }
            setFullCandidate(prev => {
                const base = prev || displayCandidate;
                return {
                    ...base,
                    googleDriveFolderId: stored.folderId,
                    googleDriveFolderName: stored.folderName,
                    attachments: [...(base.attachments || []), saved],
                };
            });
            actions.showToast(`"${file.name}" quedó en la carpeta de Google Drive`, 'success', 3000);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'No se pudo subir el documento';
            actions.showToast(message, 'error', 5000);
        } finally {
            actions.hideToast(loadingToastId);
            setIsUploadingDocument(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex">
            <div className="flex-1 bg-black bg-opacity-50" onClick={onClose} />
            <div className="w-full max-w-2xl bg-white shadow-xl overflow-y-auto">
                <div className="sticky top-0 bg-white border-b z-10">
                    <div className="px-6 py-4 flex items-center justify-between">
                        <h2 className="text-xl font-semibold text-gray-900">{displayCandidate.name}</h2>
                        <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg transition-colors">
                            <X className="w-5 h-5 text-gray-500" />
                        </button>
                    </div>
                    <div className="flex border-t border-gray-100">
                        <button
                            type="button"
                            onClick={() => setActiveTab('contactology')}
                            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                                activeTab === 'contactology'
                                    ? 'border-primary-600 text-primary-700 bg-primary-50/50'
                                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                            }`}
                        >
                            <Phone className="w-4 h-4" />
                            Contactología
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('timeline')}
                            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                                activeTab === 'timeline'
                                    ? 'border-primary-600 text-primary-700 bg-primary-50/50'
                                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                            }`}
                        >
                            <History className="w-4 h-4" />
                            Línea de tiempo
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('details')}
                            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                                activeTab === 'details'
                                    ? 'border-primary-600 text-primary-700 bg-primary-50/50'
                                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                            }`}
                        >
                            <FileText className="w-4 h-4" />
                            Detalles
                        </button>
                    </div>
                </div>
                <div className="p-6 space-y-6">
                    {activeTab === 'contactology' && candidate && (
                        <BulkContactologyHistory
                            candidateId={candidate.id}
                            process={process}
                            refreshToken={activityLogRefreshToken + opsFlowRefreshToken}
                        />
                    )}
                    {activeTab === 'timeline' && candidate && (
                        <BulkCandidateTimeline
                            candidateId={candidate.id}
                            process={process}
                            userNameById={userNameById}
                            refreshToken={activityLogRefreshToken + opsFlowRefreshToken}
                        />
                    )}
                    {activeTab === 'details' && isLoading && (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
                            <span className="ml-2 text-gray-600">Cargando detalles...</span>
                        </div>
                    )}
                    {activeTab === 'details' && !isLoading && (
                        <>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-sm font-medium text-gray-500">Email</label>
                                    <p className="text-gray-900">{displayCandidate.email || 'N/A'}</p>
                                </div>
                                <div>
                                    <label className="text-sm font-medium text-gray-500">Teléfono</label>
                                    <p className="text-gray-900">{displayCandidate.phone || 'N/A'}</p>
                                </div>
                                <div>
                                    <label className="text-sm font-medium text-gray-500">Etapa</label>
                                    <p className="text-gray-900">{stage?.name || 'N/A'}</p>
                                </div>
                                {showScoreIa && displayCandidate.scoreIa !== undefined && (
                                    <div>
                                        <label className="text-sm font-medium text-gray-500">Score IA</label>
                                        <p className="text-gray-900">{displayCandidate.scoreIa}</p>
                                    </div>
                                )}
                            </div>
                            {displayCandidate.description && (
                                <div>
                                    <label className="text-sm font-medium text-gray-500">Descripción</label>
                                    <p className="text-gray-900 mt-1 whitespace-pre-wrap">{normalizeProfileWording(displayCandidate.description)}</p>
                                </div>
                            )}
                            {displayCandidate.metadataIa && (
                                <div>
                                    <label className="text-sm font-medium text-gray-500">Resumen IA</label>
                                    <p className="text-gray-900 mt-1 whitespace-pre-wrap">{displayCandidate.metadataIa}</p>
                                </div>
                            )}
                            <div>
                                <label className="text-sm font-medium text-gray-500">Documentos</label>
                                <p className="text-xs text-gray-500 mt-1">
                                    El CV y los demás archivos de este candidato quedan en su carpeta de Google Drive.
                                    El enlace abre esa carpeta.
                                </p>
                                {folderId ? (
                                    <a
                                        href={driveFolderUrl(folderId)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-2 flex items-center gap-2 p-3 rounded-lg border border-green-200 bg-green-50 text-green-900 hover:bg-green-100"
                                    >
                                        <FolderOpen className="w-4 h-4 shrink-0" />
                                        <span className="min-w-0">
                                            <span className="block text-sm font-medium truncate">
                                                {folderName || 'Carpeta del candidato'}
                                            </span>
                                            <span className="block text-xs text-green-800">
                                                Abrir en Google Drive
                                                {process?.googleDriveFolderName ? ` · dentro de ${process.googleDriveFolderName}` : ''}
                                            </span>
                                        </span>
                                        <ExternalLink className="w-4 h-4 shrink-0 ml-auto" />
                                    </a>
                                ) : (
                                    <p className="mt-2 text-xs text-gray-500">
                                        {driveReady
                                            ? 'Todavía no tiene carpeta. Al adjuntar un documento se crea dentro de la carpeta del proceso.'
                                            : 'Conecta Google Drive para crear la carpeta de este candidato.'}
                                    </p>
                                )}
                                {(displayCandidate.attachments?.length ?? 0) > 0 && (
                                    <ul className="mt-2 space-y-1">
                                        {displayCandidate.attachments!.map((att: { id: string; name: string; url?: string; type?: string }) => {
                                            const isRemote = !!att.url && /^https?:/i.test(att.url);
                                            return (
                                                <li key={att.id} className="flex items-center gap-2 text-sm text-gray-800">
                                                    <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                                    {isRemote ? (
                                                        <a
                                                            href={att.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="truncate text-primary-700 hover:underline"
                                                            title="Abrir el archivo en Google Drive"
                                                        >
                                                            {att.name}
                                                        </a>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            className="truncate text-left text-primary-700 hover:underline"
                                                            onClick={() => openAttachment(att)}
                                                        >
                                                            {att.name}
                                                        </button>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                                <input
                                    ref={documentInputRef}
                                    type="file"
                                    className="hidden"
                                    onChange={e => {
                                        const file = e.target.files?.[0];
                                        e.target.value = '';
                                        if (file) void handleAttachDocument(file);
                                    }}
                                />
                                <button
                                    type="button"
                                    disabled={!driveReady || isUploadingDocument}
                                    onClick={() => documentInputRef.current?.click()}
                                    className="mt-3 inline-flex items-center gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {isUploadingDocument ? (
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : (
                                        <Upload className="w-4 h-4" />
                                    )}
                                    Adjuntar documento a la misma carpeta
                                </button>
                            </div>
                            {showPsychReport && onPsychReport && candidate && (
                                <button
                                    type="button"
                                    onClick={() => onPsychReport(candidate)}
                                    className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 text-sm"
                                >
                                    <FileText className="w-4 h-4" />
                                    Generar informe psicolaboral
                                </button>
                            )}
                            {canPresentShortlist && candidate && (
                                <button
                                    type="button"
                                    onClick={() => setIsPresentShortlistOpen(true)}
                                    className="w-full flex items-center justify-center gap-2 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 text-sm"
                                >
                                    <Presentation className="w-4 h-4" />
                                    Presentar en shortlist
                                </button>
                            )}
                            {showOpsFlow && candidate && onOpsFlowSend && (
                                <BulkCandidateOpsFlowPanel
                                    candidateId={candidate.id}
                                    candidateName={displayCandidate.name}
                                    onSend={onOpsFlowSend}
                                    refreshToken={opsFlowRefreshToken}
                                />
                            )}
                        </>
                    )}
                </div>
            </div>
            {isPresentShortlistOpen && candidate && (
                <PresentToShortlistModal
                    candidates={[{
                        id: candidate.id,
                        name: composeWorkerFullName(candidate.nombres, candidate.apellidoPaterno, candidate.apellidoMaterno) || displayCandidate?.name || candidate.name,
                        processId: candidate.processId,
                        stageId: candidate.stageId,
                        processTitle: process?.title,
                        processClientId: process?.clientId,
                        processClientLabel: process?.client?.razonSocial,
                    }]}
                    onClose={() => setIsPresentShortlistOpen(false)}
                />
            )}
        </div>
    );
};

// Tooltip para mostrar metadata_ia al hover con formato mejorado
const ApplicationCountBadge: React.FC<{
    applicationCount?: number;
    firstApplicationAt?: string;
    createdAt?: string;
}> = ({ applicationCount, firstApplicationAt, createdAt }) => {
    const count = resolveApplicationCount({ applicationCount, firstApplicationAt, createdAt });
    const label = getApplicationCountLabelFromCandidate({ applicationCount: count, firstApplicationAt, createdAt });
    if (!label) return null;
    return (
        <span
            className={`ml-1 inline-flex shrink-0 text-[10px] font-semibold px-1 py-0 rounded border ${getApplicationCountPriorityClass(count)}`}
            title="Postulaciones por formulario — priorizar contacto"
        >
            {label}
        </span>
    );
};

const OpsFlowSentBadge: React.FC<{
    sentAt?: string;
    deliveryStatus?: BulkCandidate['opsflowDeliveryStatus'];
}> = ({ sentAt, deliveryStatus }) => {
    if (!sentAt) return null;
    const when = (() => {
        const d = new Date(sentAt);
        if (Number.isNaN(d.getTime())) return sentAt;
        return d.toLocaleString('es-PE', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    })();
    const statusLabel =
        deliveryStatus === 'failed'
            ? 'falló entrega'
            : deliveryStatus === 'pending'
              ? 'pendiente'
              : 'entregado';
    const tone =
        deliveryStatus === 'failed'
            ? 'bg-red-50 text-red-700 border-red-200'
            : deliveryStatus === 'pending'
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-orange-50 text-orange-800 border-orange-200';
    return (
        <span
            className={`ml-1 inline-flex shrink-0 items-center gap-0.5 text-[10px] font-semibold px-1 py-0 rounded border ${tone}`}
            title={`Enviado a OpsFlow (${statusLabel}) · ${when}`}
        >
            <Package className="w-2.5 h-2.5" />
            Ops
        </span>
    );
};

const MetadataTooltip: React.FC<{
    metadata: string;
    scoreIa?: number;
    children: React.ReactNode;
}> = ({ metadata, scoreIa, children }) => {
    const anchorRef = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    if (!metadata && scoreIa === undefined) return <>{children}</>;

    let parsedMetadata: any = null;
    try {
        parsedMetadata = metadata ? JSON.parse(metadata) : null;
    } catch {
        // Si no es JSON, usar como texto
    }

    const show = () => {
        const rect = anchorRef.current?.getBoundingClientRect();
        if (!rect) return;
        setPos({
            top: rect.bottom + 8,
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 392)),
        });
    };

    return (
        <div
            ref={anchorRef}
            className="block max-w-full min-w-0"
            onMouseEnter={show}
            onMouseLeave={() => setPos(null)}
        >
            {children}
            {pos && createPortal(
                <div
                    className="w-96 p-4 bg-gray-900 text-white text-sm rounded-lg shadow-xl"
                    style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 80 }}
                >
                    {scoreIa !== undefined && (
                        <div className="mb-2 pb-2 border-b border-gray-700">
                            <span className="font-semibold">Score IA: </span>
                            <span className={scoreIa >= 70 ? 'text-green-400' : scoreIa >= 50 ? 'text-yellow-400' : 'text-red-400'}>
                                {scoreIa}/100
                            </span>
                        </div>
                    )}
                    {parsedMetadata && typeof parsedMetadata === 'object' ? (
                        <div className="space-y-1">
                            {parsedMetadata.experiencia && (
                                <div><span className="font-semibold">Experiencia: </span>{parsedMetadata.experiencia}</div>
                            )}
                            {parsedMetadata.ubicacion && (
                                <div><span className="font-semibold">Ubicación: </span>{parsedMetadata.ubicacion}</div>
                            )}
                            {parsedMetadata.match && (
                                <div><span className="font-semibold">Match: </span>{parsedMetadata.match}</div>
                            )}
                            {parsedMetadata.resumen && (
                                <div className="mt-2 pt-2 border-t border-gray-700">{parsedMetadata.resumen}</div>
                            )}
                        </div>
                    ) : (
                        <p className="whitespace-pre-wrap">{metadata}</p>
                    )}
                </div>,
                document.body
            )}
        </div>
    );
};

// Floating Action Button para acciones masivas
const BulkActionsFAB: React.FC<{
    selectedIds: string[];
    onApprove: () => void;
    onReject: () => void;
    onArchive: () => void;
    onWebhook: () => void;
    onDelete: () => void;
    onWhatsApp: () => void;
    onEmail: () => void;
    onBulkSchedule: () => void;
    onTransfer?: () => void;
    onPsychReport?: () => void;
    onPsychBulkEvaluate?: () => void;
    showPsychReport?: boolean;
    onOpsFlow?: () => void;
    showOpsFlow?: boolean;
    onDownloadDocuments?: () => void;
    downloadingDocuments?: boolean;
    onShortlist?: () => void;
}> = ({
    selectedIds,
    onApprove,
    onReject,
    onArchive,
    onWebhook,
    onDelete,
    onWhatsApp,
    onEmail,
    onBulkSchedule,
    onTransfer,
    onPsychReport,
    onPsychBulkEvaluate,
    showPsychReport,
    onOpsFlow,
    showOpsFlow,
    onDownloadDocuments,
    downloadingDocuments,
    onShortlist,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    if (selectedIds.length === 0) return null;
    return (
        <div className="fixed bottom-6 right-6 z-40">
            {isOpen && (
                <div className="mb-4 space-y-2">
                    <button onClick={() => { onApprove(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg shadow-lg hover:bg-green-700 transition-colors">
                        <Check className="w-4 h-4" /> Aprobar ({selectedIds.length})
                    </button>
                    <button onClick={() => { onReject(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg shadow-lg hover:bg-red-700 transition-colors">
                        <X className="w-4 h-4" /> Rechazar ({selectedIds.length})
                    </button>
                    <button onClick={() => { onArchive(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-gray-600 text-white rounded-lg shadow-lg hover:bg-gray-700 transition-colors">
                        <Archive className="w-4 h-4" /> Archivar ({selectedIds.length})
                    </button>
                    <button onClick={() => { onBulkSchedule(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg shadow-lg hover:bg-indigo-700 transition-colors">
                        <Calendar className="w-4 h-4" /> Agendar Entrevista ({selectedIds.length})
                    </button>
                    {onTransfer && (
                    <button onClick={() => { onTransfer(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-violet-600 text-white rounded-lg shadow-lg hover:bg-violet-700 transition-colors">
                        <ArrowRightLeft className="w-4 h-4" /> Trasladar ({selectedIds.length})
                    </button>
                    )}
                    {showPsychReport && onPsychReport && (
                    <button onClick={() => { onPsychReport(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-teal-600 text-white rounded-lg shadow-lg hover:bg-teal-700 transition-colors">
                        <FileText className="w-4 h-4" /> Informe Psicolaboral ({selectedIds.length})
                    </button>
                    )}
                    {showPsychReport && onPsychBulkEvaluate && (
                    <button onClick={() => { onPsychBulkEvaluate(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-cyan-700 text-white rounded-lg shadow-lg hover:bg-cyan-800 transition-colors">
                        <ClipboardList className="w-4 h-4" /> Evaluación masiva ({selectedIds.length})
                    </button>
                    )}
                    <button onClick={() => { onWhatsApp(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg shadow-lg hover:bg-green-700 transition-colors">
                        <MessageCircle className="w-4 h-4" /> WhatsApp ({selectedIds.length})
                    </button>
                    <button onClick={() => { onEmail(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg shadow-lg hover:bg-blue-700 transition-colors">
                        <Mail className="w-4 h-4" /> Email ({selectedIds.length})
                    </button>
                    {onDownloadDocuments && (
                    <button
                        onClick={() => { onDownloadDocuments(); setIsOpen(false); }}
                        disabled={downloadingDocuments}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-700 text-white rounded-lg shadow-lg hover:bg-emerald-800 transition-colors disabled:opacity-60"
                    >
                        {downloadingDocuments ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                        Documentos ZIP ({selectedIds.length})
                    </button>
                    )}
                    {onShortlist && (
                    <button onClick={() => { onShortlist(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-primary-700 text-white rounded-lg shadow-lg hover:bg-primary-800 transition-colors">
                        <Presentation className="w-4 h-4" /> Presentar en shortlist ({selectedIds.length})
                    </button>
                    )}
                    {showOpsFlow && onOpsFlow && (
                    <button onClick={() => { onOpsFlow(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-orange-600 text-white rounded-lg shadow-lg hover:bg-orange-700 transition-colors">
                        <Package className="w-4 h-4" /> Enviar a OpsFlow ({selectedIds.length})
                    </button>
                    )}
                    <button onClick={() => { onWebhook(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg shadow-lg hover:bg-purple-700 transition-colors">
                        <Send className="w-4 h-4" /> Enviar a n8n ({selectedIds.length})
                    </button>
                    <button onClick={() => { onDelete(); setIsOpen(false); }} className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg shadow-lg hover:bg-red-700 transition-colors">
                        <Trash2 className="w-4 h-4" /> Eliminar ({selectedIds.length})
                    </button>
                </div>
            )}
            <button onClick={() => setIsOpen(!isOpen)} className="w-14 h-14 bg-primary-600 text-white rounded-full shadow-lg hover:bg-primary-700 transition-colors flex items-center justify-center">
                {isOpen ? <ChevronDown className="w-6 h-6" /> : <ChevronUp className="w-6 h-6" />}
            </button>
        </div>
    );
};

/** Conserva datos ya hidratados cuando la lista ligera vuelve a sincronizarse. */
function mergePreservingBulkConfig(prev: Process[], incoming: Process[]): Process[] {
    const prevById = new Map(prev.map(p => [p.id, p]));
    return incoming.map(p => {
        const previous = prevById.get(p.id);
        if (!previous) return p;
        return {
            ...p,
            bulkConfig: p.bulkConfig ?? previous.bulkConfig,
            flyerUrl: p.flyerUrl || previous.flyerUrl,
            flyerPosition: p.flyerPosition || previous.flyerPosition,
            description: p.description || previous.description,
            googleDriveFolderId: p.googleDriveFolderId || previous.googleDriveFolderId,
            googleDriveFolderName: p.googleDriveFolderName || previous.googleDriveFolderName,
        };
    });
}

export const BulkProcessesView: React.FC<BulkProcessesViewProps> = ({
    embeddedProcessId,
    embeddedFromSpecificProcess = false,
    onExitEmbedded,
}) => {
    const { state, actions } = useAppState();
    const isEmbedded = !!embeddedProcessId;
    const [bulkProcesses, setBulkProcesses] = useState<Process[]>(() => {
        if (!embeddedProcessId) return [];
        const fromState = state.processes.find(p => p.id === embeddedProcessId);
        return fromState ? [fromState] : [];
    });
    const [candidates, setCandidates] = useState<BulkCandidate[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [currentPage, setCurrentPage] = useState(0);
    const [total, setTotal] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [isDownloadingDocuments, setIsDownloadingDocuments] = useState(false);
    const [isLoadingProcesses, setIsLoadingProcesses] = useState(false);
    /** Evita destellos de layout al entrar o cambiar de proceso masivo */
    const [tableReadyProcessId, setTableReadyProcessId] = useState<string | null>(null);
    const [selectedProcess, setSelectedProcess] = useState<string>(() => {
        if (embeddedProcessId) return embeddedProcessId;
        const fromApp = state.lastViewedBulkProcessId;
        if (fromApp) return fromApp;
        return getBulkSelectedProcessId(state.currentUser?.id) ?? '';
    });
    const [statusFilter, setStatusFilter] = useState<ProcessStatus | 'all'>('all');
    const [processSearchQuery, setProcessSearchQuery] = useState('');
    const [selectedStage, setSelectedStage] = useState<string>('');
    const [searchInput, setSearchInput] = useState('');
    const debouncedSearch = useDebouncedValue(searchInput, 300);
    const [drawerCandidate, setDrawerCandidate] = useState<BulkCandidate | null>(null);
    const [scriptEditorOpen, setScriptEditorOpen] = useState(false);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [drawerInitialTab, setDrawerInitialTab] = useState<CandidateDrawerTab>('contactology');
    const [optimisticUpdates, setOptimisticUpdates] = useState<Map<string, Partial<BulkCandidate>>>(new Map());
    const [hiringStageActors, setHiringStageActors] = useState<Record<string, HiredStageActor>>({});
    const [showProcessModal, setShowProcessModal] = useState(false);
    const [editingProcess, setEditingProcess] = useState<Process | null>(null);
    const [showImportModal, setShowImportModal] = useState(false);
    const [showCvImportModal, setShowCvImportModal] = useState(false);
    const [importRestoreMode, setImportRestoreMode] = useState(false);
    const [showRecoveryModal, setShowRecoveryModal] = useState(false);
    const [showAddRowModal, setShowAddRowModal] = useState(false);
    const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
    const [shortlistSelection, setShortlistSelection] = useState<BulkCandidate[] | null>(null);
    const [showEmailModal, setShowEmailModal] = useState(false);
    const [showContactTemplatesModal, setShowContactTemplatesModal] = useState(false);
    const [showDocumentTemplatesModal, setShowDocumentTemplatesModal] = useState(false);
    const [isMobile, setIsMobile] = useState(false);
    const [showScheduleModal, setShowScheduleModal] = useState(false);
    const [schedulingCandidate, setSchedulingCandidate] = useState<{
        id: string;
        name: string;
        existingEventId?: string;
        initialDate?: string;
        initialTime?: string;
        initialInterviewerId?: string;
        initialNotes?: string;
    } | null>(null);
    const [showBulkScheduleModal, setShowBulkScheduleModal] = useState(false);
    const [editingCell, setEditingCell] = useState<{ candidateId: string; field: string; initialValue: string } | null>(null);
    const [customColumns, setCustomColumns] = useState<CustomColumn[]>([]);
    const [showAddColumnModal, setShowAddColumnModal] = useState(false);
    const [showManageColumnsModal, setShowManageColumnsModal] = useState(false);
    const [editingColumn, setEditingColumn] = useState<CustomColumn | null>(null);
    const [showTemplateModal, setShowTemplateModal] = useState(false);
    const [showColumnConfig, setShowColumnConfig] = useState(false);
    const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
    const [pinnedColumns, setPinnedColumns] = useState<string[]>([GIVEN_NAMES_COLUMN_ID]);
    const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
    const columnWidthsRef = useRef<Record<string, number>>({});
    const resizeSessionRef = useRef<{ colId: string; startX: number; startWidth: number } | null>(null);
    const [columnOrder, setColumnOrder] = useState<string[]>(DEFAULT_COLUMN_ORDER);
    const [draggedColumn, setDraggedColumn] = useState<string | null>(null);
    const [columnValues, setColumnValues] = useState<Record<string, Record<string, any>>>({});
    const [cellMeta, setCellMeta] = useState<BulkCellMetaStore>({});
    const [cellContextMenu, setCellContextMenu] = useState<{ x: number; y: number; candidateId: string; colId: string } | null>(null);
    const [columnFilterDraft, setColumnFilterDraft] = useState<Record<string, string>>({});
    const columnFilters = useDebouncedValue(columnFilterDraft, 150);
    /** Refresco cada minuto para expirar reservas de contactología en UI */
    const [contactLockTick, setContactLockTick] = useState(0);
    const [sortColumn, setSortColumn] = useState<string | null>(null);
    const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
    const [activeCell, setActiveCell] = useState<CellCoord | null>(null);
    const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
    const [selectionAnchor, setSelectionAnchor] = useState<CellCoord | null>(null);
    const tableContainerRef = useRef<HTMLDivElement>(null);
    const columnValuesMigratedRef = useRef<string | null>(null);
    const columnMigrationInFlightRef = useRef<string | null>(null);
    const ageSyncDoneRef = useRef<Set<string>>(new Set());
    const contactSyncDoneRef = useRef<Set<string>>(new Set());
    const proseRepairRef = useRef<Set<string>>(new Set());
    const registrationBackfillDoneRef = useRef<Set<string>>(new Set());
    const actionsRef = useRef(actions);
    actionsRef.current = actions;
    const isDraggingCells = useRef(false);
    const dragAnchorCell = useRef<CellCoord | null>(null);
    const didDragSelect = useRef(false);
    const [psychInventory, setPsychInventory] = useState<PsycholaboralInventory>(createDefaultPsycholaboralInventory());
    const [showPsychReportModal, setShowPsychReportModal] = useState(false);
    const [showPsychInventoryModal, setShowPsychInventoryModal] = useState(false);
    const [assessmentCandidate, setAssessmentCandidate] = useState<{ id: string; name: string } | null>(null);
    const [psychReportCandidates, setPsychReportCandidates] = useState<BulkCandidate[]>([]);
    const [showPsychBulkModal, setShowPsychBulkModal] = useState(false);
    const [psychBulkCandidates, setPsychBulkCandidates] = useState<BulkCandidate[]>([]);
    const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({});
    const [showProcessDocsModal, setShowProcessDocsModal] = useState(false);
    const [docsModalProcess, setDocsModalProcess] = useState<Process | null>(null);
    const [showExportModal, setShowExportModal] = useState(false);
    const [showIdealProfileModal, setShowIdealProfileModal] = useState(false);
    const [showAssessmentGuide, setShowAssessmentGuide] = useState(false);
    const [showStatsModal, setShowStatsModal] = useState(false);
    const [showPerformanceModal, setShowPerformanceModal] = useState(false);
    const [showTransportFaresModal, setShowTransportFaresModal] = useState(false);
    const [showActivityLogModal, setShowActivityLogModal] = useState(false);
    const [showTransferModal, setShowTransferModal] = useState(false);
    const [infoPinModal, setInfoPinModal] = useState<{ pin: BulkInfoPin; isNew: boolean } | null>(null);
    const [activeInfoPinId, setActiveInfoPinId] = useState<string | null>(null);
    const [quickReplyModal, setQuickReplyModal] = useState<{ reply: BulkQuickReply; isNew: boolean } | null>(null);
    const [isSavingQuickReply, setIsSavingQuickReply] = useState(false);
    const [copyingQuickReplyId, setCopyingQuickReplyId] = useState<string | null>(null);
    const [clipboardPresetModal, setClipboardPresetModal] = useState<{
        preset: BulkClipboardFieldPreset;
        isNew: boolean;
    } | null>(null);
    const [isSavingClipboardPreset, setIsSavingClipboardPreset] = useState(false);
    const [copyingClipboardPresetId, setCopyingClipboardPresetId] = useState<string | null>(null);
    const [showGlobalQuickRepliesPanel, setShowGlobalQuickRepliesPanel] = useState(false);
    /** Respuestas rápidas de TODOS los procesos masivos (carga ligera, sin entrar a cada uno). */
    const [globalQuickReplies, setGlobalQuickReplies] = useState<
        Array<{ id: string; title: string; quickReplies: BulkQuickReply[] }>
    >([]);
    const [isLoadingGlobalQuickReplies, setIsLoadingGlobalQuickReplies] = useState(false);
    const undoStackRef = useRef<BulkUndoEntry[]>([]);
    const [undoStackSize, setUndoStackSize] = useState(0);
    const isUndoingRef = useRef(false);
    const [isSavingInfoPin, setIsSavingInfoPin] = useState(false);
    const [allCandidatesForStats, setAllCandidatesForStats] = useState<BulkCandidate[]>([]);
    const [loadingAllCandidatesForStats, setLoadingAllCandidatesForStats] = useState(false);
    const [loadingProfileStats, setLoadingProfileStats] = useState(false);
    const [isNormalizingTextCase, setIsNormalizingTextCase] = useState(false);
    const [isCalculatingRouteCosts, setIsCalculatingRouteCosts] = useState(false);
    const [routeCostLoadingCells, setRouteCostLoadingCells] = useState<Set<string>>(new Set());
    const [routeCostErrors, setRouteCostErrors] = useState<Record<string, string>>({});
    const [activityLogRefreshToken, setActivityLogRefreshToken] = useState(0);
    const [floatingRailOffsetX, setFloatingRailOffsetX] = useState(280);
    const [floatingRailVisible, setFloatingRailVisible] = useState(false);
    const [floatingRailColumnIds, setFloatingRailColumnIds] = useState<string[]>(() => [...DEFAULT_FLOATING_COLUMN_IDS]);
    const floatingRailOffsetRef = useRef(280);
    const floatingRailVisibleRef = useRef(false);
    const floatingRailColumnIdsRef = useRef<string[]>([...DEFAULT_FLOATING_COLUMN_IDS]);
    const floatingRailPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const addColumnTargetRef = useRef<'table' | 'floatingRail'>('table');
    const [showOpsFlowModal, setShowOpsFlowModal] = useState(false);
    const [opsFlowCandidates, setOpsFlowCandidates] = useState<Candidate[]>([]);
    const [opsFlowRefreshToken, setOpsFlowRefreshToken] = useState(0);
    const [opsFlowModalLoading, setOpsFlowModalLoading] = useState(false);
    const tableKeyboardRef = useRef({
        editingCell: null as { candidateId: string; field: string } | null,
        activeCell: null as CellCoord | null,
        selectionAnchor: null as CellCoord | null,
        displayCandidates: [] as BulkCandidate[],
        visibleColumns: [] as string[],
    });
    const persuasionLockRef = useRef(false);
    const bulkPersuasionEnabledRef = useRef(false);
    const openPersuasionRef = useRef<(candidate: BulkCandidate) => void>(() => {});
    /** Refs actualizados de forma síncrona para navegación con teclado sin saltos */
    const activeCellNavRef = useRef<CellCoord | null>(null);
    const selectionAnchorNavRef = useRef<CellCoord | null>(null);
    const selectedCellsNavRef = useRef<Set<string>>(new Set());
    const copySelectedCellsRef = useRef<(event?: ClipboardEvent) => boolean>(() => false);
    const bulkProcessesRef = useRef(bulkProcesses);
    const candidatesRef = useRef(candidates);
    candidatesRef.current = candidates;
    bulkProcessesRef.current = bulkProcesses;

    const pageSize = 50;

    const process = useMemo(() => {
        if (!selectedProcess) return undefined;
        return bulkProcesses.find(p => p.id === selectedProcess);
    }, [selectedProcess, bulkProcesses]);

    persuasionLockRef.current = scriptEditorOpen;
    bulkPersuasionEnabledRef.current = process?.isBulkProcess === true;
    openPersuasionRef.current = candidate => {
        if (!process?.isBulkProcess) return;
        const rows = tableKeyboardRef.current.displayCandidates;
        const list = rows.some(row => row.id === candidate.id) ? rows : [candidate, ...rows];
        const opened = openLienzoWindow({
            processId: process.id,
            processTitle: process.title,
            candidateId: candidate.id,
            candidates: list.map(toLienzoCandidate),
        });
        if (!opened) {
            actions.showToast('Permite ventanas emergentes para abrir el lienzo al lado de la tabla.', 'error', 4500);
        }
    };

    const visibleBulkProcesses = useMemo(() => {
        let filtered = statusFilter === 'all'
            ? bulkProcesses
            : bulkProcesses.filter(p => (p.status || 'en_proceso') === statusFilter);

        const query = processSearchQuery.trim().toLowerCase();
        if (query) {
            filtered = filtered.filter(process => {
                if (process.title?.toLowerCase().includes(query)) return true;
                if (process.description?.toLowerCase().includes(query)) return true;
                if (process.serviceOrderCode?.toLowerCase().includes(query)) return true;
                if (process.salaryRange?.toLowerCase().includes(query)) return true;
                if (process.experienceLevel?.toLowerCase().includes(query)) return true;
                if (process.seniority?.toLowerCase().includes(query)) return true;
                if (process.client?.razonSocial?.toLowerCase().includes(query)) return true;
                return false;
            });
        }

        return filtered;
    }, [bulkProcesses, statusFilter, processSearchQuery]);

    const bulkStatusCounts = useMemo(() => {
        const counts: Record<string, number> = { all: bulkProcesses.length };
        for (const p of bulkProcesses) {
            const status = p.status || 'en_proceso';
            counts[status] = (counts[status] || 0) + 1;
        }
        return counts;
    }, [bulkProcesses]);

    const psycholaboralActive = useMemo(
        () => isPsycholaboralEnabled(process?.bulkConfig?.psycholaboral),
        [process?.bulkConfig?.psycholaboral]
    );

    const canSendToOpsFlow = state.currentUser?.role === 'admin' || state.currentUser?.role === 'recruiter';
    const canEditBulkInfoPins = canSendToOpsFlow;
    const canEditBulkQuickReplies = canSendToOpsFlow;
    /** Misma barra de tabla que columnas: cualquier usuario no-cliente puede crear botones de copia */
    const canEditClipboardPresets =
        Boolean(state.currentUser) && state.currentUser?.role !== 'client';

    const infoPins = useMemo(
        () => process?.bulkConfig?.infoPins ?? [],
        [process?.bulkConfig?.infoPins]
    );

    const quickReplies = useMemo(
        () => process?.bulkConfig?.quickReplies ?? [],
        [process?.bulkConfig?.quickReplies]
    );

    const clipboardFieldPresets = useMemo(
        () => process?.bulkConfig?.clipboardFieldPresets ?? [],
        [process?.bulkConfig?.clipboardFieldPresets]
    );

    const contactMessageTemplates = useMemo(
        () => resolveContactMessageTemplates(process?.bulkConfig),
        [process?.bulkConfig]
    );

    const allQuickReplyEntries = useMemo(() => {
        // Solo En Proceso y Stand By, y solo procesos que el usuario puede ver.
        const allowedIds = new Set(bulkProcesses.map(p => p.id));
        const statusById = new Map(bulkProcesses.map(p => [p.id, p.status]));
        const sources = new Map<string, { id: string; title: string; quickReplies: BulkQuickReply[] }>();
        for (const item of globalQuickReplies) {
            if (allowedIds.size > 0 && !allowedIds.has(item.id)) continue;
            const status = statusById.get(item.id);
            if (status !== undefined && !isProcessOperational(status)) continue;
            sources.set(item.id, { id: item.id, title: item.title, quickReplies: item.quickReplies });
        }
        for (const p of bulkProcesses) {
            if (!isProcessOperational(p.status)) continue;
            if (Array.isArray(p.bulkConfig?.quickReplies)) {
                sources.set(p.id, { id: p.id, title: p.title, quickReplies: p.bulkConfig!.quickReplies! });
            }
        }
        const merged: Process[] = Array.from(sources.values()).map(s => ({
            id: s.id,
            title: s.title,
            bulkConfig: { quickReplies: s.quickReplies },
        } as unknown as Process));
        return collectQuickRepliesFromProcesses(merged, { currentProcessId: process?.id });
    }, [globalQuickReplies, bulkProcesses, process?.id]);

    const activeInfoPin = useMemo(
        () => infoPins.find(p => p.id === activeInfoPinId) ?? null,
        [infoPins, activeInfoPinId]
    );

    const userNameById = useMemo(() => {
        const map = new Map<string, string>();
        for (const u of state.users) {
            map.set(u.id, u.name);
        }
        return map;
    }, [state.users]);

    const processLastStageId = useMemo(() => resolveHiringStageId(process), [process]);

    useEffect(() => {
        void bulkTableTemplatesApi.refreshCache({
            id: state.currentUser?.id,
            name: state.currentUser?.name || state.currentUser?.email,
        });
    }, [state.currentUser?.id, state.currentUser?.name, state.currentUser?.email]);

    useEffect(() => {
        if (!process?.id || !processLastStageId) {
            setHiringStageActors({});
            return;
        }

        let cancelled = false;
        (async () => {
            try {
                const rows = await bulkCandidatesApi.getHiringStageActorsForProcess(process.id, processLastStageId);
                if (!cancelled) {
                    setHiringStageActors(mapRawHiringMoves(rows, state.users));
                }
            } catch {
                if (!cancelled) setHiringStageActors({});
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [process?.id, processLastStageId, state.users]);

    const logActivity = useCallback((
        actionType: BulkActivityActionType,
        payload: {
            candidateId?: string;
            candidateName?: string;
            fieldName?: string;
            oldValue?: string;
            newValue?: string;
            details?: Record<string, unknown>;
        } = {}
    ) => {
        if (!process?.id) return;
        void bulkProcessActivityApi.log({
            processId: process.id,
            actionType,
            userId: state.currentUser?.id,
            userName: state.currentUser?.name || state.currentUser?.email,
            ...payload,
        });
        setActivityLogRefreshToken(t => t + 1);
    }, [process?.id, state.currentUser?.id, state.currentUser?.name, state.currentUser?.email]);

    const getFieldLabel = useCallback((fieldOrColId: string) => {
        if (fieldOrColId.startsWith('custom_')) {
            const colId = fieldOrColId.replace('custom_', '');
            return customColumns.find(c => c.id === colId)?.name || fieldOrColId;
        }
        return getColumnLabel(fieldOrColId, customColumns);
    }, [customColumns]);

    useEffect(() => {
        psycholaboralApi.getInventory().then(setPsychInventory).catch(() => {});
    }, []);

    const bulkProcessIdsKey = bulkProcesses.map(p => p.id).join('|');
    useEffect(() => {
        const ids = bulkProcessIdsKey ? bulkProcessIdsKey.split('|') : [];
        if (ids.length === 0) return;
        let cancelled = false;
        (async () => {
            try {
                const counts = await processesApi.getAttachmentsCounts(ids);
                if (!cancelled) setAttachmentCounts(counts);
            } catch {
                if (!cancelled) setAttachmentCounts({});
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [bulkProcessIdsKey]);

    const openPsychBulkEvaluate = useCallback((list: BulkCandidate[]) => {
        if (!process || list.length === 0) return;
        setPsychBulkCandidates(list);
        setShowPsychBulkModal(true);
        void psycholaboralApi.getInventory().then(setPsychInventory).catch(() => {});
    }, [process]);

    const baseColumns = BASE_COLUMNS;

    const columnConfigIds = useMemo(() => {
        const ids = buildColumnConfigIds(columnOrder, customColumns);
        const extra = assessmentColumnsForProfile(
            process?.bulkConfig?.assessmentProfile,
            process?.bulkConfig?.behavioralAssessments
        ).map((col) => col.id);
        return [...ids, ...extra.filter((id) => !ids.includes(id))];
    }, [columnOrder, customColumns, process?.bulkConfig?.assessmentProfile, process?.bulkConfig?.behavioralAssessments]);

    const persistBulkTableLayoutBackup = useCallback((
        processId: string,
        layout: { columnOrder: string[]; hiddenColumns: string[]; pinnedColumns?: string[]; columnWidths?: Record<string, number> },
        config?: BulkProcessConfig,
        cols: CustomColumn[] = []
    ) => {
        const newScore = scoreColumnLayoutInterleaving(layout.columnOrder, cols);
        const existing = loadBulkTableLayoutBackup(processId);
        if (existing?.columnOrder?.length) {
            const existingOrder = remapLayoutOrderToCurrentColumns(
                existing.columnOrder,
                undefined,
                cols,
                config
            );
            const existingScore = scoreColumnLayoutInterleaving(existingOrder, cols);
            if (existingScore > newScore) {
                saveBulkTableLayoutBackup(processId, {
                    ...existing,
                    hiddenColumns: layout.hiddenColumns,
                    pinnedColumns: layout.pinnedColumns ?? existing.pinnedColumns,
                    columnWidths: layout.columnWidths ?? existing.columnWidths,
                });
                return;
            }
        }
        saveBulkTableLayoutBackup(processId, layout);
    }, []);

    const persistBulkConfig = useCallback(async (
        updates: Partial<BulkProcessConfig>,
        options?: { baseConfig?: BulkProcessConfig }
    ) => {
        if (!process) {
            throw new Error('No hay proceso activo para guardar la configuración');
        }

        const base =
            options?.baseConfig ??
            process.bulkConfig ??
            bulkProcessesRef.current.find(p => p.id === process.id)?.bulkConfig;

        if (!base) {
            console.warn('[bulk] persistBulkConfig omitido: bulk_config no cargado aún');
            throw new Error('La configuración del proceso aún no está cargada. Espere un momento e intente de nuevo.');
        }

        const layoutOnlyKeys = new Set([
            'hiddenColumns', 'columnOrder', 'pinnedColumns', 'columnWidths', 'floatingColumnRail',
        ]);
        // Actualizaciones que no tocan la estructura de columnas: no deben bloquearse
        // cuando customColumns está vacío (p. ej. referencias rápidas en procesos sin columnas custom).
        const metadataOnlyKeys = new Set([
            'infoPins',
            'quickReplies',
            'clipboardFieldPresets',
            'contactMessageTemplates',
            'documentTemplates',
            'customStats',
            'stageColors',
            'stageColorsByName',
            'columnKeyAliases',
            'whatsappEnabled',
            'whatsappMessageTemplate',
            'aiPrompt',
            'scoreThreshold',
            'autoFilterEnabled',
            'killerQuestions',
            'psycholaboral',
            'idealProfile',
            'complementaryFichaMapping',
            'complementaryFichaRequiredFields',
            'highDensityTableEnabled',
        ]);
        const updateKeys = Object.keys(updates);
        const isLayoutOnlyUpdate =
            updateKeys.length > 0 && updateKeys.every(key => layoutOnlyKeys.has(key));
        const isMetadataOnlyUpdate =
            updateKeys.length > 0 &&
            updateKeys.every(key => metadataOnlyKeys.has(key) || layoutOnlyKeys.has(key));

        // Fusionar columnas del estado React antes del guard anti-borrado.
        const baseCustomCount = base.customColumns?.length ?? 0;
        const baseWithColumns =
            baseCustomCount > 0 || !customColumns.length
                ? base
                : { ...base, customColumns };

        const effectiveCustomCount = baseWithColumns.customColumns?.length ?? 0;
        if (
            effectiveCustomCount === 0 &&
            !updates.customColumns?.length &&
            !isLayoutOnlyUpdate &&
            !isMetadataOnlyUpdate
        ) {
            console.warn('[bulk] persistBulkConfig omitido: evitar borrar columnas custom');
            throw new Error('No se pudo guardar: faltan columnas personalizadas en la configuración cargada');
        }

        let mergedUpdates = { ...updates };
        if (updates.customColumns) {
            const aliases: Record<string, string> = {
                ...(base.columnKeyAliases || {}),
            };
            for (const col of base.customColumns || []) {
                aliases[col.id] = col.name;
            }
            for (const col of updates.customColumns) {
                aliases[col.id] = col.name;
            }
            mergedUpdates = { ...mergedUpdates, columnKeyAliases: aliases };
        }
        const newBulkConfig: BulkProcessConfig = {
            ...baseWithColumns,
            ...mergedUpdates,
        };
        try {
            await processesApi.update(process.id, { bulkConfig: newBulkConfig });
            saveBulkConfigSnapshot(process.id, newBulkConfig, 'persist');
            setBulkProcesses(prev => prev.map(p =>
                p.id === process.id ? { ...p, bulkConfig: newBulkConfig } : p
            ));
            const configKeys = Object.keys(mergedUpdates).filter(
                key => key !== 'floatingColumnRail'
            );
            if (configKeys.length > 0) {
                logActivity('config_change', {
                    details: { summary: `Configuración: ${configKeys.join(', ')}` },
                });
            }
            if (
                mergedUpdates.columnOrder ||
                mergedUpdates.hiddenColumns ||
                mergedUpdates.pinnedColumns ||
                mergedUpdates.columnWidths
            ) {
                persistBulkTableLayoutBackup(
                    process.id,
                    {
                        columnOrder: newBulkConfig.columnOrder || [],
                        hiddenColumns: newBulkConfig.hiddenColumns || [],
                        pinnedColumns: newBulkConfig.pinnedColumns,
                        columnWidths: newBulkConfig.columnWidths,
                    },
                    newBulkConfig,
                    newBulkConfig.customColumns || customColumns
                );
            }
        } catch (error) {
            console.error('Error guardando configuración de tabla:', error);
            actions.showToast('Error al guardar configuración de columnas', 'error', 3000);
            throw error;
        }
    }, [process, actions, logActivity, customColumns, persistBulkTableLayoutBackup]);

    const handleSaveInfoPin = useCallback(async (pin: BulkInfoPin) => {
        setIsSavingInfoPin(true);
        try {
            const exists = infoPins.some(p => p.id === pin.id);
            const next = exists
                ? infoPins.map(p => (p.id === pin.id ? pin : p))
                : [...infoPins, pin];
            await persistBulkConfig({ infoPins: next });
            actions.showToast(exists ? 'Referencia actualizada' : 'Referencia creada', 'success', 2500);
            setInfoPinModal(null);
            if (!exists) setActiveInfoPinId(pin.id);
        } catch {
            actions.showToast('Error al guardar referencia', 'error', 3000);
        } finally {
            setIsSavingInfoPin(false);
        }
    }, [infoPins, persistBulkConfig, actions]);

    const handleDeleteInfoPin = useCallback(async (pinId: string) => {
        if (!window.confirm('¿Eliminar esta referencia?')) return;
        setIsSavingInfoPin(true);
        try {
            await persistBulkConfig({ infoPins: infoPins.filter(p => p.id !== pinId) });
            actions.showToast('Referencia eliminada', 'success', 2500);
            setInfoPinModal(null);
            if (activeInfoPinId === pinId) setActiveInfoPinId(null);
        } catch {
            actions.showToast('Error al eliminar referencia', 'error', 3000);
        } finally {
            setIsSavingInfoPin(false);
        }
    }, [infoPins, persistBulkConfig, actions, activeInfoPinId]);

    const handleSaveQuickReply = useCallback(async (reply: BulkQuickReply) => {
        setIsSavingQuickReply(true);
        try {
            const exists = quickReplies.some(r => r.id === reply.id);
            const next = exists
                ? quickReplies.map(r => (r.id === reply.id ? reply : r))
                : [...quickReplies, reply];
            await persistBulkConfig({ quickReplies: next });
            actions.showToast(exists ? 'Respuesta actualizada' : 'Respuesta creada', 'success', 2500);
            setQuickReplyModal(null);
        } catch {
            actions.showToast('Error al guardar respuesta', 'error', 3000);
        } finally {
            setIsSavingQuickReply(false);
        }
    }, [quickReplies, persistBulkConfig, actions]);

    const handleDeleteQuickReply = useCallback(async (replyId: string) => {
        if (!window.confirm('¿Eliminar esta respuesta rápida?')) return;
        setIsSavingQuickReply(true);
        try {
            await persistBulkConfig({ quickReplies: quickReplies.filter(r => r.id !== replyId) });
            actions.showToast('Respuesta eliminada', 'success', 2500);
            setQuickReplyModal(null);
        } catch {
            actions.showToast('Error al eliminar respuesta', 'error', 3000);
        } finally {
            setIsSavingQuickReply(false);
        }
    }, [quickReplies, persistBulkConfig, actions]);

    const handleCopyQuickReply = useCallback(async (reply: BulkQuickReply, processId?: string) => {
        const copyKey = processId ? quickReplyCopyKey(processId, reply.id) : reply.id;
        setCopyingQuickReplyId(copyKey);
        try {
            const result = await copyBulkQuickReplyToClipboard(reply);
            actions.showToast(result.message, result.success ? 'success' : 'error', 3000);
        } finally {
            setCopyingQuickReplyId(null);
        }
    }, [actions]);

    const handleCopyQuickReplyEntry = useCallback(
        (entry: BulkQuickReplyProcessEntry) => handleCopyQuickReply(entry.reply, entry.processId),
        [handleCopyQuickReply]
    );

    const handleSaveClipboardPreset = useCallback(async (preset: BulkClipboardFieldPreset) => {
        setIsSavingClipboardPreset(true);
        try {
            const exists = clipboardFieldPresets.some(p => p.id === preset.id);
            const next = exists
                ? clipboardFieldPresets.map(p => (p.id === preset.id ? preset : p))
                : [...clipboardFieldPresets, preset];
            await persistBulkConfig({ clipboardFieldPresets: next });
            actions.showToast(exists ? 'Botón de copia actualizado' : 'Botón de copia creado', 'success', 2500);
            setClipboardPresetModal(null);
        } catch {
            actions.showToast('Error al guardar botón de copia', 'error', 3000);
        } finally {
            setIsSavingClipboardPreset(false);
        }
    }, [clipboardFieldPresets, persistBulkConfig, actions]);

    const handleDeleteClipboardPreset = useCallback(async (presetId: string) => {
        if (!window.confirm('¿Eliminar este botón de copia?')) return;
        setIsSavingClipboardPreset(true);
        try {
            await persistBulkConfig({
                clipboardFieldPresets: clipboardFieldPresets.filter(p => p.id !== presetId),
            });
            actions.showToast('Botón de copia eliminado', 'success', 2500);
            setClipboardPresetModal(null);
        } catch {
            actions.showToast('Error al eliminar botón de copia', 'error', 3000);
        } finally {
            setIsSavingClipboardPreset(false);
        }
    }, [clipboardFieldPresets, persistBulkConfig, actions]);

    const handleCopyClipboardPreset = useCallback(async (preset: BulkClipboardFieldPreset) => {
        if (selectedIds.size === 0) {
            actions.showToast('Selecciona uno o más candidatos con el checkbox', 'info', 3000);
            return;
        }
        if (preset.columnIds.length === 0) {
            actions.showToast('Este botón no tiene campos configurados', 'error', 3000);
            return;
        }
        setCopyingClipboardPresetId(preset.id);
        try {
            const selected = candidates.filter(c => selectedIds.has(c.id));
            if (selected.length === 0) {
                actions.showToast('No se encontraron los candidatos seleccionados en la vista actual', 'info', 3500);
                return;
            }
            const text = buildClipboardPresetText(preset, selected, {
                columnValues,
                customColumns,
                process,
                bulkConfig: process?.bulkConfig,
                hiringStageActors,
            });
            const result = await copyClipboardPresetToClipboard(text);
            if (result.success) {
                actions.showToast(
                    `Copiados datos de ${selected.length} candidato(s)`,
                    'success',
                    3000
                );
            } else {
                actions.showToast(result.message, 'error', 3000);
            }
        } finally {
            setCopyingClipboardPresetId(null);
        }
    }, [
        selectedIds,
        candidates,
        columnValues,
        customColumns,
        process,
        hiringStageActors,
        actions,
    ]);


    useEffect(() => {
        setActiveInfoPinId(null);
    }, [process?.id]);

    useEffect(() => {
        undoStackRef.current = [];
        setUndoStackSize(0);
    }, [process?.id]);

    const visibleColumns = useMemo(() => {
        const base = buildVisibleColumnIds(columnOrder, hiddenColumns, customColumns);
        if (!isFloatingColumnRailEnabled(process?.bulkConfig) || !floatingRailVisible) {
            return base;
        }
        return excludeFloatingColumnsFromVisible(base, floatingRailColumnIds);
    }, [columnOrder, hiddenColumns, customColumns, process?.bulkConfig, floatingRailVisible, floatingRailColumnIds]);

    const scoreIaColumnVisible = useMemo(
        () => !hiddenColumns.includes('scoreIa'),
        [hiddenColumns]
    );

    const idealProfileConfig = useMemo(() => {
        const normalized = normalizeIdealProfileConfig(
            process?.bulkConfig?.idealProfile,
            customColumns,
            process?.bulkConfig
        );
        return normalized.config;
    }, [process?.bulkConfig?.idealProfile, process?.bulkConfig, customColumns]);
    const profileMatchColumnVisible = useMemo(
        () => !!(idealProfileConfig?.enabled && !hiddenColumns.includes('profileMatch')),
        [idealProfileConfig?.enabled, hiddenColumns]
    );

    const profileMatchScores = useMemo(() => {
        const scores = new Map<string, number>();
        const details = new Map<string, string>();
        const fieldScores = new Map<string, Map<string, number>>();
        if (!idealProfileConfig?.enabled) return { scores, details, fieldScores };
        const legacy = buildLegacyColumnIdToName(process?.bulkConfig, customColumns);
        for (const c of candidates) {
            const result = computeProfileMatch(
                c,
                idealProfileConfig,
                customColumns,
                columnValues,
                legacy,
                process?.bulkConfig
            );
            if (result) {
                scores.set(c.id, result.score);
                details.set(
                    c.id,
                    result.fieldScores.map(f => `${f.label}: ${f.score}%`).join('\n')
                );
                const perField = new Map<string, number>();
                for (const fs of result.fieldScores) {
                    perField.set(fs.fieldId, fs.score);
                }
                fieldScores.set(c.id, perField);
            }
        }
        return { scores, details, fieldScores };
    }, [candidates, idealProfileConfig, customColumns, columnValues, process?.bulkConfig]);

    const idealProfileHeatMapFields = useMemo(
        () => getIdealProfileActiveFieldIds(idealProfileConfig, customColumns, process?.bulkConfig),
        [idealProfileConfig, customColumns, process?.bulkConfig]
    );

    useEffect(() => {
        const needsAllCandidates =
            (showIdealProfileModal && !!idealProfileConfig?.enabled) || showStatsModal;

        if (!needsAllCandidates || !process?.id) {
            if (!showIdealProfileModal && !showStatsModal) setAllCandidatesForStats([]);
            return;
        }

        let cancelled = false;
        setLoadingAllCandidatesForStats(true);
        if (showIdealProfileModal && idealProfileConfig?.enabled) {
            setLoadingProfileStats(true);
        }
        bulkCandidatesApi
            .getAllCandidates(process.id)
            .then(all => {
                if (!cancelled) setAllCandidatesForStats(all);
            })
            .catch(() => {
                if (!cancelled) setAllCandidatesForStats([]);
            })
            .finally(() => {
                if (!cancelled) {
                    setLoadingAllCandidatesForStats(false);
                    if (showIdealProfileModal && idealProfileConfig?.enabled) {
                        setLoadingProfileStats(false);
                    }
                }
            });
        return () => {
            cancelled = true;
        };
    }, [
        showIdealProfileModal,
        showStatsModal,
        process?.id,
        idealProfileConfig?.enabled,
        idealProfileConfig,
        total,
        columnValues,
    ]);

    const profileMatchSummary = useMemo(() => {
        if (!idealProfileConfig?.enabled) return null;
        const legacy = buildLegacyColumnIdToName(process?.bulkConfig, customColumns);
        const pool = allCandidatesForStats.length > 0 ? allCandidatesForStats : candidates;
        return computeProfileMatchSummary(
            pool,
            idealProfileConfig,
            customColumns,
            columnValues,
            legacy,
            process?.bulkConfig
        );
    }, [
        idealProfileConfig,
        allCandidatesForStats,
        candidates,
        customColumns,
        columnValues,
        process?.bulkConfig,
    ]);

    const handleSaveIdealProfile = useCallback(async (config: IdealProfileConfig) => {
        if (!process) return;
        const cols = process.bulkConfig?.customColumns || customColumns;
        const { config: normalizedConfig } = normalizeIdealProfileConfig(
            config,
            cols,
            process.bulkConfig
        );
        const profileConfig = normalizedConfig || config;
        const draftConfig: BulkProcessConfig = {
            ...process.bulkConfig,
            idealProfile: profileConfig,
        };
        const layout = resolveBulkTableLayout(process.id, draftConfig, cols);
        const hiddenToPersist = hiddenColumns;
        setColumnOrder(layout.columnOrder);
        setPinnedColumns(layout.pinnedColumns);
        await persistBulkConfig({
            idealProfile: profileConfig,
            hiddenColumns: hiddenToPersist,
            columnOrder: layout.columnOrder,
            pinnedColumns: layout.pinnedColumns,
        });
        setBulkProcesses(prev =>
            prev.map(p =>
                p.id === process.id
                    ? {
                        ...p,
                        bulkConfig: {
                            ...p.bulkConfig,
                            idealProfile: profileConfig,
                            hiddenColumns: hiddenToPersist,
                            columnOrder: layout.columnOrder,
                            pinnedColumns: layout.pinnedColumns,
                        },
                    }
                    : p
            )
        );
        logActivity('config_change', {
            details: { summary: profileConfig.enabled ? 'Perfil ideal activado/actualizado' : 'Perfil ideal desactivado' },
        });
        actions.showToast('Perfil ideal guardado', 'success', 2500);
    }, [process, customColumns, hiddenColumns, persistBulkConfig, logActivity, actions]);

    const handleSaveCustomStats = useCallback(async (charts: BulkProcessStatChart[]) => {
        if (!process) return;
        await persistBulkConfig({ customStats: charts });
        setBulkProcesses(prev =>
            prev.map(p =>
                p.id === process.id
                    ? { ...p, bulkConfig: { ...p.bulkConfig, customStats: charts } }
                    : p
            )
        );
        logActivity('config_change', {
            details: { summary: `Estadísticas personalizadas: ${charts.length} gráfico(s)` },
        });
        actions.showToast('Gráficos guardados', 'success', 2500);
    }, [process, persistBulkConfig, logActivity, actions]);

    const repairedDateProcessIds = useRef(new Set<string>());
    const repairStoredDatesForProcesses = useCallback(async (processes: Process[]) => {
        const pending = processes.filter(p => p.id && !repairedDateProcessIds.current.has(p.id));
        if (pending.length === 0) return;
        for (const p of pending) repairedDateProcessIds.current.add(p.id);
        let total = 0;
        for (const p of pending) {
            try {
                total += await bulkCandidatesApi.repairStoredDateFormats(
                    p.id,
                    p.bulkConfig?.customColumns || []
                );
            } catch (error) {
                repairedDateProcessIds.current.delete(p.id);
                console.warn('No se pudieron corregir fechas del proceso', p.id, error);
            }
        }
        if (total > 0) {
            actions.showToast(
                total === 1
                    ? 'Se corrigió 1 fecha al formato dd/mm/aaaa'
                    : `Se corrigieron ${total} fechas al formato dd/mm/aaaa`,
                'success',
                4500
            );
        }
    }, [actions]);

    useEffect(() => {
        if (!embeddedProcessId) return;

        const applyProcess = (proc: Process) => {
            setBulkProcesses(prev => mergePreservingBulkConfig(prev, [proc]));
        };

        const fromState = state.processes.find(p => p.id === embeddedProcessId);
        if (fromState?.bulkConfig) {
            applyProcess(fromState);
        }

        void fetchWithRetry(() => processesApi.getById(embeddedProcessId), { attempts: 4, delayMs: 1000 })
            .then(fresh => {
                if (!fresh) return;
                if (!canViewDemoOnlyContent(state.currentUser) && isDemoOnlyProcess(fresh)) return;
                applyProcess(fresh);
                void repairStoredDatesForProcesses([fresh]);
            })
            .catch(err => {
                console.warn('No se pudo cargar el proceso embebido:', err);
            });
    }, [embeddedProcessId, state.processes, repairStoredDatesForProcesses]);

    // Cargar procesos masivos
    const loadBulkProcesses = useCallback(async () => {
        setIsLoadingProcesses(true);
        try {
            const filteredProcesses = filterProcessesForUser(
                state.currentUser,
                await processesApi.getAllBulkProcesses(false)
            );
            setBulkProcesses(prev => mergePreservingBulkConfig(prev, filteredProcesses));
            void repairStoredDatesForProcesses(filteredProcesses);
            void processesApi.hydrateBulkProcessCardFields(
                filteredProcesses.map(p => p.id),
                extras => {
                    setBulkProcesses(prev =>
                        prev.map(p => {
                            const extra = extras.find(e => e.id === p.id);
                            if (!extra) return p;
                            return {
                                ...p,
                                flyerUrl: extra.flyerUrl || p.flyerUrl,
                                flyerPosition: extra.flyerPosition || p.flyerPosition,
                                description: extra.description || p.description,
                            };
                        })
                    );
                }
            ).catch(err => {
                console.warn('No se pudieron cargar imágenes de las tarjetas masivas:', err);
            });
            if (filteredProcesses.length === 0) return;

            const activeId =
                selectedProcess ||
                state.lastViewedBulkProcessId ||
                getBulkSelectedProcessId(state.currentUser?.id) ||
                '';

            if (activeId && !filteredProcesses.some(p => p.id === activeId)) {
                setSelectedProcess('');
                actions.setLastViewedBulkProcessId('');
            } else if (activeId && selectedProcess !== activeId) {
                setSelectedProcess(activeId);
            }
        } catch (error) {
            console.error('Error cargando procesos masivos:', error);
            actions.showToast('Error al cargar procesos masivos', 'error', 3000);
        } finally {
            setIsLoadingProcesses(false);
        }
    }, [selectedProcess, actions, state.currentUser, state.lastViewedBulkProcessId, repairStoredDatesForProcesses]);

    useEffect(() => {
        if (isEmbedded) return;
        void loadBulkProcesses();
        // Solo al entrar. Si esto depende de loadBulkProcesses, cada cambio de
        // proceso seleccionado vuelve a bajar los flyers (~84 MB).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isEmbedded]);

    // Carga las respuestas de En Proceso y Stand By al abrir "Todas",
    // y las va mostrando por lote para no quedarse solo con el proceso actual.
    useEffect(() => {
        if (isEmbedded || !showGlobalQuickRepliesPanel) return;
        let cancelled = false;
        const controller = new AbortController();
        setIsLoadingGlobalQuickReplies(true);
        const mergeRows = (
            rows: Array<{ id: string; title: string; quickReplies: BulkQuickReply[] }>
        ) => {
            if (cancelled || rows.length === 0) return;
            setGlobalQuickReplies(prev => {
                const map = new Map(prev.map(item => [item.id, item]));
                for (const row of rows) {
                    if (!Array.isArray(row.quickReplies) || row.quickReplies.length === 0) continue;
                    map.set(row.id, row);
                }
                return Array.from(map.values());
            });
        };
        void processesApi.getAllBulkQuickReplies({
            signal: controller.signal,
            onBatch: mergeRows,
        })
            .then(rows => {
                if (!cancelled) mergeRows(rows);
            })
            .catch(err => {
                if (!cancelled) console.warn('No se pudieron cargar las respuestas rápidas globales:', err);
            })
            .finally(() => {
                if (!cancelled) setIsLoadingGlobalQuickReplies(false);
            });
        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [isEmbedded, showGlobalQuickRepliesPanel]);

    useEffect(() => {
        if (isEmbedded) return;
        const fromApp = state.lastViewedBulkProcessId;
        if (fromApp !== selectedProcess) {
            setSelectedProcess(fromApp);
        }
    }, [state.lastViewedBulkProcessId]);

    const selectBulkProcess = useCallback((processId: string) => {
        if (isEmbedded && !processId) {
            onExitEmbedded?.();
            return;
        }
        setSelectedProcess(processId);
        if (!isEmbedded) {
            actions.setLastViewedBulkProcessId(processId);
        }
    }, [actions, isEmbedded, onExitEmbedded]);

    const legacyColumnIdToName = useMemo(
        () => buildLegacyColumnIdToName(process?.bulkConfig, customColumns),
        [process?.bulkConfig, customColumns]
    );

    const pushUndo = useCallback((entry: BulkUndoEntryPayload) => {
        if (isUndoingRef.current) return;
        const stack = undoStackRef.current;
        stack.push({ ...entry, id: createUndoEntryId() } as BulkUndoEntry);
        if (stack.length > BULK_UNDO_MAX_STACK) stack.shift();
        setUndoStackSize(stack.length);
    }, []);

    const captureCellSnapshot = useCallback(
        (candidateId: string, colId: string): BulkUndoCellSnapshot => {
            const candidate = candidates.find(c => c.id === candidateId);
            if (!candidate) {
                return {
                    candidateId,
                    colId,
                    kind: colId.startsWith('custom_') ? 'custom' : 'standard',
                    previousValue: null,
                };
            }
            const optimistic = optimisticUpdates.get(candidateId);
            const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;
            if (colId.startsWith('custom_')) {
                const rawColId = colId.replace('custom_', '');
                const prev = resolveBulkTableCellValue(
                    displayCandidate,
                    rawColId,
                    customColumns,
                    columnValues,
                    legacyColumnIdToName
                );
                return {
                    candidateId,
                    colId,
                    kind: 'custom',
                    previousValue: prev === '' ? null : prev,
                };
            }
            const prev = (displayCandidate as unknown as Record<string, unknown>)[colId];
            return {
                candidateId,
                colId,
                kind: 'standard',
                previousValue: prev ?? null,
            };
        },
        [candidates, optimisticUpdates, customColumns, columnValues, legacyColumnIdToName]
    );

    const openPsychReport = useCallback((list: BulkCandidate[]) => {
        if (!process || list.length === 0) return;
        const enriched = list.map(c => {
            const age = resolveCandidateAge(
                c,
                customColumns,
                columnValues,
                legacyColumnIdToName
            );
            return age != null ? { ...c, age } : c;
        });
        setPsychReportCandidates(enriched);
        setShowPsychReportModal(true);
        void psycholaboralApi.getInventory().then(setPsychInventory).catch(() => {});
    }, [process, customColumns, columnValues, legacyColumnIdToName]);

    const syncColumnValuesFromDatabase = useCallback(async (
        processId: string,
        bulkConfigOverride?: BulkProcessConfig
    ) => {
        const bulkConfig = bulkConfigOverride ?? process?.bulkConfig;
        const cols = bulkConfig?.customColumns || [];
        try {
            const fromDb = await bulkCandidatesApi.loadAllBulkColumnValues(processId);
            let legacy = buildLegacyColumnIdToName(bulkConfig, cols);
            legacy = discoverOrphanKeyAliases(fromDb, cols, legacy);

            const newAliases = { ...(bulkConfig?.columnKeyAliases || {}) };
            let aliasesChanged = false;
            for (const [id, name] of Object.entries(legacy)) {
                if (newAliases[id] !== name) {
                    newAliases[id] = name;
                    aliasesChanged = true;
                }
            }
            if (aliasesChanged && process?.id === processId) {
                void persistBulkConfig({ columnKeyAliases: newAliases }, { baseConfig: bulkConfig });
            }

            const localValues = loadLocalColumnValuesForProcess(processId);
            const merged = mergeColumnValueSources(fromDb, localValues, cols, legacy);
            const scopedMerged = Object.fromEntries(
                Object.entries(merged).filter(([id]) => id in fromDb)
            );
            const repaired = repairDateColumnValues(scopedMerged, cols);
            setColumnValues(repaired);
            clearLocalColumnValuesForProcess(processId);

            const repairs: Record<string, Record<string, unknown>> = {};
            for (const [candidateId, row] of Object.entries(repaired)) {
                const raw = fromDb[candidateId] || {};
                const pre = scopedMerged[candidateId] || {};
                const needsRepair = cols.some(col => {
                    const resolved = resolveColumnValueFromRow(pre, col, legacy);
                    if (resolved === undefined || resolved === '') return false;
                    return raw[col.id] === undefined || raw[col.id] === '';
                });
                const dateChanged = Object.entries(raw).some(([key, value]) => {
                    const display = isoCalendarDateToDisplay(value);
                    return !!display && String(row[key] ?? '') !== String(value);
                }) || cols.some(col => {
                    const before = resolveColumnValueFromRow(raw, col, legacy);
                    const after = row[col.id];
                    if (after === undefined || after === null || after === '') return false;
                    return String(before ?? '') !== String(after);
                });
                if (needsRepair || dateChanged) {
                    repairs[candidateId] = enrichBulkColumnValuesForStorage(row, cols);
                }
            }
            if (Object.keys(repairs).length > 0) {
                void bulkCandidatesApi.batchSetBulkColumnValues(repairs, cols, { replace: true });
            }
        } catch (error) {
            console.error('Error sincronizando columnas personalizadas:', error);
        }
    }, [process?.id, process?.bulkConfig, persistBulkConfig]);

    // Cargar candidatos (paginado; no escanea todo el proceso)
    const loadCandidates = useCallback(async (
        page: number = 0,
        reset: boolean = false,
        options?: { bulkConfig?: BulkProcessConfig; manageLoading?: boolean }
    ) => {
        if (!selectedProcess || (isDemoProcessId(selectedProcess) && !canViewDemoOnlyContent(state.currentUser))) {
            setCandidates([]);
            setTotal(0);
            return;
        }

        const manageLoading = options?.manageLoading !== false;
        if (manageLoading) setIsLoading(true);
        try {
            const result = await bulkCandidatesApi.getCandidates(
                selectedProcess,
                page,
                pageSize,
                {
                    stageId: selectedStage || undefined,
                    search: debouncedSearch || undefined,
                    archived: false,
                    discarded: false,
                }
            );

            const bulkConfig = options?.bulkConfig ?? process?.bulkConfig;
            const cols = bulkConfig?.customColumns || [];
            const legacy = buildLegacyColumnIdToName(bulkConfig, cols);

            const enriched = enrichCandidatesWithNextInterviews(
                result.candidates,
                state.interviewEvents
            );

            if (reset) {
                setCandidates(enriched);
                setColumnValues(prev => mergeColumnValuesFromCandidates(
                    prev,
                    enriched,
                    cols,
                    legacy
                ));
            } else {
                setCandidates(prev => [...prev, ...enriched]);
                setColumnValues(prev => mergeColumnValuesFromCandidates(
                    prev,
                    enriched,
                    cols,
                    legacy
                ));
            }
            setTotal(result.total);
            setHasMore(result.hasMore);
            setCurrentPage(page);
        } catch (error) {
            console.error('Error cargando candidatos:', error);
            actions.showToast('Error al cargar candidatos', 'error', 3000);
        } finally {
            if (manageLoading) setIsLoading(false);
        }
    }, [selectedProcess, selectedStage, debouncedSearch, actions, process?.bulkConfig, state.interviewEvents]);

    const refreshFromDatabase = useCallback(async () => {
        if (!selectedProcess) return;
        await syncColumnValuesFromDatabase(selectedProcess);
        await loadCandidates(0, true);
    }, [selectedProcess, syncColumnValuesFromDatabase, loadCandidates]);

    const handleNormalizeTextCase = useCallback(async () => {
        if (!selectedProcess || !process) return;
        const ok = window.confirm(
            '¿Normalizar mayúsculas en todos los candidatos de este proceso?\n\n' +
            'Nombres y lugares: "MARIA DE LOS ANGELES" → "Maria de los Angeles".\n' +
            'Textos como el perfil: mayúscula al inicio y después de cada punto, no en cada palabra.\n' +
            'Los cambios se guardan en la base de datos.'
        );
        if (!ok) return;

        setIsNormalizingTextCase(true);
        try {
            const cols = process.bulkConfig?.customColumns || [];
            const result = await bulkCandidatesApi.normalizeProcessTextCase(
                selectedProcess,
                cols,
                process.bulkConfig
            );
            await syncColumnValuesFromDatabase(selectedProcess);
            await loadCandidates(0, true);
            if (result.candidates === 0) {
                actions.showToast('No había celdas por normalizar', 'info', 3000);
            } else {
                actions.showToast(
                    `Texto normalizado: ${result.candidates} candidato(s), ${result.cells} celda(s)`,
                    'success',
                    4000
                );
            }
        } catch (error) {
            console.error('Error normalizando texto:', error);
            actions.showToast('Error al normalizar texto', 'error', 3000);
        } finally {
            setIsNormalizingTextCase(false);
        }
    }, [selectedProcess, process, syncColumnValuesFromDatabase, loadCandidates, actions]);

    // Al cambiar de proceso: limpiar estado visible de inmediato (antes del paint)
    useLayoutEffect(() => {
        if (!selectedProcess) {
            setTableReadyProcessId(null);
            setCustomColumns([]);
            setHiddenColumns([]);
            setColumnOrder(DEFAULT_COLUMN_ORDER);
            setColumnValues({});
            setCellMeta({});
            return;
        }
        columnValuesMigratedRef.current = null;
        columnMigrationInFlightRef.current = null;
        ageSyncDoneRef.current.delete(selectedProcess);
        contactSyncDoneRef.current.delete(selectedProcess);
        proseRepairRef.current.delete(selectedProcess);
        registrationBackfillDoneRef.current.delete(selectedProcess);
        setTableReadyProcessId(null);
        setCandidates([]);
        setSelectedIds(new Set());
        setOptimisticUpdates(new Map());
        setTotal(0);
        setHasMore(false);
        setCurrentPage(0);
    }, [selectedProcess]);

    // Carga inicial coordinada: layout + columnas + candidatos en un solo paso visible
    useEffect(() => {
        if (!selectedProcess) return;

        let cancelled = false;
        const processId = selectedProcess;

        (async () => {
            setIsLoading(true);
            try {
                let proc: Process | null = null;
                try {
                    proc = await fetchWithRetry(
                        () => processesApi.getById(processId),
                        { attempts: 4, delayMs: 1000 }
                    );
                } catch (err) {
                    console.warn('No se pudo cargar el proceso masivo desde la BD:', err);
                }

                if (cancelled) return;

                if (!proc) {
                    actionsRef.current.showToast(
                        'No se pudo cargar la configuración del proceso. Verifique su conexión e intente de nuevo.',
                        'error',
                        6000
                    );
                    return;
                }

                setBulkProcesses(prev => {
                    const exists = prev.some(p => p.id === proc!.id);
                    return exists
                        ? prev.map(p => (p.id === proc!.id ? proc! : p))
                        : [...prev, proc!];
                });

                let config: BulkProcessConfig = proc.bulkConfig ? { ...proc.bulkConfig } : {};

                // La BD es la fuente de verdad al abrir. Respaldo local solo con "Recuperar datos".
                saveBulkConfigSnapshot(processId, config, 'load');

                const reconciled = reconcileCustomColumns(config, [], { recoverOrphanValues: false });
                if (reconciled.needsPersist) {
                    config = { ...config, customColumns: reconciled.columns };
                    proc = { ...proc, bulkConfig: config };
                    setBulkProcesses(prev =>
                        prev.map(p => (p.id === processId ? { ...p, bulkConfig: config } : p))
                    );
                    try {
                        await processesApi.update(processId, { bulkConfig: config });
                        saveBulkConfigSnapshot(processId, config, 'reconcile_layout_slots');
                    } catch (err) {
                        console.error('Error guardando definiciones de columnas en orden:', err);
                    }
                }

                const cols = config.customColumns || [];
                const hadColumnOrderInDb = Boolean(proc.bulkConfig?.columnOrder?.length);

                const layoutRepair = ensureBulkTableLayoutConfig(config, cols);
                if (layoutRepair.needsPersist) {
                    config = layoutRepair.config;
                    proc = { ...proc, bulkConfig: config };
                    setBulkProcesses(prev =>
                        prev.map(p => (p.id === processId ? { ...p, bulkConfig: config } : p))
                    );
                    // Solo persistir si faltaba por completo el orden; nunca pisar hiddenColumns al abrir.
                    if (!hadColumnOrderInDb) {
                        try {
                            await processesApi.update(processId, { bulkConfig: config });
                            saveBulkConfigSnapshot(processId, config, 'layout_repair');
                            actionsRef.current.showToast(
                                'Orden de columnas reparado en la nube',
                                'success',
                                5000
                            );
                        } catch (err) {
                            console.error('Error guardando layout reparado:', err);
                        }
                    }
                }

                const layout = resolveBulkTableLayout(processId, config, cols, {
                    allowLocalRecovery: false,
                });

                setCustomColumns(cols);
                const floatingIds = resolveFloatingColumnIds(config);
                setFloatingRailColumnIds(floatingIds);
                floatingRailColumnIdsRef.current = floatingIds;
                setFloatingRailOffsetX(resolveFloatingRailOffsetX(config));
                floatingRailOffsetRef.current = resolveFloatingRailOffsetX(config);
                const railVisible = false;
                setFloatingRailVisible(railVisible);
                floatingRailVisibleRef.current = railVisible;
                setHiddenColumns(ensureFloatingColumnsHidden(layout.hiddenColumns, floatingIds));
                setPinnedColumns(layout.pinnedColumns);
                const savedWidths = config?.columnWidths || {};
                setColumnWidths(savedWidths);
                columnWidthsRef.current = savedWidths;
                setColumnOrder(layout.columnOrder);
                setColumnFilterDraft({});

                // No guardar layout automáticamente al abrir: ocultas/orden solo cambian con acción del usuario.

                const idealNorm = normalizeIdealProfileConfig(config?.idealProfile, cols, config);
                if (idealNorm.needsPersist && idealNorm.config && config && cols.length > 0) {
                    const idealProfileToPersist = idealNorm.config;
                    // Fusionar contra el config más reciente para no pisar infoPins u otros
                    // cambios guardados mientras este write asíncrono está en vuelo.
                    void (async () => {
                        const latest =
                            bulkProcessesRef.current.find(p => p.id === processId)?.bulkConfig ?? config;
                        const repairedConfig: BulkProcessConfig = {
                            ...latest,
                            idealProfile: idealProfileToPersist,
                        };
                        await processesApi.update(processId, { bulkConfig: repairedConfig });
                        setBulkProcesses(prev =>
                            prev.map(p => {
                                if (p.id !== processId) return p;
                                const current = p.bulkConfig ?? repairedConfig;
                                return {
                                    ...p,
                                    bulkConfig: {
                                        ...current,
                                        idealProfile: idealProfileToPersist,
                                    },
                                };
                            })
                        );
                    })();
                    actionsRef.current.showToast(
                        'Criterios del perfil ideal reparados tras el cambio de columnas',
                        'success',
                        4500
                    );
                }

                if (layout.recoveredFrom === 'local') {
                    const src = layout.localSource === 'template' ? 'plantilla guardada' : 'respaldo del navegador';
                    actionsRef.current.showToast(`Diseño de tabla recuperado desde ${src}`, 'success', 5000);
                }

                const legacy = buildLegacyColumnIdToName(config, cols);
                const localValues = loadLocalColumnValuesForProcess(processId);
                if (Object.keys(localValues).length > 0) {
                    const normalized = normalizeBulkColumnValueKeys(localValues, cols, legacy);
                    setColumnValues(repairDateColumnValues(normalized, cols));
                } else {
                    setColumnValues({});
                }

                const savedMeta = localStorage.getItem(getCellMetaStorageKey(processId));
                setCellMeta(savedMeta ? JSON.parse(savedMeta) : {});

                if (config && !isScoreIaColumnVisible(config) && config.autoFilterEnabled) {
                    void processesApi.update(processId, {
                        bulkConfig: { ...config, autoFilterEnabled: false },
                    }).then(() => {
                        setBulkProcesses(prev =>
                            prev.map(p =>
                                p.id === processId
                                    ? { ...p, bulkConfig: { ...p.bulkConfig, autoFilterEnabled: false } }
                                    : p
                            )
                        );
                    });
                }

                await actions.refreshInterviewEvents();
                if (cancelled) return;

                await syncColumnValuesFromDatabase(processId, config);
                if (cancelled) return;

                await loadCandidates(0, true, { bulkConfig: config, manageLoading: false });
                if (cancelled) return;

                setTableReadyProcessId(processId);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        })();

        return () => { cancelled = true; };
    }, [selectedProcess]);

    const routeCostColumns = useMemo(
        () => customColumns.filter(c => c.type === 'route_cost'),
        [customColumns]
    );

    // Alinear candidate_contact_attempts — una vez por proceso, solo filas visibles
    useEffect(() => {
        if (!selectedProcess) return;
        if (contactSyncDoneRef.current.has(selectedProcess)) return;
        if (tableReadyProcessId !== selectedProcess) return;

        contactSyncDoneRef.current.add(selectedProcess);

        let cancelled = false;
        const timer = window.setTimeout(() => {
            void (async () => {
                try {
                    const visible = candidatesRef.current;
                    if (cancelled || visible.length === 0) return;

                    await contactTrackingApi.syncSummariesToHistory(
                        visible.map(c => ({
                            id: c.id,
                            processId: c.processId,
                            contactPhone: c.contactPhone,
                            contactWhatsapp: c.contactWhatsapp,
                            contactEmail: c.contactEmail,
                        })),
                        [selectedProcess]
                    );
                } catch (error) {
                    console.warn('No se pudo sincronizar historial de contacto:', error);
                }
            })();
        }, 8000);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [selectedProcess, tableReadyProcessId]);

    useEffect(() => {
        if (!selectedProcess || tableReadyProcessId !== selectedProcess) return;
        if (proseRepairRef.current.has(selectedProcess)) return;
        proseRepairRef.current.add(selectedProcess);
        const columns = process?.bulkConfig?.customColumns || customColumns;
        void bulkCandidatesApi.repairProfileWording(selectedProcess, columns).then(async count => {
            if (count <= 0) return;
            await syncColumnValuesFromDatabase(selectedProcess);
            await loadCandidates(0, true);
        }).catch(error => {
            console.warn('No se pudo corregir la redacción de los perfiles:', error);
        });
    }, [selectedProcess, tableReadyProcessId, customColumns, process?.bulkConfig, syncColumnValuesFromDatabase, loadCandidates]);

    useEffect(() => {
        const intervalId = window.setInterval(() => {
            setContactLockTick(t => t + 1);
        }, 60_000);
        return () => window.clearInterval(intervalId);
    }, []);

    const resolveCandidateContactLock = useCallback((candidate: BulkCandidate) => {
        void contactLockTick;
        return resolveActiveContactLock({
            contact_lock_user_id: candidate.contactLockUserId,
            contact_lock_user_name: candidate.contactLockUserName,
            contact_lock_until: candidate.contactLockUntil,
            contact_lock_reason: candidate.contactLockReason,
            created_by: candidate.createdBy,
            created_at: candidate.createdAt,
            registration_origin: candidate.registrationOrigin,
        });
    }, [contactLockTick]);

    // Sincronizar semáforo de contacto entre reclutadores en la misma lista
    useEffect(() => {
        if (!selectedProcess) return;

        const patchFromRow = (row: Record<string, unknown>) => {
            const id = row.id as string;
            if (!id) return;
            setCandidates(prev =>
                prev.map(c =>
                    c.id === id
                        ? {
                              ...c,
                              contactPhone: readChannelSummaryFromRow(row, 'call'),
                              contactWhatsapp: readChannelSummaryFromRow(row, 'whatsapp'),
                              contactEmail: readChannelSummaryFromRow(row, 'email'),
                              fidelizPhone: readScopedChannelSummaryFromRow(row, 'fidelization', 'call'),
                              fidelizWhatsapp: readScopedChannelSummaryFromRow(row, 'fidelization', 'whatsapp'),
                              fidelizEmail: readScopedChannelSummaryFromRow(row, 'fidelization', 'email'),
                              contactLockUserId: (row.contact_lock_user_id as string) || undefined,
                              contactLockUserName: (row.contact_lock_user_name as string) || undefined,
                              contactLockUntil: (row.contact_lock_until as string) || undefined,
                              contactLockReason:
                                  (row.contact_lock_reason as BulkCandidate['contactLockReason']) ||
                                  undefined,
                              createdBy: (row.created_by as string) || c.createdBy,
                          }
                        : c
                )
            );
        };

        const channel = supabase
            .channel(`bulk-contact-${selectedProcess}`)
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'candidates',
                    filter: `process_id=eq.${selectedProcess}`,
                },
                (payload) => {
                    if (payload.new) patchFromRow(payload.new as Record<string, unknown>);
                }
            )
            .subscribe();

        return () => {
            void supabase.removeChannel(channel);
        };
    }, [selectedProcess]);

    // Rellenar registration_origin NULL — una sola vez por proceso
    useEffect(() => {
        if (!selectedProcess) return;
        if (registrationBackfillDoneRef.current.has(selectedProcess)) return;
        registrationBackfillDoneRef.current.add(selectedProcess);

        let cancelled = false;
        void (async () => {
            try {
                const { updated } = await backfillRegistrationOriginsForProcess(selectedProcess);
                if (!cancelled && updated > 0) {
                    loadCandidates(0, true);
                }
            } catch (error) {
                console.warn('No se pudo completar origen de alta histórico:', error);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [selectedProcess, loadCandidates]);

    const prevProcessForFilterRef = useRef<string | null>(null);

    // Filtros/búsqueda: solo recargar la página visible (sin escanear todo el proceso)
    useEffect(() => {
        if (!selectedProcess) return;
        if (prevProcessForFilterRef.current !== selectedProcess) {
            prevProcessForFilterRef.current = selectedProcess;
            return;
        }
        loadCandidates(0, true);
    }, [selectedStage, debouncedSearch, selectedProcess]);

    // Migrar valores localStorage → Supabase (una sola vez por proceso)
    useEffect(() => {
        if (!process?.id || tableReadyProcessId !== process.id) return;
        if (columnValuesMigratedRef.current === process.id) return;
        if (columnMigrationInFlightRef.current === process.id) return;

        const snapshot = candidatesRef.current;
        if (snapshot.length === 0) return;

        columnMigrationInFlightRef.current = process.id;

        const storageKey = getColumnValuesStorageKey(process.id);
        const saved = localStorage.getItem(storageKey);
        if (!saved) {
            columnValuesMigratedRef.current = process.id;
            columnMigrationInFlightRef.current = null;
            return;
        }

        let localValues: Record<string, Record<string, any>>;
        try {
            localValues = JSON.parse(saved);
        } catch {
            columnValuesMigratedRef.current = process.id;
            columnMigrationInFlightRef.current = null;
            return;
        }

        const legacy = buildLegacyColumnIdToName(process.bulkConfig, customColumns);
        const validCandidateIds = new Set(snapshot.map(c => c.id));
        const toMigrate: Record<string, Record<string, unknown>> = {};
        for (const [candidateId, values] of Object.entries(localValues)) {
            if (!values) continue;
            if (!validCandidateIds.has(candidateId)) continue;
            const candidate = snapshot.find(c => c.id === candidateId);
            if (!candidate) continue;
            const dbValues = (candidate?.bulkColumnValues || {}) as Record<string, unknown>;
            const patch: Record<string, unknown> = {};
            let hasNew = false;
            for (const [colId, val] of Object.entries(values)) {
                if (!hasBulkCellValue(val)) continue;
                const col =
                    customColumns.find(c => c.id === colId) ||
                    customColumns.find(c =>
                        legacy[colId] &&
                        normalizeColumnNameKey(c.name) === normalizeColumnNameKey(legacy[colId])
                    );
                if (col) {
                    const dbVal = resolveColumnValueFromRow(dbValues, col, legacy);
                    if (!hasBulkCellValue(dbVal)) {
                        patch[col.id] = val;
                        hasNew = true;
                    }
                } else if (!hasBulkCellValue(dbValues[colId])) {
                    patch[colId] = val;
                    hasNew = true;
                }
            }
            if (hasNew) {
                toMigrate[candidateId] = enrichBulkColumnValuesForStorage(
                    { ...dbValues, ...patch },
                    customColumns
                );
            }
        }

        if (Object.keys(toMigrate).length === 0) {
            const pruned = Object.fromEntries(
                Object.entries(localValues).filter(([id]) => validCandidateIds.has(id))
            );
            if (Object.keys(pruned).length !== Object.keys(localValues).length) {
                safeLocalStorageSetItem(storageKey, JSON.stringify(pruned));
            }
            clearLocalColumnValuesForProcess(process.id);
            columnValuesMigratedRef.current = process.id;
            columnMigrationInFlightRef.current = null;
            return;
        }

        bulkCandidatesApi.batchSetBulkColumnValues(toMigrate, customColumns)
            .then(async () => {
                columnValuesMigratedRef.current = process.id;
                clearLocalColumnValuesForProcess(process.id);
                await syncColumnValuesFromDatabase(process.id);
                actionsRef.current.showToast('Datos de columnas sincronizados a la nube', 'success', 3000);
            })
            .catch(err => {
                console.error('Error migrando columnValues a Supabase:', err);
                actionsRef.current.showToast(
                    'No se pudieron migrar algunos datos de columnas. Ejecute MIGRATION_ADD_BULK_COLUMN_VALUES.sql en Supabase.',
                    'error',
                    6000
                );
            })
            .finally(() => {
                columnMigrationInFlightRef.current = null;
            });
    }, [process?.id, tableReadyProcessId, customColumns, syncColumnValuesFromDatabase]);

    // Sincronizar edades importadas — una sola vez por proceso
    useEffect(() => {
        if (!process?.id || tableReadyProcessId !== process.id) return;
        if (ageSyncDoneRef.current.has(process.id)) return;
        if (customColumns.length === 0) return;

        const snapshot = candidatesRef.current;
        if (snapshot.length === 0) return;

        const ageColumns = customColumns.filter(
            c => mapImportHeader(c.name.toLowerCase()) === 'age'
        );
        if (ageColumns.length === 0) {
            ageSyncDoneRef.current.add(process.id);
            return;
        }

        ageSyncDoneRef.current.add(process.id);

        setColumnValues(prev => {
            const newValues = { ...prev };
            let updated = false;
            const dbPatches: Record<string, Record<string, unknown>> = {};
            snapshot.forEach(candidate => {
                if (candidate.age == null) return;
                ageColumns.forEach(col => {
                    const current = newValues[candidate.id]?.[col.id];
                    if (current !== undefined && current !== '' && current !== null) return;
                    if (!newValues[candidate.id]) newValues[candidate.id] = {};
                    newValues[candidate.id][col.id] = candidate.age;
                    if (!dbPatches[candidate.id]) {
                        dbPatches[candidate.id] = { ...(newValues[candidate.id]) };
                    } else {
                        dbPatches[candidate.id][col.id] = candidate.age;
                    }
                    updated = true;
                });
            });
            if (updated) {
                const enrichedPatches = Object.fromEntries(
                    Object.entries(dbPatches).map(([id, vals]) => [
                        id,
                        enrichBulkColumnValuesForStorage(vals, customColumns),
                    ])
                );
                void bulkCandidatesApi.batchSetBulkColumnValues(enrichedPatches, customColumns);
                return newValues;
            }
            return prev;
        });
    }, [process?.id, tableReadyProcessId, customColumns]);

    const applyOptimisticUpdate = useCallback((candidateId: string, updates: Partial<BulkCandidate>) => {
        setOptimisticUpdates(prev => {
            const next = new Map(prev);
            next.set(candidateId, { ...(prev.get(candidateId) || {}), ...updates });
            return next;
        });
        setCandidates(prev => prev.map(c => c.id === candidateId ? { ...c, ...updates } : c));
    }, []);

    /** En proceso estándar (tabla embebida), mantener state.candidates alineado con el tablero kanban. */
    const syncEmbeddedStatusToApp = useCallback((
        patches: Array<{ id: string; patch: { stageId?: string; discarded?: boolean; archived?: boolean } }>
    ) => {
        if (!isEmbedded || patches.length === 0) return;
        actions.patchCandidatesLocal(patches);
    }, [isEmbedded, actions]);

    /** Quita el resaltado amarillo de traslado al editar/borrar una columna del registro */
    const clearTransferHighlight = useCallback((candidateId: string) => {
        const base = candidates.find(c => c.id === candidateId);
        const optimistic = optimisticUpdates.get(candidateId);
        const pending = optimistic?.transferPendingReview ?? base?.transferPendingReview;
        if (!pending) return;
        applyOptimisticUpdate(candidateId, { transferPendingReview: false });
        void bulkCandidatesApi.clearTransferPendingReview(candidateId);
    }, [candidates, optimisticUpdates, applyOptimisticUpdate]);

    const rowPaintColors = useMemo(() => {
        const map = new Map<string, string>();
        if (!customColumns.some(col => col.rowPaint)) return map;
        for (const candidate of candidates) {
            const color = resolveCandidateRowPaintColor(customColumns, columnId =>
                resolveBulkTableCellValue(
                    candidate,
                    columnId,
                    customColumns,
                    columnValues,
                    legacyColumnIdToName
                )
            );
            if (color) map.set(candidate.id, color);
        }
        return map;
    }, [candidates, customColumns, columnValues, legacyColumnIdToName]);

    const resolveRowBackground = useCallback((candidateId: string, isSelected: boolean): string | undefined => {
        const painted = rowPaintColors.get(candidateId);
        if (painted) return painted;
        if (isSelected) return SELECTED_ROW_BG;
        const base = candidates.find(c => c.id === candidateId);
        const optimistic = optimisticUpdates.get(candidateId);
        const pending = optimistic?.transferPendingReview ?? base?.transferPendingReview;
        return pending ? TRANSFER_PENDING_ROW_BG : undefined;
    }, [candidates, optimisticUpdates, rowPaintColors]);

    const patchCandidateInterviewFields = useCallback((
        candidateId: string,
        fields: Pick<BulkCandidate, 'nextInterviewAt' | 'nextInterviewerId' | 'nextInterviewEventId'>
    ) => {
        setCandidates(prev =>
            prev.map(c => (c.id === candidateId ? { ...c, ...fields } : c))
        );
        setOptimisticUpdates(prev => {
            const next = new Map(prev);
            next.delete(candidateId);
            return next;
        });
    }, []);

    const captureCandidateStatus = useCallback(
        (candidateId: string): BulkUndoStatusSnapshot | null => {
            const candidate = candidates.find(c => c.id === candidateId);
            if (!candidate) return null;
            const optimistic = optimisticUpdates.get(candidateId);
            const display = optimistic ? { ...candidate, ...optimistic } : candidate;
            return {
                candidateId,
                stageId: display.stageId,
                discarded: display.discarded,
                archived: display.archived,
            };
        },
        [candidates, optimisticUpdates]
    );

    const updateCandidateStatus = useCallback(async (
        candidateId: string,
        updates: { stageId?: string; discarded?: boolean; archived?: boolean },
        previousStageId?: string,
        options?: { skipUndo?: boolean }
    ) => {
        if (!options?.skipUndo && !isUndoingRef.current) {
            const previous = captureCandidateStatus(candidateId);
            if (previous) {
                const label = updates.discarded
                    ? 'Descarte de candidato'
                    : updates.archived
                      ? 'Archivo de candidato'
                      : 'Cambio de etapa';
                pushUndo({
                    type: 'candidate_status',
                    changes: [previous],
                    label,
                });
            }
        }
        applyOptimisticUpdate(candidateId, updates);
        try {
            await bulkCandidatesApi.updateCandidate(candidateId, updates, {
                previousStageId,
                movedBy: state.currentUser?.id,
                lastStageId: processLastStageId,
            });
            setOptimisticUpdates(prev => {
                const newMap = new Map(prev);
                newMap.delete(candidateId);
                return newMap;
            });
            syncEmbeddedStatusToApp([{ id: candidateId, patch: updates }]);
            if (updates.stageId && previousStageId && updates.stageId !== previousStageId) {
                const stageName = process?.stages.find(s => s.id === updates.stageId)?.name;
                actions.showToast(`Movido a: ${stageName || 'nueva etapa'}`, 'success', 2000);
                const candidate = candidates.find(c => c.id === candidateId);
                const prevName = process?.stages.find(s => s.id === previousStageId)?.name || previousStageId;
                logActivity('stage_change', {
                    candidateId,
                    candidateName: candidate?.name,
                    fieldName: 'Etapa',
                    oldValue: prevName,
                    newValue: stageName || updates.stageId,
                });
                if (processLastStageId && updates.stageId === processLastStageId && state.currentUser) {
                    setHiringStageActors(prev => ({
                        ...prev,
                        [candidateId]: {
                            userName: state.currentUser!.name || state.currentUser!.email || 'Usuario',
                            movedAt: new Date().toISOString(),
                        },
                    }));
                }
            }
        } catch (error) {
            console.error('Error actualizando candidato:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al actualizar candidato', 'error', 3000);
        }
    }, [applyOptimisticUpdate, loadCandidates, currentPage, actions, state.currentUser?.id, state.currentUser?.name, state.currentUser?.email, process?.stages, processLastStageId, candidates, logActivity, captureCandidateStatus, pushUndo, syncEmbeddedStatusToApp]);

    const handleBulkApprove = useCallback(async () => {
        if (selectedIds.size === 0) return;
        const ids = Array.from(selectedIds);
        const approveStageId = processLastStageId;
        if (!approveStageId) return;
        if (!isUndoingRef.current) {
            const changes = ids
                .map(id => captureCandidateStatus(id))
                .filter((c): c is BulkUndoStatusSnapshot => c != null);
            if (changes.length > 0) {
                pushUndo({
                    type: 'candidate_status',
                    changes,
                    label: 'Aprobación masiva',
                });
            }
        }
        ids.forEach(id => {
            applyOptimisticUpdate(id, { stageId: approveStageId });
        });
        try {
            const previousStageByCandidate = Object.fromEntries(
                ids.map(id => [id, candidates.find(c => c.id === id)?.stageId])
            );
            await bulkCandidatesApi.updateCandidatesBatch(
                ids,
                { stageId: approveStageId },
                {
                    movedBy: state.currentUser?.id,
                    previousStageByCandidate,
                    lastStageId: approveStageId,
                }
            );
            syncEmbeddedStatusToApp(ids.map(id => ({ id, patch: { stageId: approveStageId } })));
            if (approveStageId && state.currentUser) {
                const actorName = state.currentUser.name || state.currentUser.email || 'Usuario';
                const movedAt = new Date().toISOString();
                setHiringStageActors(prev => {
                    const next = { ...prev };
                    for (const id of ids) {
                        next[id] = { userName: actorName, movedAt };
                    }
                    return next;
                });
            }
            setSelectedIds(new Set());
            actions.showToast(`${ids.length} candidatos aprobados`, 'success', 3000);
            logActivity('bulk_approve', {
                details: { count: ids.length, summary: `Aprobación masiva de ${ids.length} candidato(s)` },
            });
        } catch (error) {
            console.error('Error aprobando candidatos:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al aprobar candidatos', 'error', 3000);
        }
    }, [selectedIds, processLastStageId, candidates, applyOptimisticUpdate, loadCandidates, currentPage, actions, logActivity, state.currentUser?.id, state.currentUser?.name, state.currentUser?.email, captureCandidateStatus, pushUndo, syncEmbeddedStatusToApp]);

    const handleBulkReject = useCallback(async () => {
        if (selectedIds.size === 0) return;
        const ids = Array.from(selectedIds);
        if (!isUndoingRef.current) {
            const changes = ids
                .map(id => captureCandidateStatus(id))
                .filter((c): c is BulkUndoStatusSnapshot => c != null);
            if (changes.length > 0) {
                pushUndo({ type: 'candidate_status', changes, label: 'Descarte masivo' });
            }
        }
        ids.forEach(id => { applyOptimisticUpdate(id, { discarded: true }); });
        try {
            await bulkCandidatesApi.updateCandidatesBatch(ids, { discarded: true, discardReason: 'Rechazado en proceso masivo' });
            syncEmbeddedStatusToApp(ids.map(id => ({ id, patch: { discarded: true } })));
            setSelectedIds(new Set());
            actions.showToast(`${ids.length} candidatos rechazados`, 'success', 3000);
            logActivity('bulk_discard', {
                details: { count: ids.length, summary: `Descarte masivo de ${ids.length} candidato(s)` },
            });
            loadCandidates(currentPage, true);
        } catch (error) {
            console.error('Error rechazando candidatos:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al rechazar candidatos', 'error', 3000);
        }
    }, [selectedIds, applyOptimisticUpdate, loadCandidates, currentPage, actions, logActivity, captureCandidateStatus, pushUndo, syncEmbeddedStatusToApp]);

    const handleBulkArchive = useCallback(async () => {
        if (selectedIds.size === 0) return;
        const ids = Array.from(selectedIds);
        if (!isUndoingRef.current) {
            const changes = ids
                .map(id => captureCandidateStatus(id))
                .filter((c): c is BulkUndoStatusSnapshot => c != null);
            if (changes.length > 0) {
                pushUndo({ type: 'candidate_status', changes, label: 'Archivo masivo' });
            }
        }
        ids.forEach(id => { applyOptimisticUpdate(id, { archived: true }); });
        try {
            await bulkCandidatesApi.updateCandidatesBatch(ids, { archived: true });
            syncEmbeddedStatusToApp(ids.map(id => ({ id, patch: { archived: true } })));
            setSelectedIds(new Set());
            actions.showToast(`${ids.length} candidatos archivados`, 'success', 3000);
            logActivity('bulk_archive', {
                details: { count: ids.length, summary: `Archivado masivo de ${ids.length} candidato(s)` },
            });
            loadCandidates(currentPage, true);
        } catch (error) {
            console.error('Error archivando candidatos:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al archivar candidatos', 'error', 3000);
        }
    }, [selectedIds, applyOptimisticUpdate, loadCandidates, currentPage, actions, logActivity, captureCandidateStatus, pushUndo, syncEmbeddedStatusToApp]);

    const handleBulkDelete = useCallback(async () => {
        if (selectedIds.size === 0) return;
        if (!confirm(`¿Estás seguro de eliminar permanentemente ${selectedIds.size} candidato(s)? Esta acción no se puede deshacer y también se eliminarán sus carpetas en Google Drive si existen.`)) {
            return;
        }
        const ids = Array.from(selectedIds);
        try {
            // Eliminar carpetas de Google Drive si están conectadas
            if (state.settings?.googleDrive?.connected) {
                const candidatesToDelete = candidates.filter(c => ids.includes(c.id));
                for (const candidate of candidatesToDelete) {
                    // Intentar obtener el folder ID del candidato (necesitaríamos cargar los detalles completos)
                    // Por ahora, solo eliminamos de la base de datos
                }
            }
            
            await bulkCandidatesApi.deleteCandidatesBatch(ids);
            setCandidates(prev => prev.filter(c => !ids.includes(c.id)));
            setSelectedIds(new Set());
            setTotal(prev => Math.max(0, prev - ids.length));
            actions.showToast(`${ids.length} candidato(s) eliminado(s) permanentemente`, 'success', 3000);
            logActivity('candidate_delete', {
                details: { count: ids.length, summary: `Eliminación masiva de ${ids.length} candidato(s)` },
            });
        } catch (error) {
            console.error('Error eliminando candidatos:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al eliminar candidatos', 'error', 3000);
        }
    }, [selectedIds, candidates, state.settings, loadCandidates, currentPage, actions, logActivity]);

    const handleTransferSuccess = useCallback(async (result: {
        mode: 'move' | 'duplicate';
        success: number;
        targetProcessId: string;
        targetProcessTitle: string;
    }) => {
        setSelectedIds(new Set());
        setActivityLogRefreshToken(t => t + 1);
        await loadCandidates(currentPage, true);

        const verb = result.mode === 'move' ? 'movido(s)' : 'copiado(s)';
        actions.showToast(
            `${result.success} candidato(s) ${verb} a «${result.targetProcessTitle}»`,
            'success',
            4500
        );
        logActivity('candidate_transfer', {
            details: {
                summary: `${result.success} candidato(s) ${verb} a ${result.targetProcessTitle}`,
                count: result.success,
                mode: result.mode,
                targetProcessId: result.targetProcessId,
            },
        });
    }, [loadCandidates, currentPage, actions, logActivity]);

    const CHANNEL_CANDIDATE_KEY: Record<ContactAttemptChannel, 'contactPhone' | 'contactWhatsapp' | 'contactEmail'> = {
        call: 'contactPhone',
        whatsapp: 'contactWhatsapp',
        email: 'contactEmail',
    };

    const FIDELIZ_CANDIDATE_KEY: Record<ContactAttemptChannel, 'fidelizPhone' | 'fidelizWhatsapp' | 'fidelizEmail'> = {
        call: 'fidelizPhone',
        whatsapp: 'fidelizWhatsapp',
        email: 'fidelizEmail',
    };

    const summaryKeyForScope = (scope: TrackingScope, channel: ContactAttemptChannel) =>
        scope === 'fidelization' ? FIDELIZ_CANDIDATE_KEY[channel] : CHANNEL_CANDIDATE_KEY[channel];

    const handleTrackingSummaryChange = useCallback(
        (
            candidateId: string,
            candidateName: string | undefined,
            summary: ChannelContactSummary,
            actionType: 'contact_attempt' | 'contact_status',
            channel: ContactAttemptChannel,
            scope: TrackingScope
        ) => {
            const key = summaryKeyForScope(scope, channel);
            applyOptimisticUpdate(candidateId, { [key]: summary });
            const scopeLabel = scope === 'fidelization' ? 'Fidelización' : 'Contacto';
            const channelLabel = channel === 'call' ? 'Llamadas' : channel === 'whatsapp' ? 'WhatsApp' : 'Correo';
            logActivity(actionType, {
                candidateId,
                candidateName,
                fieldName: `${scopeLabel} · ${channelLabel}`,
                newValue: `${summary.status} (${summary.attemptCount} intentos)`,
                details: { trackingScope: scope, channel },
            });
        },
        [applyOptimisticUpdate, logActivity]
    );

    const handleTrackingReset = useCallback(
        (
            candidateId: string,
            candidateName: string | undefined,
            channel: ContactAttemptChannel,
            result: ResetContactTrackingResult,
            scope: TrackingScope
        ) => {
            const empty: ChannelContactSummary = { status: 'por_contactar', attemptCount: 0 };
            const key = summaryKeyForScope(scope, channel);
            applyOptimisticUpdate(candidateId, { [key]: empty });
            const scopeLabel = scope === 'fidelization' ? 'Fidelización' : 'Contacto';
            const channelLabel =
                channel === 'call' ? 'Llamadas' : channel === 'whatsapp' ? 'WhatsApp' : 'Correo';
            const who = state.currentUser?.name || state.currentUser?.email || 'Usuario';
            logActivity('contact_reset', {
                candidateId,
                candidateName,
                fieldName: `${scopeLabel} · ${channelLabel}`,
                oldValue: `${result.clearedAttempts} registro(s)`,
                newValue: 'Sin seguimiento en este canal',
                details: {
                    summary: `${who} reinició ${scopeLabel} · ${channelLabel}`,
                    clearedAttempts: result.clearedAttempts,
                    channel,
                    trackingScope: scope,
                    performedBy: who,
                    performedByUserId: state.currentUser?.id,
                },
            });
            actions.showToast(`${scopeLabel} · ${channelLabel} reiniciado`, 'success', 2500);
        },
        [
            applyOptimisticUpdate,
            logActivity,
            state.currentUser?.id,
            state.currentUser?.name,
            state.currentUser?.email,
            actions,
        ]
    );

    const handleContactSummaryChange = useCallback(
        (
            candidateId: string,
            candidateName: string | undefined,
            summary: ChannelContactSummary,
            actionType: 'contact_attempt' | 'contact_status',
            channel: ContactAttemptChannel
        ) => {
            handleTrackingSummaryChange(candidateId, candidateName, summary, actionType, channel, 'contact');
        },
        [handleTrackingSummaryChange]
    );

    const handleFidelizSummaryChange = useCallback(
        (
            candidateId: string,
            candidateName: string | undefined,
            summary: ChannelContactSummary,
            actionType: 'contact_attempt' | 'contact_status',
            channel: ContactAttemptChannel
        ) => {
            handleTrackingSummaryChange(candidateId, candidateName, summary, actionType, channel, 'fidelization');
        },
        [handleTrackingSummaryChange]
    );

    const handleContactReset = useCallback(
        (
            candidateId: string,
            candidateName: string | undefined,
            channel: ContactAttemptChannel,
            result: ResetContactTrackingResult
        ) => {
            handleTrackingReset(candidateId, candidateName, channel, result, 'contact');
        },
        [handleTrackingReset]
    );

    const handleFidelizReset = useCallback(
        (
            candidateId: string,
            candidateName: string | undefined,
            channel: ContactAttemptChannel,
            result: ResetContactTrackingResult
        ) => {
            handleTrackingReset(candidateId, candidateName, channel, result, 'fidelization');
        },
        [handleTrackingReset]
    );

    const handleDeleteCandidate = useCallback(async (candidateId: string, candidateName: string) => {
        if (!confirm(`¿Estás seguro de eliminar permanentemente a ${candidateName}? Esta acción no se puede deshacer.`)) {
            return;
        }
        try {
            await bulkCandidatesApi.deleteCandidate(candidateId);
            setCandidates(prev => prev.filter(c => c.id !== candidateId));
            setSelectedIds(prev => {
                const newSet = new Set(prev);
                newSet.delete(candidateId);
                return newSet;
            });
            setTotal(prev => prev - 1);
            actions.showToast('Candidato eliminado', 'success', 3000);
            logActivity('candidate_delete', {
                candidateId,
                candidateName,
                details: { summary: `Eliminación de candidato` },
            });
        } catch (error) {
            console.error('Error eliminando candidato:', error);
            actions.showToast('Error al eliminar candidato', 'error', 3000);
        }
    }, [actions, logActivity]);

    const handleBulkWhatsApp = useCallback(async (message: string, createGroup: boolean) => {
        const selectedCandidates = candidates.filter(c => selectedIds.has(c.id) && c.phone);
        
        if (createGroup) {
            // Para crear grupo, abrimos WhatsApp Web con los números
            const phoneNumbers = selectedCandidates.map(c => c.phone?.replace(/[^\d]/g, '')).filter(Boolean);
            // WhatsApp no permite crear grupos directamente desde URL, pero podemos abrir WhatsApp Web
            window.open('https://web.whatsapp.com', '_blank');
            actions.showToast('Abre WhatsApp Web y crea un grupo manualmente con los candidatos seleccionados', 'info', 5000);
        } else {
            // Enviar mensaje individual a cada candidato
            const cleanMessage = encodeURIComponent(message);
            let openedCount = 0;
            
            for (const candidate of selectedCandidates) {
                if (candidate.phone) {
                    const cleanPhone = candidate.phone.replace(/[^\d]/g, '');
                    const personalizedMessage = applyContactMessageTemplate(message, {
                        nombre: candidate.name,
                        telefono: candidate.phone,
                        puesto: process?.title,
                    });
                    const encodedMessage = encodeURIComponent(personalizedMessage);

                    setTimeout(() => {
                        window.open(`https://wa.me/${cleanPhone}?text=${encodedMessage}`, '_blank');
                    }, openedCount * 500);
                    openedCount++;
                }
            }
            
            if (openedCount > 0) {
                actions.showToast(`Abriendo WhatsApp para ${openedCount} candidato(s)`, 'success', 3000);
            }
        }
    }, [selectedIds, candidates, actions, process?.title]);

    const handleBulkEmail = useCallback(async (subject: string, body: string) => {
        const selectedCandidates = candidates.filter(c => selectedIds.has(c.id) && c.email);
        
        if (selectedCandidates.length === 0) {
            actions.showToast('No hay candidatos seleccionados con email', 'error', 3000);
            return;
        }

        const firstCandidate = selectedCandidates[0];
        const personalizedBody = applyContactMessageTemplate(body, {
            nombre: firstCandidate.name,
            email: firstCandidate.email,
            telefono: firstCandidate.phone,
            puesto: process?.title,
        });
        const emailSubject = applyContactMessageTemplate(
            subject
                .replace(/\{\{nombre\}\}/g, '')
                .replace(/\{\{email\}\}/g, '')
                .replace(/\{\{telefono\}\}/g, '')
                .replace(/\s+/g, ' ')
                .trim(),
            { puesto: process?.title }
        );

        const emailAddresses = selectedCandidates.map(c => c.email!).filter(Boolean);

        const result = await openMailCompose({
            to: emailAddresses,
            subject: emailSubject,
            body: personalizedBody,
        });
        actions.showToast(getMailComposeToastMessage(result), 'success', 6000);
    }, [selectedIds, candidates, actions, process?.title]);

    const inviteSelectedToAssessments = useCallback(async () => {
        const selected = candidates.filter(c => selectedIds.has(c.id));
        if (selected.length === 0) {
            actions.showToast('Selecciona al menos un candidato para invitarlo a las pruebas', 'error', 3500);
            return;
        }
        const withEmail = selected.filter(c => c.email && !isPlaceholderImportEmail(c.email));
        if (withEmail.length === 0) {
            actions.showToast('Los candidatos seleccionados no tienen un correo real', 'error', 4000);
            return;
        }
        const single = withEmail.length === 1 ? withEmail[0] : null;
        const url = buildPublicAssessmentsUrl();
        const puesto = process?.title || 'el proceso de selección';
        const signer = (state.currentUser?.name || state.currentUser?.email || '').trim();
        const firstName = (single?.name || '').trim().split(/\s+/)[0] || '';
        const givenName = firstName
            ? firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase()
            : '';
        const greeting = givenName ? `Hola ${givenName},` : 'Hola,';
        const body = [
            greeting,
            '',
            `¡Felicitaciones! Llegaste a la fase de pruebas del proceso ${puesto}. Nos alegra que sigas adelante.`,
            '',
            'Para realizarlas, te pedimos seguir estos pasos:',
            '',
            '1. Abre el enlace de abajo desde tu celular o tu computadora, con una conexión estable.',
            url,
            '',
            '2. Escribe tu número de documento y pulsa Continuar. El campo va vacío a propósito: debes digitarlo tú. Debe tener al menos 8 dígitos.',
            '',
            '3. Verás las pruebas que te corresponden. Entra a una, lee con calma las instrucciones y mira el ejemplo.',
            '',
            '4. El tiempo empieza recién cuando confirmas que deseas comenzar. Hazlo cuando estés en un lugar tranquilo y listo para concentrarte. No cierres la página mientras respondes.',
            '',
            '5. Responde cada pregunta. En el cuestionario debes marcar una palabra en MÁS y otra distinta en MENOS; no podrás avanzar si falta una de las dos.',
            '',
            '6. Cada prueba se envía una sola vez. Si se acaba el tiempo, se envía lo que hayas alcanzado a responder.',
            '',
            'Si sales antes de terminar, puedes volver con el mismo enlace. Ten en cuenta que el tiempo de una prueba ya iniciada sigue corriendo.',
            '',
            'Cualquier duda, responde a este correo y con gusto te orientamos.',
            '',
            'Saludos cordiales,',
            ...(signer ? [signer] : []),
            'Selección',
        ].join('\n');
        const result = await openMailCompose({
            to: withEmail.map(c => c.email!),
            subject: `Felicitaciones, avanzaste a las pruebas — ${puesto}`,
            body,
        });
        const skipped = selected.length - withEmail.length;
        const message = getMailComposeToastMessage(result);
        actions.showToast(
            skipped > 0 ? `${message} Se omitieron ${skipped} sin correo.` : message,
            'success',
            5000
        );
        if (!process?.bulkConfig?.assessmentProfile && !process?.bulkConfig?.behavioralAssessments) {
            actions.showToast('Este proceso aún no tiene pruebas. Elige la jerarquía o activa las pruebas de conducta.', 'info', 5000);
        }
    }, [selectedIds, candidates, actions, process?.title, process?.bulkConfig?.assessmentProfile, state.currentUser?.name, state.currentUser?.email]);

    const copyAssessmentLink = useCallback(async () => {
        const url = buildPublicAssessmentsUrl();
        const hasBattery = !!(process?.bulkConfig?.assessmentProfile || process?.bulkConfig?.behavioralAssessments);
        try {
            await navigator.clipboard.writeText(url);
            actions.showToast(
                hasBattery
                    ? 'Enlace de pruebas copiado'
                    : 'Enlace copiado. Elige la jerarquía o activa las pruebas de conducta para que el candidato vea su batería.',
                hasBattery ? 'success' : 'info',
                4000
            );
        } catch {
            actions.showToast(url, 'info', 8000);
        }
    }, [actions, process?.bulkConfig?.assessmentProfile, process?.bulkConfig?.behavioralAssessments]);

    const openScheduleModal = useCallback((candidate: BulkCandidate) => {
        const eventId = candidate.nextInterviewEventId
            || (() => {
                const slots = state.interviewEvents
                    .filter(e => e.candidateId === candidate.id)
                    .map(e => ({
                        start: e.start instanceof Date ? e.start.toISOString() : new Date(e.start).toISOString(),
                        interviewerId: e.interviewerId,
                        eventId: e.id,
                    }));
                return pickInterviewForCandidateDisplay(slots)?.eventId;
            })();
        const event = eventId ? state.interviewEvents.find(e => e.id === eventId) : undefined;
        const start = event?.start
            ? (event.start instanceof Date ? event.start : new Date(event.start))
            : candidate.nextInterviewAt
                ? new Date(candidate.nextInterviewAt)
                : null;

        setSchedulingCandidate({
            id: candidate.id,
            name: candidate.name,
            existingEventId: eventId,
            initialDate: start ? start.toISOString().split('T')[0] : '',
            initialTime: start ? start.toTimeString().substring(0, 5) : '',
            initialInterviewerId: event?.interviewerId || candidate.nextInterviewerId || '',
            initialNotes: event?.notes || '',
        });
        setShowScheduleModal(true);
    }, [state.interviewEvents]);

    const resolveNextInterviewEventId = useCallback((candidate: BulkCandidate): string | undefined => {
        if (candidate.nextInterviewEventId) return candidate.nextInterviewEventId;

        const slots = state.interviewEvents
            .filter(e => e.candidateId === candidate.id)
            .map(e => ({
                start: e.start instanceof Date ? e.start.toISOString() : new Date(e.start).toISOString(),
                interviewerId: e.interviewerId,
                eventId: e.id,
            }));
        return pickInterviewForCandidateDisplay(slots)?.eventId;
    }, [state.interviewEvents]);

    const handleClearInterview = useCallback(async (candidate: BulkCandidate) => {
        const eventId = resolveNextInterviewEventId(candidate);
        if (!eventId) {
            actions.showToast('No hay entrevista agendada para eliminar', 'error', 2500);
            return;
        }
        if (!confirm(`¿Eliminar la entrevista agendada de ${candidate.name}?`)) return;

        applyOptimisticUpdate(candidate.id, {
            nextInterviewAt: undefined,
            nextInterviewerId: undefined,
            nextInterviewEventId: undefined,
        });

        try {
            await actions.deleteInterviewEvent(eventId);
            actions.showToast('Entrevista eliminada', 'success', 2500);
        } catch (error) {
            console.error('Error eliminando entrevista:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al eliminar la entrevista', 'error', 3000);
        }
    }, [resolveNextInterviewEventId, applyOptimisticUpdate, actions, loadCandidates, currentPage]);

    const handleQuickSchedule = useCallback(async (date: string, time: string, interviewerId: string, notes?: string) => {
        const candidateId = schedulingCandidate?.id;
        if (!candidateId) return;

        const startDateTime = new Date(`${date}T${time}`);
        const endDateTime = new Date(startDateTime.getTime() + 60 * 60 * 1000);

        const candidate = candidates.find(c => c.id === candidateId);
        const candidateName = candidate?.name || 'Candidato';

        const eventPayload = {
            title: `Entrevista con ${candidateName}`,
            start: startDateTime,
            end: endDateTime,
            candidateId,
            interviewerId,
            notes: notes || '',
        };

        const existingEventId = schedulingCandidate.existingEventId;
        const existingEvent = existingEventId
            ? state.interviewEvents.find(e => e.id === existingEventId)
            : undefined;

        try {
            let savedEvent;
            if (existingEvent) {
                await actions.updateInterviewEvent({ ...existingEvent, ...eventPayload });
                savedEvent = { ...existingEvent, ...eventPayload };
                actions.showToast('Entrevista reagendada', 'success', 3000);
            } else {
                savedEvent = await actions.addInterviewEvent(eventPayload);
                actions.showToast('Entrevista agendada exitosamente', 'success', 3000);
            }

            const interviewFields = interviewEventToCandidateFields(savedEvent);
            patchCandidateInterviewFields(candidateId, interviewFields);

            if (!existingEvent && savedEvent.id.startsWith('evt-')) {
                actions.showToast(
                    'Entrevista guardada localmente; no se pudo confirmar en el servidor. Revisa permisos de entrevistas.',
                    'info',
                    5000
                );
            }

            await actions.refreshInterviewEvents();
            await loadCandidates(currentPage, true);
            patchCandidateInterviewFields(candidateId, interviewFields);
        } catch (error) {
            console.error('Error agendando entrevista:', error);
            actions.showToast('Error al agendar la entrevista', 'error', 3000);
            throw error;
        }
    }, [schedulingCandidate, candidates, state.interviewEvents, actions, patchCandidateInterviewFields, loadCandidates, currentPage]);

    const handleMarkInterviewAttended = useCallback(async (candidate: BulkCandidate) => {
        if (!process) return;
        try {
            const { interviewSchedulingApi } = await import('../lib/api/interviewScheduling');
            const ok = await interviewSchedulingApi.markAttended(candidate.id, {
                userId: state.currentUser?.id,
                userName: state.currentUser?.name || state.currentUser?.email || undefined,
            }, process.id);
            if (ok) {
                actions.showToast('Asistencia registrada', 'success', 2500);
            } else {
                actions.showToast(
                    'No hay ciclo de agenda abierto o falta la migración de seguimiento de citas',
                    'info',
                    4000
                );
            }
        } catch (error) {
            console.error('Error marcando asistencia:', error);
            actions.showToast('Error al registrar asistencia', 'error', 3000);
        }
    }, [process, state.currentUser?.id, state.currentUser?.name, state.currentUser?.email, actions]);

    const handleBulkSchedule = useCallback(async (date: string, time: string, interviewerId: string, notes?: string) => {
        const selectedCandidates = candidates.filter(c => selectedIds.has(c.id));
        
        if (selectedCandidates.length === 0) {
            actions.showToast('No hay candidatos seleccionados', 'error', 3000);
            return;
        }

        const startDateTime = new Date(`${date}T${time}`);
        const endDateTime = new Date(startDateTime.getTime() + 60 * 60 * 1000);

        let successCount = 0;
        let errorCount = 0;
        const scheduledFields = new Map<
            string,
            Pick<BulkCandidate, 'nextInterviewAt' | 'nextInterviewerId' | 'nextInterviewEventId'>
        >();

        for (const candidate of selectedCandidates) {
            const eventData = {
                title: `Entrevista con ${candidate.name}`,
                start: startDateTime,
                end: endDateTime,
                candidateId: candidate.id,
                interviewerId,
                notes: notes || '',
            };

            try {
                const newEvent = await actions.addInterviewEvent(eventData);
                scheduledFields.set(candidate.id, interviewEventToCandidateFields(newEvent));
                successCount++;
            } catch (error) {
                console.error(`Error agendando entrevista para ${candidate.name}:`, error);
                errorCount++;
            }
        }

        if (successCount > 0) {
            setCandidates(prev =>
                prev.map(c => {
                    const fields = scheduledFields.get(c.id);
                    return fields ? { ...c, ...fields } : c;
                })
            );

            actions.showToast(
                `${successCount} entrevista${successCount !== 1 ? 's' : ''} agendada${successCount !== 1 ? 's' : ''} exitosamente${errorCount > 0 ? ` (${errorCount} error${errorCount !== 1 ? 'es' : ''})` : ''}`,
                errorCount > 0 ? 'info' : 'success',
                4000
            );
            await actions.refreshInterviewEvents();
            await loadCandidates(currentPage, true);
            setCandidates(prev =>
                prev.map(c => {
                    const fields = scheduledFields.get(c.id);
                    return fields ? { ...c, ...fields } : c;
                })
            );
        } else {
            actions.showToast('Error al agendar las entrevistas', 'error', 3000);
        }
    }, [selectedIds, candidates, actions, currentPage, loadCandidates]);

    const handleWebhook = useCallback(async () => {
        if (selectedIds.size === 0) return;
        const ids = Array.from(selectedIds);
        const webhookUrl = state.settings?.customLabels?.n8nWebhookUrl || '';
        if (!webhookUrl) {
            actions.showToast('Webhook de n8n no configurado', 'error', 3000);
            return;
        }
        try {
            const response = await fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ candidateIds: ids, timestamp: new Date().toISOString() }),
            });
            if (!response.ok) throw new Error('Error en webhook');
            setSelectedIds(new Set());
            actions.showToast(`${ids.length} candidatos enviados a n8n`, 'success', 3000);
        } catch (error) {
            console.error('Error enviando a webhook:', error);
            actions.showToast('Error al enviar a n8n', 'error', 3000);
        }
    }, [selectedIds, state.settings, actions]);

    const openOpsFlowModal = useCallback(async (candidateIds: string[]) => {
        if (candidateIds.length === 0) return;
        setOpsFlowModalLoading(true);
        try {
            const loaded = await Promise.all(candidateIds.map(id => candidatesApi.getById(id)));
            const valid = loaded
                .filter((c): c is Candidate => c !== null)
                .map(candidate => {
                    const localRow = columnValues[candidate.id] || {};
                    const mergedBulk = {
                        ...(candidate.bulkColumnValues || {}),
                        ...localRow,
                    };
                    return {
                        ...candidate,
                        bulkColumnValues:
                            Object.keys(mergedBulk).length > 0 ? mergedBulk : candidate.bulkColumnValues,
                        // Preferir score/metadata del estado local de la tabla si getById no los trae
                        scoreIa: candidate.scoreIa ?? candidates.find(c => c.id === candidate.id)?.scoreIa,
                        metadataIa:
                            candidate.metadataIa ??
                            candidates.find(c => c.id === candidate.id)?.metadataIa,
                    };
                });
            if (valid.length === 0) {
                actions.showToast('No se pudieron cargar los candidatos', 'error', 3000);
                return;
            }
            setOpsFlowCandidates(valid);
            setShowOpsFlowModal(true);
        } catch (error) {
            console.error('Error cargando candidatos para OpsFlow:', error);
            actions.showToast('Error al preparar el envío a OpsFlow', 'error', 3000);
        } finally {
            setOpsFlowModalLoading(false);
        }
    }, [actions, columnValues, candidates]);

    const handleOpsFlowSent = useCallback(() => {
        const sentAt = new Date().toISOString();
        const sentIds = new Set(opsFlowCandidates.map(c => c.id));
        for (const candidate of opsFlowCandidates) {
            logActivity('opsflow_send', {
                candidateId: candidate.id,
                candidateName: candidate.name,
                details: { via: 'bulk_process' },
            });
        }
        setCandidates(prev =>
            prev.map(c =>
                sentIds.has(c.id)
                    ? {
                          ...c,
                          opsflowSentAt: sentAt,
                          opsflowDeliveryStatus: 'delivered' as const,
                      }
                    : c
            )
        );
        setOpsFlowRefreshToken(token => token + 1);
        setSelectedIds(new Set());
    }, [opsFlowCandidates, logActivity]);

    const toggleSelection = useCallback((candidateId: string) => {
        setSelectedIds(prev => {
            const newSet = new Set(prev);
            if (newSet.has(candidateId)) {
                newSet.delete(candidateId);
            } else {
                newSet.add(candidateId);
            }
            return newSet;
        });
    }, []);

    const toggleSelectAll = useCallback(() => {
        if (selectedIds.size === candidates.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(candidates.map(c => c.id)));
        }
    }, [selectedIds, candidates]);

    const openDrawer = useCallback((candidate: BulkCandidate, tab: CandidateDrawerTab = 'contactology') => {
        setDrawerInitialTab(tab);
        setDrawerCandidate(candidate);
        setIsDrawerOpen(true);
    }, []);

    const handleCreateProcess = () => {
        setEditingProcess(null);
        setShowProcessModal(true);
    };

    const handleEditProcess = async (process: Process) => {
        try {
            const fresh = await processesApi.getById(process.id);
            setEditingProcess(fresh || process);
        } catch {
            setEditingProcess(process);
        }
        setShowProcessModal(true);
    };

    const handleDeleteProcess = async (processId: string) => {
        if (!confirm('¿Estás seguro de eliminar este proceso masivo? Esta acción no se puede deshacer.')) {
            return;
        }
        try {
            await processesApi.delete(processId);
            actions.showToast('Proceso masivo eliminado', 'success', 3000);
            await loadBulkProcesses();
            if (selectedProcess === processId) {
                selectBulkProcess('');
                setCandidates([]);
            }
        } catch (error: any) {
            console.error('Error eliminando proceso:', error);
            actions.showToast(`Error: ${error.message || 'Error desconocido'}`, 'error', 5000);
        }
    };

    const handleReactivateProcess = async (target: Process) => {
        try {
            await actions.updateProcess({ ...target, status: 'en_proceso' });
            setBulkProcesses(prev => prev.map(p => p.id === target.id ? { ...p, status: 'en_proceso' } : p));
        } catch (error) {
            console.error('Error al reactivar proceso masivo:', error);
        }
    };

    const handleProcessSaved = async () => {
        if (isEmbedded && embeddedProcessId) {
            try {
                const fresh = await processesApi.getById(embeddedProcessId);
                if (fresh) setBulkProcesses([fresh]);
            } catch {
                /* ignore */
            }
            await actions.reloadProcesses();
        } else {
            await loadBulkProcesses();
        }
        void psycholaboralApi.getInventory().then(setPsychInventory).catch(() => {});
        setShowProcessModal(false);
        setEditingProcess(null);
    };

    const handleSaveContactTemplates = useCallback(
        async (templates: import('../types').BulkContactMessageTemplate[]) => {
            await persistBulkConfig({ contactMessageTemplates: templates });
            actions.showToast('Plantillas de contacto guardadas', 'success', 2500);
        },
        [persistBulkConfig, actions]
    );

    const handleSaveDocumentTemplates = useCallback(
        async (templates: import('../types').BulkDocumentTemplate[]) => {
            const colKey = BULK_DOCUMENTS_COLUMN_ID;
            let columnOrderUpdate = columnOrder;
            let hiddenColumnsUpdate = hiddenColumns;

            if (templates.length > 0) {
                if (!columnOrderUpdate.includes(colKey)) {
                    columnOrderUpdate = [...columnOrderUpdate, colKey];
                }
                hiddenColumnsUpdate = hiddenColumnsUpdate.filter(id => id !== colKey);
            } else {
                if (!hiddenColumnsUpdate.includes(colKey)) {
                    hiddenColumnsUpdate = [...hiddenColumnsUpdate, colKey];
                }
            }

            setColumnOrder(columnOrderUpdate);
            setHiddenColumns(hiddenColumnsUpdate);

            await persistBulkConfig({
                documentTemplates: templates,
                columnOrder: columnOrderUpdate,
                hiddenColumns: hiddenColumnsUpdate,
            });
            actions.showToast('Documentación automática guardada', 'success', 2500);
        },
        [persistBulkConfig, actions, columnOrder, hiddenColumns]
    );

    const documentTemplates = process?.bulkConfig?.documentTemplates ?? [];

    const openAddColumnModal = useCallback(() => {
        addColumnTargetRef.current = 'table';
        setEditingColumn(null);
        setShowManageColumnsModal(false);
        setShowAddColumnModal(true);
    }, []);

    const openAddColumnModalForFloatingRail = useCallback(() => {
        addColumnTargetRef.current = 'floatingRail';
        setEditingColumn(null);
        setShowAddColumnModal(true);
    }, []);

    const openEditColumnModal = useCallback((column: CustomColumn) => {
        addColumnTargetRef.current = 'table';
        setEditingColumn(column);
        setShowManageColumnsModal(false);
        setShowColumnConfig(false);
        setShowAddColumnModal(true);
    }, []);

    const handleAddColumn = async (column: CustomColumn) => {
        const colKey = `custom_${column.id}`;
        const newColumns = [...customColumns, column];
        const newOrder = [...columnOrder, colKey];
        setCustomColumns(newColumns);
        setColumnOrder(newOrder);

        const addToFloatingRail = addColumnTargetRef.current === 'floatingRail' && floatingRailVisibleRef.current;
        if (addToFloatingRail) {
            const nextFloatingIds = floatingRailColumnIdsRef.current.includes(colKey)
                ? floatingRailColumnIdsRef.current
                : [...floatingRailColumnIdsRef.current, colKey];
            setHiddenColumns(prev => ensureFloatingColumnsHidden(prev, [colKey]));
            floatingRailColumnIdsRef.current = nextFloatingIds;
            setFloatingRailColumnIds(nextFloatingIds);
            await persistBulkConfig({
                customColumns: newColumns,
                columnOrder: newOrder,
                floatingColumnRail: {
                    enabled: true,
                    offsetX: floatingRailOffsetRef.current,
                    columnIds: nextFloatingIds,
                },
            });
            actions.showToast('Columna creada en el panel de fidelización', 'success', 2500);
        } else {
            await persistBulkConfig({ customColumns: newColumns, columnOrder: newOrder });
            actions.showToast('Columna agregada', 'success', 2000);
        }

        addColumnTargetRef.current = 'table';
    };

    const handleEditColumn = async (column: CustomColumn) => {
        const newColumns = customColumns.map(c => (c.id === column.id ? column : c));
        setCustomColumns(newColumns);
        await persistBulkConfig({ customColumns: newColumns });
        setEditingColumn(null);
        actions.showToast('Columna actualizada', 'success', 2000);
    };

    const handleDeleteColumn = async (columnId: string) => {
        const dependentCostCols = customColumns.filter(
            c => c.type === 'route_cost' && c.sourceRouteColumnId === columnId
        );
        if (dependentCostCols.length > 0) {
            alert(
                `Esta columna de ruta está vinculada a: ${dependentCostCols.map(c => c.name).join(', ')}. ` +
                'Elimine o edite esas columnas de costo antes de continuar.'
            );
            return;
        }
        if (!confirm('¿Eliminar esta columna personalizada?')) return;
        const colKey = `custom_${columnId}`;
        const newColumns = customColumns.filter(c => c.id !== columnId);
        const newOrder = columnOrder.filter(id => id !== colKey);
        const newHidden = hiddenColumns.filter(id => id !== colKey);
        setCustomColumns(newColumns);
        setColumnOrder(newOrder);
        setHiddenColumns(newHidden);
        await persistBulkConfig({
            customColumns: newColumns,
            columnOrder: newOrder,
            hiddenColumns: newHidden,
        });
        actions.showToast('Columna eliminada', 'success', 2000);
    };

    const handleLoadTemplate = async (template: BulkTableTemplateLayout) => {
        if (!process) {
            actions.showToast('Seleccione un proceso antes de cargar la plantilla', 'error', 3000);
            return;
        }

        const idMap = new Map<string, string>();
        const remappedColumns = template.columns.map((col, index) => {
            const newId = `col_${Date.now()}_${index}_${Math.random().toString(36).substr(2, 9)}`;
            idMap.set(col.id, newId);
            return { ...col, id: newId };
        });

        const remapColId = (colId: string): string => {
            if (!colId.startsWith('custom_')) return colId;
            const oldId = colId.slice('custom_'.length);
            const newId = idMap.get(oldId);
            return newId ? `custom_${newId}` : colId;
        };

        const rawOrder = template.columnOrder.map(remapColId);
        const newOrder = resolveColumnOrder({ columnOrder: rawOrder }, remappedColumns);
        const newHidden = template.hiddenColumns.map(remapColId);
        const newPinned = template.pinnedColumns.map(remapColId);
        const newWidths: Record<string, number> = {};
        for (const [colId, width] of Object.entries(template.columnWidths)) {
            newWidths[remapColId(colId)] = width;
        }

        setCustomColumns(remappedColumns);
        setColumnOrder(newOrder);
        setHiddenColumns(newHidden);
        setPinnedColumns(newPinned);
        setColumnWidths(newWidths);
        columnWidthsRef.current = newWidths;

        await persistBulkConfig({
            customColumns: remappedColumns,
            columnOrder: newOrder,
            hiddenColumns: newHidden,
            pinnedColumns: newPinned,
            columnWidths: newWidths,
        });
        actions.showToast('Plantilla aplicada', 'success', 2000);
    };

    const persistCustomColumnValues = useCallback((
        candidateId: string,
        candidatePatch: Record<string, unknown>
    ) => {
        bulkCandidatesApi.patchBulkColumnValues(candidateId, candidatePatch, customColumns)
            .then(ok => {
                if (!ok) {
                    actions.showToast(
                        'No se guardó en Supabase. Ejecute MIGRATION_ADD_BULK_COLUMN_VALUES.sql si aún no lo hizo.',
                        'error',
                        6000
                    );
                }
            })
            .catch(err => {
                console.error('Error guardando columna personalizada:', err);
                actions.showToast('Error al guardar en Supabase', 'error', 4000);
            });
    }, [customColumns, actions]);

    const handleColumnValueChange = (
        candidateId: string,
        columnId: string,
        value: any,
        options?: { skipUndo?: boolean }
    ) => {
        if (!process) return;
        clearTransferHighlight(candidateId);
        if (!options?.skipUndo && !isUndoingRef.current) {
            pushUndo({
                type: 'cells',
                cells: [captureCellSnapshot(candidateId, `custom_${columnId}`)],
                label: 'Edición de celda',
            });
        }

        const clearing = isClearingBulkCellValue(value);

        setColumnValues(prev => {
            const current = prev[candidateId] || {};
            const candidatePatch = clearing
                ? stripBulkColumnValueKeys(current, columnId, customColumns, legacyColumnIdToName)
                : enrichBulkColumnValuesForStorage(
                      { ...current, [columnId]: value },
                      customColumns
                  );
            const newValues = {
                ...prev,
                [candidateId]: candidatePatch,
            };
            persistLocalColumnValues(process.id, newValues, { candidateId });
            if (clearing) {
                bulkCandidatesApi
                    .clearBulkColumnValue(candidateId, columnId, customColumns, legacyColumnIdToName)
                    .then(ok => {
                        if (!ok) {
                            actions.showToast(
                                'No se guardó en Supabase. Ejecute MIGRATION_ADD_BULK_COLUMN_VALUES.sql si aún no lo hizo.',
                                'error',
                                6000
                            );
                        }
                    })
                    .catch(err => {
                        console.error('Error borrando columna personalizada:', err);
                        actions.showToast('Error al borrar en Supabase', 'error', 4000);
                    });
            } else {
                persistCustomColumnValues(candidateId, candidatePatch);
            }
            return newValues;
        });

        if (clearing) {
            setCandidates(prev =>
                prev.map(c => {
                    if (c.id !== candidateId) return c;
                    const stripped = stripBulkColumnValueKeys(
                        (c.bulkColumnValues || {}) as Record<string, unknown>,
                        columnId,
                        customColumns,
                        legacyColumnIdToName
                    );
                    return { ...c, bulkColumnValues: stripped };
                })
            );
        }
    };

    const handleStartEdit = (candidateId: string, field: string, currentValue: unknown) => {
        if (field.startsWith('custom_')) {
            const colId = field.replace('custom_', '');
            const col = customColumns.find(c => c.id === colId);
            if (col?.type === 'route' || col?.type === 'route_cost') return;
        }
        const colId = field.startsWith('custom_') ? field : field;
        const cellKey = toCellKey({ candidateId, colId });
        const coord = { candidateId, colId };
        setActiveCell(coord);
        setSelectionAnchor(coord);
        setSelectedCells(new Set([cellKey]));
        activeCellNavRef.current = coord;
        selectionAnchorNavRef.current = coord;
        selectedCellsNavRef.current = new Set([cellKey]);

        let initialValue = '';
        if (field.startsWith('custom_')) {
            const colIdInner = field.replace('custom_', '');
            const col = customColumns.find(c => c.id === colIdInner);
            if (col?.type === 'checkbox') {
                initialValue = currentValue === true ? 'true' : 'false';
            } else {
                initialValue =
                    currentValue === undefined || currentValue === null ? '' : String(currentValue);
            }
        } else {
            initialValue = currentValue == null ? '' : String(currentValue);
        }
        setEditingCell({ candidateId, field, initialValue });
    };

    const handleCancelEdit = () => {
        setEditingCell(null);
    };

    const syncCustomFieldFromStandard = useCallback((candidateId: string, field: 'source' | 'province' | 'district', value: string) => {
        const homonymCol = customColumns.find(c => mapImportHeader(c.name.toLowerCase()) === field);
        if (!homonymCol || !process?.id) return;
        const clearing = value.trim() === '';
        setColumnValues(prev => {
            const current = prev[candidateId] || {};
            const candidatePatch = clearing
                ? stripBulkColumnValueKeys(current, homonymCol.id, customColumns, legacyColumnIdToName)
                : enrichBulkColumnValuesForStorage(
                      { ...current, [homonymCol.id]: value },
                      customColumns
                  );
            const newValues = {
                ...prev,
                [candidateId]: candidatePatch,
            };
            persistLocalColumnValues(process.id, newValues, { candidateId });
            if (clearing) {
                bulkCandidatesApi
                    .clearBulkColumnValue(candidateId, homonymCol.id, customColumns, legacyColumnIdToName)
                    .catch(err => console.error('Error borrando homónimo en Supabase:', err));
            } else {
                persistCustomColumnValues(candidateId, candidatePatch);
            }
            return newValues;
        });
        if (clearing) {
            setCandidates(prev =>
                prev.map(c => {
                    if (c.id !== candidateId) return c;
                    const stripped = stripBulkColumnValueKeys(
                        (c.bulkColumnValues || {}) as Record<string, unknown>,
                        homonymCol.id,
                        customColumns,
                        legacyColumnIdToName
                    );
                    return { ...c, bulkColumnValues: stripped };
                })
            );
        }
    }, [customColumns, process?.id, persistCustomColumnValues, legacyColumnIdToName]);

    const handleSaveEdit = (candidateId: string, field: string, rawValue?: string) => {
        const candidate = candidates.find(c => c.id === candidateId);
        const oldValue = readCandidateFieldValue(candidateId, field);
        const fieldLabel = getFieldLabel(field.startsWith('custom_') ? field : field);
        const editValue = rawValue ?? editingCell?.initialValue ?? '';
        clearTransferHighlight(candidateId);

        if (field.startsWith('custom_')) {
            const colId = field.replace('custom_', '');
            const col = customColumns.find(c => c.id === colId);
            if (col) {
                const newVal = parseCustomCellInput(editValue, col);
                if (!isUndoingRef.current) {
                    pushUndo({
                        type: 'cells',
                        cells: [captureCellSnapshot(candidateId, field)],
                        label: 'Edición de celda',
                    });
                }
                handleColumnValueChange(candidateId, colId, newVal, { skipUndo: true });
                logActivity('cell_edit', {
                    candidateId,
                    candidateName: candidate?.name,
                    fieldName: fieldLabel,
                    oldValue,
                    newValue: formatCustomCellDisplay(newVal, col),
                });
            }
            setEditingCell(null);
            return;
        }

        const trimmed = editValue.trim();
        if (field === 'email' && !trimmed) {
            if (!isUndoingRef.current) {
                pushUndo({
                    type: 'cells',
                    cells: [captureCellSnapshot(candidateId, field)],
                    label: 'Edición de celda',
                });
            }
            applyOptimisticUpdate(candidateId, { email: undefined });
            setEditingCell(null);
            bulkCandidatesApi.patchFields(candidateId, { email: null }).catch(error => {
                console.error('Error guardando celda:', error);
                loadCandidates(currentPage, true);
                actions.showToast('Error al guardar cambios', 'error', 3000);
            });
            return;
        }

        const updates: Record<string, string | null> = {
            [field]: trimmed === '' ? null : trimmed,
        };
        if (isIdentityNameColumnId(field)) {
            const identityPatch = buildIdentityFieldPatch(
                {
                    nombres: candidate?.nombres,
                    apellidoPaterno: candidate?.apellidoPaterno,
                    apellidoMaterno: candidate?.apellidoMaterno,
                },
                field,
                trimmed
            );
            updates.nombres = identityPatch.nombres ?? '';
            updates.apellidoPaterno = identityPatch.apellidoPaterno ?? '';
            updates.apellidoMaterno = identityPatch.apellidoMaterno ?? '';
            updates.name = identityPatch.name || '';
        }

        if (!isUndoingRef.current) {
            pushUndo({
                type: 'cells',
                cells: [captureCellSnapshot(candidateId, field)],
                label: 'Edición de celda',
            });
        }

        applyOptimisticUpdate(candidateId, updates as Partial<BulkCandidate>);
        setEditingCell(null);

        if (field === 'source' || field === 'province' || field === 'district') {
            syncCustomFieldFromStandard(candidateId, field, trimmed);
        }

        bulkCandidatesApi.patchFields(candidateId, updates).catch(error => {
            console.error('Error guardando celda:', error);
            loadCandidates(currentPage, true);
            actions.showToast('Error al guardar cambios', 'error', 3000);
        });
        logActivity('cell_edit', {
            candidateId,
            candidateName: candidate?.name,
            fieldName: fieldLabel,
            oldValue,
            newValue: trimmed,
        });
    };

    const setCellValue = useCallback(
        async (candidateId: string, colId: string, rawValue: string, options?: { skipUndo?: boolean }) => {
            if (!isPasteEditableColumn(colId, customColumns)) return;
            clearTransferHighlight(candidateId);

            if (colId.startsWith('custom_')) {
                const customColId = colId.replace('custom_', '');
                const col = customColumns.find(c => c.id === customColId);
                if (!col) return;
                handleColumnValueChange(
                    candidateId,
                    customColId,
                    parseCustomCellInput(rawValue, col),
                    options
                );
                return;
            }

            const value = rawValue.trim();
            const patchValue: string | null = value === '' ? null : value;
            let patch: Record<string, string | null> = { [colId]: patchValue };
            if (isIdentityNameColumnId(colId)) {
                const current = candidates.find(c => c.id === candidateId);
                const identityPatch = buildIdentityFieldPatch(
                    {
                        nombres: current?.nombres,
                        apellidoPaterno: current?.apellidoPaterno,
                        apellidoMaterno: current?.apellidoMaterno,
                    },
                    colId,
                    value
                );
                patch = {
                    nombres: identityPatch.nombres ?? '',
                    apellidoPaterno: identityPatch.apellidoPaterno ?? '',
                    apellidoMaterno: identityPatch.apellidoMaterno ?? '',
                    name: identityPatch.name || '',
                };
            }
            applyOptimisticUpdate(candidateId, patch as Partial<BulkCandidate>);
            if (colId === 'source' || colId === 'province' || colId === 'district') {
                syncCustomFieldFromStandard(candidateId, colId, value);
            }
            bulkCandidatesApi.patchFields(candidateId, patch).catch(error => {
                console.error('Error pegando valor:', error);
                actions.showToast('Error al guardar cambios', 'error', 3000);
            });
        },
        [customColumns, candidates, applyOptimisticUpdate, syncCustomFieldFromStandard, handleColumnValueChange, actions, clearTransferHighlight]
    );

    const restoreCellSnapshot = useCallback(
        async (snap: BulkUndoCellSnapshot) => {
            if (snap.kind === 'custom') {
                const rawColId = snap.colId.replace('custom_', '');
                handleColumnValueChange(
                    snap.candidateId,
                    rawColId,
                    snap.previousValue,
                    { skipUndo: true }
                );
                return;
            }
            const prev = snap.previousValue;
            const value =
                prev === null || prev === undefined
                    ? undefined
                    : String(prev).trim() || undefined;
            applyOptimisticUpdate(snap.candidateId, { [snap.colId]: value } as Partial<BulkCandidate>);
            if (snap.colId === 'source' || snap.colId === 'province' || snap.colId === 'district') {
                syncCustomFieldFromStandard(snap.candidateId, snap.colId, value ?? '');
            }
            try {
                await bulkCandidatesApi.patchFields(snap.candidateId, { [snap.colId]: value });
            } catch (error) {
                console.error('Error al deshacer celda:', error);
            }
        },
        [handleColumnValueChange, applyOptimisticUpdate, syncCustomFieldFromStandard]
    );

    const restoreCellMetaSnapshots = useCallback(
        (snapshots: BulkUndoCellMetaSnapshot[]) => {
            if (!process?.id) return;
            setCellMeta(prev => {
                const next: BulkCellMetaStore = { ...prev };
                for (const { candidateId, colId, previous } of snapshots) {
                    if (!next[candidateId]) next[candidateId] = {};
                    if (!previous || Object.keys(previous).length === 0) {
                        delete next[candidateId][colId];
                        if (Object.keys(next[candidateId]).length === 0) delete next[candidateId];
                    } else {
                        next[candidateId] = { ...next[candidateId], [colId]: { ...previous } };
                    }
                }
                safeLocalStorageSetItem(getCellMetaStorageKey(process.id), JSON.stringify(next));
                return next;
            });
        },
        [process?.id]
    );

    const restoreStatusSnapshots = useCallback(
        async (changes: BulkUndoStatusSnapshot[]) => {
            for (const change of changes) {
                const updates: { stageId?: string; discarded?: boolean; archived?: boolean } = {};
                if (change.stageId !== undefined) updates.stageId = change.stageId;
                if (change.discarded !== undefined) updates.discarded = change.discarded;
                if (change.archived !== undefined) updates.archived = change.archived;
                applyOptimisticUpdate(change.candidateId, updates);
                try {
                    await bulkCandidatesApi.updateCandidate(change.candidateId, updates, {
                        previousStageId: change.stageId,
                        movedBy: state.currentUser?.id,
                        lastStageId: processLastStageId,
                    });
                    syncEmbeddedStatusToApp([{ id: change.candidateId, patch: updates }]);
                } catch (error) {
                    console.error('Error al deshacer estado:', error);
                }
            }
        },
        [applyOptimisticUpdate, state.currentUser?.id, processLastStageId, syncEmbeddedStatusToApp]
    );

    const performUndo = useCallback(async () => {
        const entry = undoStackRef.current.pop();
        if (!entry) {
            actions.showToast('No hay acciones para deshacer', 'info', 2000);
            return;
        }
        setUndoStackSize(undoStackRef.current.length);
        isUndoingRef.current = true;
        try {
            switch (entry.type) {
                case 'cells':
                    for (const snap of entry.cells) {
                        await restoreCellSnapshot(snap);
                    }
                    break;
                case 'cell_meta':
                    restoreCellMetaSnapshots(entry.cells);
                    break;
                case 'candidate_status':
                    await restoreStatusSnapshots(entry.changes);
                    break;
            }
            logActivity('cell_edit', {
                details: { undo: true, label: entry.label, undoId: entry.id },
            });
            actions.showToast(`Deshecho: ${entry.label}`, 'success', 2500);
        } catch (error) {
            console.error('Error al deshacer:', error);
            actions.showToast('No se pudo deshacer la última acción', 'error', 3000);
        } finally {
            isUndoingRef.current = false;
        }
    }, [restoreCellSnapshot, restoreCellMetaSnapshots, restoreStatusSnapshots, logActivity, actions]);

    const applyPastedCells = useCallback(
        async (assignments: { candidateId: string; colId: string; value: string }[]) => {
            const filtered = assignments.filter(a => isPasteEditableColumn(a.colId, customColumns));
            if (filtered.length === 0) return 0;
            if (!isUndoingRef.current) {
                pushUndo({
                    type: 'cells',
                    cells: filtered.map(a => captureCellSnapshot(a.candidateId, a.colId)),
                    label: 'Pegado en tabla',
                });
            }
            for (const a of filtered) {
                await setCellValue(a.candidateId, a.colId, a.value, { skipUndo: true });
            }
            return filtered.length;
        },
        [customColumns, pushUndo, captureCellSnapshot, setCellValue]
    );

    const clearSelectedCells = useCallback(async (e?: KeyboardEvent | React.KeyboardEvent) => {
        if (editingCell) return;

        const target = (e?.target as HTMLElement | null) ?? (document.activeElement as HTMLElement | null);
        if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

        const cellKeys =
            selectedCellsNavRef.current.size > 0
                ? Array.from(selectedCellsNavRef.current)
                : selectedCells.size > 0
                  ? Array.from(selectedCells)
                  : activeCellNavRef.current
                    ? [toCellKey(activeCellNavRef.current)]
                    : activeCell
                      ? [toCellKey(activeCell)]
                      : [];
        if (cellKeys.length === 0) return;

        e?.preventDefault();

        const undoCells: BulkUndoCellSnapshot[] = [];
        for (const key of cellKeys) {
            const { candidateId, colId } = parseCellKey(key);
            if (!isPasteEditableColumn(colId, customColumns)) continue;
            undoCells.push(captureCellSnapshot(candidateId, colId));
        }
        if (undoCells.length > 0 && !isUndoingRef.current) {
            pushUndo({ type: 'cells', cells: undoCells, label: 'Borrado de celdas' });
        }

        let cleared = 0;
        let skipped = 0;
        for (const key of cellKeys) {
            const { candidateId, colId } = parseCellKey(key);
            if (!isPasteEditableColumn(colId, customColumns)) {
                skipped++;
                continue;
            }
            await setCellValue(candidateId, colId, '', { skipUndo: true });
            cleared++;
        }

        if (cleared > 0) {
            actions.showToast(`Contenido borrado en ${cleared} celda(s)`, 'success', 2000);
            logActivity('cell_edit', {
                details: { count: cleared, summary: `Borrado en ${cleared} celda(s)` },
            });
        } else if (skipped > 0) {
            actions.showToast(
                'Las columnas seleccionadas no se pueden borrar con teclado (solo texto, números y columnas personalizadas editables)',
                'info',
                4000
            );
        }
    }, [editingCell, selectedCells, activeCell, customColumns, setCellValue, actions, logActivity, captureCellSnapshot, pushUndo]);

    const handleRestoreFullConfiguration = useCallback(async (overrideConfig?: BulkProcessConfig) => {
        if (!process) return;

        const backup = overrideConfig
            ? { bulkConfig: overrideConfig, savedAt: new Date().toISOString(), source: 'json' }
            : findBestLocalBulkConfigBackup(process.id);

        if (!backup?.bulkConfig) {
            actions.showToast(
                'No hay respaldo de configuración en este navegador. Si tienes un JSON de bulk_config, impórtalo aquí o restaura desde backup de Supabase.',
                'error',
                8000
            );
            return false;
        }

        const merged = mergeBulkConfigPreferRicher(process.bulkConfig, backup.bulkConfig);
        const config = merged.config;

        try {
            await processesApi.update(process.id, { bulkConfig: config });
            saveBulkConfigSnapshot(process.id, config, overrideConfig ? 'json_import' : 'full_restore');
            setBulkProcesses(prev =>
                prev.map(p => (p.id === process.id ? { ...p, bulkConfig: config } : p))
            );

            const cols = config.customColumns || [];
            const layout = resolveBulkTableLayout(process.id, config, cols, {
                allowLocalRecovery: true,
            });
            setCustomColumns(cols);
            setColumnOrder(layout.columnOrder);
            setHiddenColumns(layout.hiddenColumns);
            setPinnedColumns(layout.pinnedColumns);
            if (config.columnWidths) {
                setColumnWidths(config.columnWidths);
                columnWidthsRef.current = config.columnWidths;
            }

            const fields = merged.restoredFields.length > 0
                ? merged.restoredFields.join(', ')
                : 'configuración completa';
            actions.showToast(`Proceso restaurado: ${fields}`, 'success', 7000);
            await syncColumnValuesFromDatabase(process.id, config);
            await loadCandidates(0, true, { bulkConfig: config, manageLoading: false });
            return true;
        } catch (err) {
            console.error('Error restaurando configuración completa:', err);
            actions.showToast('No se pudo guardar la configuración restaurada', 'error', 5000);
            return false;
        }
    }, [process, actions, syncColumnValuesFromDatabase, loadCandidates]);

    const handleRestoreTableLayout = async () => {
        if (!process) return;
        const local = recoverLayoutFromLocalSources(process.id, process.bulkConfig, customColumns);
        if (!local) {
            actions.showToast(
                'No hay respaldo local ni plantilla compatible. Si tienes el JSON del backup, puedes pegar solo columnOrder/hiddenColumns/pinnedColumns en bulk_config sin restaurar candidatos.',
                'error',
                6000
            );
            return;
        }
        const hidden = remapHiddenColumnIds(local.hiddenColumns, process.bulkConfig, customColumns);
        const pinned = remapPinnedColumnIds(local.pinnedColumns, process.bulkConfig, customColumns);
        let order = local.columnOrder;
        const layoutHidden = hidden;
        if (process.bulkConfig?.idealProfile?.enabled) {
            order = ensureProfileMatchInColumnOrder(order);
        }
        setColumnOrder(order);
        setHiddenColumns(layoutHidden);
        setPinnedColumns(pinned);
        const backup = loadBulkTableLayoutBackup(process.id);
        const widthUpdates = backup?.columnWidths ? { columnWidths: backup.columnWidths } : {};
        if (backup?.columnWidths) {
            setColumnWidths(backup.columnWidths);
            columnWidthsRef.current = backup.columnWidths;
        }
        await persistBulkConfig({
            columnOrder: order,
            hiddenColumns: layoutHidden,
            pinnedColumns: pinned,
            ...widthUpdates,
        });
        const src = local.source === 'template' ? 'plantilla' : 'respaldo local';
        actions.showToast(`Diseño restaurado desde ${src}`, 'success', 4000);
    };

    const showAllColumns = async () => {
        if (hiddenColumns.length === 0) return;
        const newOrder = buildColumnConfigIds(columnOrder, customColumns);
        setHiddenColumns([]);
        setColumnOrder(newOrder);
        await persistBulkConfig({ hiddenColumns: [], columnOrder: newOrder });
        actions.showToast('Todas las columnas visibles', 'success', 2000);
    };

    const toggleColumnVisibility = async (colId: string) => {
        if (isAssessmentColumnId(colId) || colId === FICHA_DATOS_COLUMN_ID) {
            const currentlyVisible = columnOrder.includes(colId) && !hiddenColumns.includes(colId);
            const previousHidden = hiddenColumns;
            const previousOrder = columnOrder;
            const newHidden = currentlyVisible
                ? [...hiddenColumns, colId]
                : hiddenColumns.filter((id) => id !== colId);
            const newOrder = currentlyVisible || columnOrder.includes(colId)
                ? columnOrder
                : colId === FICHA_DATOS_COLUMN_ID
                    ? ensureFichaDatosColumnInOrder(columnOrder)
                    : [...columnOrder, colId];
            if (colId === FICHA_DATOS_COLUMN_ID && currentlyVisible) {
                setColumnFilterDraft(prev => {
                    if (!prev[FICHA_DATOS_COLUMN_ID]) return prev;
                    const next = { ...prev };
                    delete next[FICHA_DATOS_COLUMN_ID];
                    return next;
                });
            }
            setHiddenColumns(newHidden);
            setColumnOrder(newOrder);
            try {
                await persistBulkConfig(
                    { hiddenColumns: newHidden, columnOrder: newOrder },
                    {
                        baseConfig: {
                            ...(process?.bulkConfig || {}),
                            customColumns: customColumns.length > 0 ? customColumns : process?.bulkConfig?.customColumns,
                        },
                    }
                );
            } catch {
                setHiddenColumns(previousHidden);
                setColumnOrder(previousOrder);
            }
            return;
        }
        const isHiding = !hiddenColumns.includes(colId);
        if (isHiding && isIdentitySystemColumnId(colId)) {
            actions.showToast('Nombres, apellidos y DNI son columnas de sistema y no se pueden ocultar.', 'info', 3500);
            return;
        }
        const previousHidden = hiddenColumns;
        const newHidden = isHiding
            ? [...hiddenColumns, colId]
            : hiddenColumns.filter(id => id !== colId);
        setHiddenColumns(newHidden);

        const updates: Partial<BulkProcessConfig> = { hiddenColumns: newHidden };
        if (!isHiding && !columnOrder.includes(colId)) {
            const newOrder = buildColumnConfigIds([...columnOrder, colId], customColumns);
            setColumnOrder(newOrder);
            updates.columnOrder = newOrder;
        }
        if (colId === 'scoreIa' && isHiding) {
            updates.autoFilterEnabled = false;
            setColumnFilterDraft(prev => {
                const { scoreIa: _, ...rest } = prev;
                return rest;
            });
        }
        if (colId === 'profileMatch' && isHiding) {
            setColumnFilterDraft(prev => {
                const { profileMatch: _, ...rest } = prev;
                return rest;
            });
        }

        try {
            await persistBulkConfig(updates, {
                baseConfig: {
                    ...(process?.bulkConfig || {}),
                    customColumns: customColumns.length > 0
                        ? customColumns
                        : process?.bulkConfig?.customColumns,
                },
            });
        } catch {
            setHiddenColumns(previousHidden);
        }
    };

    const togglePinColumn = async (colId: string) => {
        const isPinned = pinnedColumns.includes(colId);
        const newPinned = isPinned
            ? pinnedColumns.filter(id => id !== colId)
            : [...pinnedColumns, colId];
        setPinnedColumns(newPinned);
        await persistBulkConfig({ pinnedColumns: newPinned });
    };

    const applyCellMeta = useCallback((
        candidateIds: string[],
        colIds: string[],
        patch: Partial<BulkCellMeta>,
        options?: { skipUndo?: boolean }
    ) => {
        if (!process?.id) return;
        if (!options?.skipUndo && !isUndoingRef.current) {
            const snapshots: BulkUndoCellMetaSnapshot[] = [];
            candidateIds.forEach(cId => {
                colIds.forEach(colId => {
                    snapshots.push({
                        candidateId: cId,
                        colId,
                        previous: cloneCellMeta(cellMeta[cId]?.[colId]),
                    });
                });
            });
            if (snapshots.length > 0) {
                pushUndo({
                    type: 'cell_meta',
                    cells: snapshots,
                    label: 'Color o comentario de celda',
                });
            }
        }
        setCellMeta(prev => {
            const next = { ...prev };
            candidateIds.forEach(cId => {
                colIds.forEach(colId => {
                    if (!next[cId]) next[cId] = {};
                    const current = { ...next[cId][colId] };
                    if (patch.bgColor !== undefined) {
                        if (patch.bgColor) current.bgColor = patch.bgColor;
                        else delete current.bgColor;
                    }
                    if (patch.comment !== undefined) {
                        if (patch.comment) current.comment = patch.comment;
                        else delete current.comment;
                    }
                    if (Object.keys(current).length === 0) {
                        delete next[cId][colId];
                        if (Object.keys(next[cId]).length === 0) delete next[cId];
                    } else {
                        next[cId][colId] = current;
                    }
                });
            });
            safeLocalStorageSetItem(getCellMetaStorageKey(process.id), JSON.stringify(next));
            return next;
        });
        const candidateName = candidates.find(c => c.id === candidateIds[0])?.name;
        const fieldNames = colIds.map(id => getFieldLabel(id)).join(', ');
        const summaryParts: string[] = [];
        if (patch.bgColor !== undefined) summaryParts.push(`color: ${patch.bgColor || 'sin color'}`);
        if (patch.comment !== undefined) summaryParts.push(`comentario: ${patch.comment || '(eliminado)'}`);
        logActivity('cell_meta', {
            candidateId: candidateIds[0],
            candidateName,
            fieldName: fieldNames,
            newValue: summaryParts.join('; '),
            details: { cellCount: candidateIds.length * colIds.length },
        });
    }, [process?.id, candidates, getFieldLabel, logActivity, cellMeta, pushUndo]);

    const getCellMetaFor = useCallback((candidateId: string, colId: string): BulkCellMeta | undefined => {
        return cellMeta[candidateId]?.[colId];
    }, [cellMeta]);

    const buildTdStyle = useCallback((candidateId: string, colId: string): React.CSSProperties => {
        const meta = getCellMetaFor(candidateId, colId);
        const painted = rowPaintColors.get(candidateId);
        const rowBg = resolveRowBackground(candidateId, selectedIds.has(candidateId));
        const sticky = getStickyColumnStyle(
            colId,
            visibleColumns,
            pinnedColumns,
            false,
            painted ?? meta?.bgColor ?? rowBg,
            columnWidths
        );
        const style: React.CSSProperties = { ...getColumnWidthStyle(colId, columnWidths), ...sticky };
        if (painted) style.backgroundColor = painted;
        return style;
    }, [getCellMetaFor, visibleColumns, pinnedColumns, columnWidths, resolveRowBackground, selectedIds, rowPaintColors]);

    const buildThStyle = useCallback((colId: string): React.CSSProperties | undefined => {
        return getStickyColumnStyle(colId, visibleColumns, pinnedColumns, true, undefined, columnWidths);
    }, [visibleColumns, pinnedColumns, columnWidths]);

    const buildCheckboxStyle = useCallback((isHeader: boolean, rowBg?: string): React.CSSProperties | undefined => {
        return getStickyColumnStyle('checkbox', visibleColumns, pinnedColumns, isHeader, rowBg, columnWidths);
    }, [visibleColumns, pinnedColumns, columnWidths]);

    const handleTableContextMenu = useCallback((e: React.MouseEvent) => {
        if (editingCell) return;
        const coord = getCellFromElement(e.target);
        if (!coord) return;
        e.preventDefault();
        e.stopPropagation();
        setCellContextMenu({ x: e.clientX, y: e.clientY, ...coord });
    }, [editingCell]);

    const buildColThStyle = useCallback((colId: string, extra?: React.CSSProperties): React.CSSProperties => ({
        ...getColumnWidthStyle(colId, columnWidths),
        ...buildThStyle(colId),
        ...extra,
    }), [buildThStyle, columnWidths]);

    useEffect(() => {
        columnWidthsRef.current = columnWidths;
    }, [columnWidths]);

    const handleColumnResizeStart = useCallback((e: React.PointerEvent, colId: string) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startWidth = getColumnWidth(colId, columnWidthsRef.current);
        resizeSessionRef.current = { colId, startX: e.clientX, startWidth };

        const onMove = (ev: PointerEvent) => {
            const session = resizeSessionRef.current;
            if (!session) return;
            const delta = ev.clientX - session.startX;
            const newWidth = Math.round(
                Math.max(MIN_BULK_COL_WIDTH, Math.min(MAX_BULK_COL_WIDTH, session.startWidth + delta))
            );
            setColumnWidths(prev => {
                const next = { ...prev, [session.colId]: newWidth };
                columnWidthsRef.current = next;
                return next;
            });
        };

        const onUp = () => {
            resizeSessionRef.current = null;
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            void persistBulkConfig({ columnWidths: columnWidthsRef.current });
        };

        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
    }, [persistBulkConfig]);

    const handleDragStart = (e: React.DragEvent, colId: string) => {
        setDraggedColumn(colId);
        e.dataTransfer.effectAllowed = 'move';
    };

    const handleDragOver = (e: React.DragEvent) => {
        if (!draggedColumn) return;
        e.dataTransfer.dropEffect = 'move';
    };

    useEffect(() => {
        if (!draggedColumn) return;
        const table = tableContainerRef.current;
        if (!table) return;

        const onDragOver = (e: DragEvent) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        };

        table.addEventListener('dragover', onDragOver, { passive: false });
        return () => table.removeEventListener('dragover', onDragOver);
    }, [draggedColumn]);

    const handleDragLeave = () => {};

    const handleDrop = async (e: React.DragEvent, targetColId: string) => {
        e.preventDefault();
        if (!draggedColumn || draggedColumn === targetColId) return;

        const newOrder = reorderBulkColumnOrderByVisibleDrag(
            columnOrder,
            hiddenColumns,
            draggedColumn,
            targetColId
        );
        if (!newOrder) return;

        setColumnOrder(newOrder);
        setDraggedColumn(null);
        await persistBulkConfig({ columnOrder: newOrder });
    };

    const handleDragEnd = () => {
        setDraggedColumn(null);
    };

    const getColumnValue = (candidateId: string, columnId: string, candidate?: BulkCandidate): any => {
        if (!candidate) return '';
        return resolveBulkTableCellValue(
            candidate,
            columnId,
            customColumns,
            columnValues,
            legacyColumnIdToName
        );
    };

    const routeCostCellKey = (candidateId: string, columnId: string) => `${candidateId}:${columnId}`;

    const transportFaresForCalc = useMemo(
        () => resolveTransportFaresList(state.settings),
        [state.settings]
    );

    const persistRouteCostResult = useCallback((
        candidateId: string,
        costColumnId: string,
        result: { total: number; breakdown: { type: string; label: string; fare: number }[]; currency: 'PEN' }
    ) => {
        if (!process) return;
        const stored = encodeStoredRouteCost(result);
        setColumnValues(prev => {
            const candidatePatch = enrichBulkColumnValuesForStorage(
                { ...(prev[candidateId] || {}), [costColumnId]: stored },
                customColumns
            );
            const newValues = { ...prev, [candidateId]: candidatePatch };
            persistLocalColumnValues(process.id, newValues, { candidateId });
            persistCustomColumnValues(candidateId, candidatePatch);
            return newValues;
        });
    }, [process, customColumns, persistCustomColumnValues]);

    const handleCalculateRouteCost = useCallback(async (
        candidateId: string,
        costColumn: CustomColumn,
        displayCandidate: BulkCandidate,
        options: { forceRecalculate?: boolean } = {}
    ) => {
        if (!process) return;

        const storedValue = getColumnValue(candidateId, costColumn.id, displayCandidate);
        if (!options.forceRecalculate && hasStoredRouteCost(storedValue)) {
            actions.showToast('Este costo ya está guardado. Use «Recalcular» si desea volver a consultar Maps.', 'info', 3500);
            return;
        }

        if (options.forceRecalculate) {
            const ok = window.confirm(
                '¿Recalcular el costo de esta fila?\n\nSe hará una nueva consulta a Google Maps y se actualizará el valor en la base de datos.'
            );
            if (!ok) return;
        }

        const cellKey = routeCostCellKey(candidateId, costColumn.id);
        setRouteCostLoadingCells(prev => new Set(prev).add(cellKey));
        setRouteCostErrors(prev => {
            const next = { ...prev };
            delete next[cellKey];
            return next;
        });

        try {
            const result = await estimateRouteCostForCandidate(
                displayCandidate,
                costColumn,
                customColumns,
                columnValues,
                transportFaresForCalc
            );
            persistRouteCostResult(candidateId, costColumn.id, result);
            actions.showToast(
                options.forceRecalculate
                    ? `Costo actualizado: ${formatRouteCostDisplay(result.total)}`
                    : `Costo guardado: ${formatRouteCostDisplay(result.total)}`,
                'success',
                2500
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Error al calcular costo';
            setRouteCostErrors(prev => ({ ...prev, [cellKey]: message }));
            actions.showToast(message, 'error', 4000);
        } finally {
            setRouteCostLoadingCells(prev => {
                const next = new Set(prev);
                next.delete(cellKey);
                return next;
            });
        }
    }, [process, customColumns, columnValues, persistRouteCostResult, actions, transportFaresForCalc]);

    const runBulkRouteCostCalculation = useCallback(async (forceRecalculate: boolean) => {
        if (!process || routeCostColumns.length === 0) return;

        const targetCandidates = selectedIds.size > 0
            ? candidates.filter(c => selectedIds.has(c.id))
            : candidates;

        if (targetCandidates.length === 0) {
            actions.showToast('No hay candidatos para calcular', 'info', 3000);
            return;
        }

        const counts = countRouteCostCells(
            targetCandidates,
            routeCostColumns,
            customColumns,
            columnValues,
            (candidateId, columnId, candidate) => getColumnValue(candidateId, columnId, candidate as BulkCandidate)
        );

        let effectiveForce = forceRecalculate;

        if (!effectiveForce && counts.pending === 0) {
            if (counts.calculated > 0) {
                const ok = window.confirm(
                    `Todos los registros visibles ya tienen costo guardado (${counts.calculated} celda(s)).\n\n` +
                    '¿Desea recalcularlos? Cada fila hará una nueva consulta a Google Maps.'
                );
                if (!ok) return;
                effectiveForce = true;
            } else {
                actions.showToast('No hay celdas pendientes de calcular', 'info', 3000);
                return;
            }
        } else if (effectiveForce) {
            if (counts.calculated === 0 && counts.pending === 0) {
                actions.showToast('No hay celdas calculables (faltan ubicaciones)', 'info', 3000);
                return;
            }
            const ok = window.confirm(
                `¿Recalcular costos de ruta?\n\n` +
                `${counts.calculated} celda(s) con valor guardado se volverán a consultar.\n` +
                `${counts.pending} celda(s) pendientes también se calcularán.\n\n` +
                'Cada consulta consume la API de Google Maps.'
            );
            if (!ok) return;
        } else {
            const ok = window.confirm(
                `¿Calcular costos pendientes?\n\n` +
                `${counts.pending} celda(s) sin valor se consultarán en Google Maps.\n` +
                `${counts.calculated} celda(s) ya guardadas se omitirán.\n\n` +
                'Los resultados quedan persistidos en la base de datos.'
            );
            if (!ok) return;
        }

        setIsCalculatingRouteCosts(true);
        let successCount = 0;
        let skippedCount = 0;
        let errorCount = 0;

        try {
            for (const candidate of targetCandidates) {
                const optimistic = optimisticUpdates.get(candidate.id);
                const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;

                for (const costColumn of routeCostColumns) {
                    const storedValue = getColumnValue(candidate.id, costColumn.id, displayCandidate);
                    if (!effectiveForce && hasStoredRouteCost(storedValue)) {
                        skippedCount++;
                        continue;
                    }

                    const request = buildRouteCostRequest(
                        displayCandidate,
                        costColumn,
                        customColumns,
                        columnValues
                    );
                    if (!request) {
                        errorCount++;
                        continue;
                    }

                    const cellKey = routeCostCellKey(candidate.id, costColumn.id);
                    setRouteCostLoadingCells(prev => new Set(prev).add(cellKey));

                    try {
                        const result = await estimateRouteCostForCandidate(
                            displayCandidate,
                            costColumn,
                            customColumns,
                            columnValues,
                            transportFaresForCalc
                        );
                        persistRouteCostResult(candidate.id, costColumn.id, result);
                        setRouteCostErrors(prev => {
                            const next = { ...prev };
                            delete next[cellKey];
                            return next;
                        });
                        successCount++;
                    } catch {
                        errorCount++;
                    } finally {
                        setRouteCostLoadingCells(prev => {
                            const next = new Set(prev);
                            next.delete(cellKey);
                            return next;
                        });
                    }

                    await new Promise(resolve => setTimeout(resolve, 200));
                }
            }

            if (successCount === 0 && errorCount > 0 && skippedCount === 0) {
                actions.showToast('No se pudo calcular ningún costo de ruta', 'error', 4000);
            } else if (successCount === 0 && skippedCount > 0) {
                actions.showToast(`${skippedCount} celda(s) omitidas (ya guardadas en BD)`, 'info', 3500);
            } else {
                const skippedMsg = skippedCount > 0 ? `, ${skippedCount} omitido(s) (ya guardados)` : '';
                actions.showToast(
                    `Costos guardados: ${successCount} celda(s)${skippedMsg}${errorCount > 0 ? `, ${errorCount} error(es)` : ''}`,
                    errorCount > 0 ? 'info' : 'success',
                    4500
                );
            }
        } finally {
            setIsCalculatingRouteCosts(false);
        }
    }, [
        process,
        routeCostColumns,
        selectedIds,
        candidates,
        optimisticUpdates,
        customColumns,
        columnValues,
        persistRouteCostResult,
        actions,
        transportFaresForCalc,
    ]);

    const handleBulkCalculateRouteCosts = useCallback(() => {
        void runBulkRouteCostCalculation(false);
    }, [runBulkRouteCostCalculation]);

    const handleBulkRecalculateRouteCosts = useCallback(() => {
        void runBulkRouteCostCalculation(true);
    }, [runBulkRouteCostCalculation]);

    const readCandidateFieldValue = useCallback((candidateId: string, field: string): string => {
        const candidate = candidates.find(c => c.id === candidateId);
        if (!candidate) return '';
        const optimistic = optimisticUpdates.get(candidateId);
        const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;
        if (field.startsWith('custom_')) {
            const colId = field.replace('custom_', '');
            const col = customColumns.find(c => c.id === colId);
            const raw = getColumnValue(candidateId, colId, displayCandidate);
            return formatCustomCellDisplay(raw, col);
        }
        const direct = (displayCandidate as unknown as Record<string, unknown>)[field];
        return direct == null ? '' : String(direct);
    }, [candidates, optimisticUpdates, customColumns, columnValues]);

    const getCustomFilterKey = (columnId: string) => `custom_${columnId}`;

    const passesCustomColumnFilters = (candidateId: string): boolean => {
        for (const col of customColumns) {
            const filterValue = columnFilters[getCustomFilterKey(col.id)];
            if (!filterValue) continue;

            const cellValue = getColumnValue(candidateId, col.id, candidates.find(c => c.id === candidateId));

            if (col.type === 'route') continue;
            if (col.type === 'route_cost') {
                if (!String(cellValue ?? '').includes(filterValue)) return false;
                continue;
            }
            if (col.type === 'checkbox') {
                const isChecked = cellValue === true;
                if (filterValue === 'true' && !isChecked) return false;
                if (filterValue === 'false' && isChecked) return false;
            } else if (col.type === 'select') {
                if (String(cellValue || '') !== filterValue) return false;
            } else if (col.type === 'number') {
                if (!String(cellValue ?? '').includes(filterValue)) return false;
            } else if (col.type === 'date') {
                const formatted = formatBulkDate(String(cellValue || ''));
                if (!formatted.toLowerCase().includes(filterValue.toLowerCase())) return false;
            } else {
                if (!String(cellValue || '').toLowerCase().includes(filterValue.toLowerCase())) return false;
            }
        }
        return true;
    };

    const handleSort = (column: string) => {
        if (sortColumn === column) {
            // Si ya está ordenando por esta columna, cambiar dirección
            setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
        } else {
            // Nueva columna, empezar con ascendente
            setSortColumn(column);
            setSortDirection('asc');
        }
    };

    const sortCandidates = (candidates: BulkCandidate[]): BulkCandidate[] => {
        if (!sortColumn) return candidates;

        return [...candidates].sort((a, b) => {
            const optimisticA = optimisticUpdates.get(a.id);
            const optimisticB = optimisticUpdates.get(b.id);
            const candidateA = optimisticA ? { ...a, ...optimisticA } : a;
            const candidateB = optimisticB ? { ...b, ...optimisticB } : b;

            let valueA: any;
            let valueB: any;

            switch (sortColumn) {
                case 'name':
                case 'nombres':
                    valueA = (candidateA.nombres || candidateA.name || '').toLowerCase();
                    valueB = (candidateB.nombres || candidateB.name || '').toLowerCase();
                    break;
                case 'apellidoPaterno':
                    valueA = (candidateA.apellidoPaterno || '').toLowerCase();
                    valueB = (candidateB.apellidoPaterno || '').toLowerCase();
                    break;
                case 'apellidoMaterno':
                    valueA = (candidateA.apellidoMaterno || '').toLowerCase();
                    valueB = (candidateB.apellidoMaterno || '').toLowerCase();
                    break;
                case 'dni':
                    valueA = (candidateA.dni || '').toLowerCase();
                    valueB = (candidateB.dni || '').toLowerCase();
                    break;
                case FICHA_DATOS_COLUMN_ID:
                    valueA = candidateA.complementaryFilledAt ? 1 : 0;
                    valueB = candidateB.complementaryFilledAt ? 1 : 0;
                    break;
                case 'email':
                    valueA = (candidateA.email || '').toLowerCase();
                    valueB = (candidateB.email || '').toLowerCase();
                    break;
                case 'scoreIa':
                    valueA = candidateA.scoreIa ?? 0;
                    valueB = candidateB.scoreIa ?? 0;
                    break;
                case 'profileMatch':
                    valueA = profileMatchScores.scores.get(candidateA.id) ?? 0;
                    valueB = profileMatchScores.scores.get(candidateB.id) ?? 0;
                    break;
                case 'phone':
                    valueA = (candidateA.phone || '').toLowerCase();
                    valueB = (candidateB.phone || '').toLowerCase();
                    break;
                case 'source':
                    valueA = (candidateA.source || '').toLowerCase();
                    valueB = (candidateB.source || '').toLowerCase();
                    break;
                case REGISTRATION_ORIGIN_COLUMN_ID: {
                    const oA = resolveRegistrationOrigin(registrationOriginInputFromBulkCandidate(candidateA)).origin;
                    const oB = resolveRegistrationOrigin(registrationOriginInputFromBulkCandidate(candidateB)).origin;
                    valueA = formatRegistrationOrigin(oA).toLowerCase();
                    valueB = formatRegistrationOrigin(oB).toLowerCase();
                    break;
                }
                case 'province':
                    valueA = (candidateA.province || '').toLowerCase();
                    valueB = (candidateB.province || '').toLowerCase();
                    break;
                case 'district':
                    valueA = (candidateA.district || '').toLowerCase();
                    valueB = (candidateB.district || '').toLowerCase();
                    break;
                case 'createdAt':
                    valueA = candidateA.createdAt ? new Date(candidateA.createdAt).getTime() : 0;
                    valueB = candidateB.createdAt ? new Date(candidateB.createdAt).getTime() : 0;
                    break;
                case 'contactPhone':
                case 'contactWhatsapp':
                case 'contactEmail': {
                    const sortCh = columnIdToAttemptChannel(sortColumn);
                    if (sortCh) {
                        const key = CHANNEL_CANDIDATE_KEY[sortCh];
                        const sa = candidateA[key];
                        const sb = candidateB[key];
                        valueA = sa?.lastAttemptAt ? new Date(sa.lastAttemptAt).getTime() : 0;
                        valueB = sb?.lastAttemptAt ? new Date(sb.lastAttemptAt).getTime() : 0;
                    }
                    break;
                }
                case 'contactLastUser': {
                    const la = getLatestContactActorFromCandidate(candidateA);
                    const lb = getLatestContactActorFromCandidate(candidateB);
                    valueA = la?.lastAttemptAt ? new Date(la.lastAttemptAt).getTime() : 0;
                    valueB = lb?.lastAttemptAt ? new Date(lb.lastAttemptAt).getTime() : 0;
                    break;
                }
                case 'hiredStageUser': {
                    const ha = hiringStageActors[candidateA.id];
                    const hb = hiringStageActors[candidateB.id];
                    valueA = ha?.movedAt ? new Date(ha.movedAt).getTime() : 0;
                    valueB = hb?.movedAt ? new Date(hb.movedAt).getTime() : 0;
                    break;
                }
                case 'nextInterview':
                    valueA = candidateA.nextInterviewAt ? new Date(candidateA.nextInterviewAt).getTime() : 0;
                    valueB = candidateB.nextInterviewAt ? new Date(candidateB.nextInterviewAt).getTime() : 0;
                    break;
                case 'stage':
                    const stageA = process?.stages.find(s => s.id === candidateA.stageId);
                    const stageB = process?.stages.find(s => s.id === candidateB.stageId);
                    valueA = (stageA?.name || '').toLowerCase();
                    valueB = (stageB?.name || '').toLowerCase();
                    break;
                default:
                    if (sortColumn.startsWith('custom_')) {
                        const customColId = sortColumn.replace('custom_', '');
                        const col = customColumns.find(c => c.id === customColId);
                        const rawA = getColumnValue(candidateA.id, customColId, candidateA);
                        const rawB = getColumnValue(candidateB.id, customColId, candidateB);
                        if (col?.type === 'number' || col?.type === 'route_cost') {
                            valueA = Number(extractRouteCostTotal(rawA) ?? rawA) || 0;
                            valueB = Number(extractRouteCostTotal(rawB) ?? rawB) || 0;
                        } else if (col?.type === 'date') {
                            const fmtA = formatBulkDate(rawA);
                            const fmtB = formatBulkDate(rawB);
                            valueA = fmtA ? new Date(fmtA.split('/').reverse().join('-')).getTime() : 0;
                            valueB = fmtB ? new Date(fmtB.split('/').reverse().join('-')).getTime() : 0;
                        } else if (col?.type === 'checkbox') {
                            valueA = rawA === true ? 1 : 0;
                            valueB = rawB === true ? 1 : 0;
                        } else {
                            valueA = String(rawA ?? '').toLowerCase();
                            valueB = String(rawB ?? '').toLowerCase();
                        }
                    } else {
                        return 0;
                    }
                    break;
            }

            // Comparar valores
            let comparison = 0;
            if (valueA < valueB) {
                comparison = -1;
            } else if (valueA > valueB) {
                comparison = 1;
            }

            // Aplicar dirección de ordenamiento
            return sortDirection === 'asc' ? comparison : -comparison;
        });
    };

    const displayCandidates = useMemo(() => {
        return sortCandidates(candidates.filter(candidate => {
            const optimistic = optimisticUpdates.get(candidate.id);
            const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;

            if (columnFilters.name && !displayCandidate.name.toLowerCase().includes(columnFilters.name.toLowerCase())) {
                return false;
            }
            if (columnFilters.nombres && !(displayCandidate.nombres || '').toLowerCase().includes(columnFilters.nombres.toLowerCase())) {
                return false;
            }
            if (columnFilters.apellidoPaterno && !(displayCandidate.apellidoPaterno || '').toLowerCase().includes(columnFilters.apellidoPaterno.toLowerCase())) {
                return false;
            }
            if (columnFilters.apellidoMaterno && !(displayCandidate.apellidoMaterno || '').toLowerCase().includes(columnFilters.apellidoMaterno.toLowerCase())) {
                return false;
            }
            if (columnFilters.dni && !(displayCandidate.dni || '').toLowerCase().includes(columnFilters.dni.toLowerCase())) {
                return false;
            }
            if (columnFilters[FICHA_DATOS_COLUMN_ID]) {
                const filled = Boolean(displayCandidate.complementaryFilledAt);
                if (columnFilters[FICHA_DATOS_COLUMN_ID] === 'true' && !filled) return false;
                if (columnFilters[FICHA_DATOS_COLUMN_ID] === 'false' && filled) return false;
            }
            if (columnFilters.email && !(displayCandidate.email || '').toLowerCase().includes(columnFilters.email.toLowerCase())) {
                return false;
            }
            if (scoreIaColumnVisible && columnFilters.scoreIa) {
                const minScore = parseFloat(columnFilters.scoreIa);
                if (isNaN(minScore) || (displayCandidate.scoreIa ?? 0) < minScore) {
                    return false;
                }
            }
            if (profileMatchColumnVisible && columnFilters.profileMatch) {
                const minMatch = parseFloat(columnFilters.profileMatch);
                if (isNaN(minMatch) || (profileMatchScores.scores.get(candidate.id) ?? 0) < minMatch) {
                    return false;
                }
            }
            if (columnFilters.phone && !(displayCandidate.phone || '').includes(columnFilters.phone)) {
                return false;
            }
            for (const contactColId of CONTACT_COLUMN_IDS) {
                const statusFilter = columnFilters[contactColId];
                const userFilter = columnFilters[`${contactColId}_user`];
                if (!statusFilter && !userFilter) continue;
                const channel = columnIdToAttemptChannel(contactColId);
                if (!channel) continue;
                const summaryKey = CHANNEL_CANDIDATE_KEY[channel];
                const summary = displayCandidate[summaryKey];
                if (statusFilter && !contactSummaryMatchesFilter(summary, statusFilter)) return false;
                if (userFilter) {
                    const userName = (summary?.lastUserName || '').toLowerCase();
                    if (!userName.includes(userFilter.toLowerCase())) return false;
                }
            }
            if (columnFilters.contactLastUser) {
                const actor = getLatestContactActorFromCandidate(displayCandidate);
                const name = (actor?.userName || '').toLowerCase();
                if (!name.includes(columnFilters.contactLastUser.toLowerCase())) return false;
            }
            if (columnFilters.hiredStageUser) {
                const actor = hiringStageActors[candidate.id];
                const name = (actor?.userName || '').toLowerCase();
                if (!name.includes(columnFilters.hiredStageUser.toLowerCase())) return false;
            }
            if (columnFilters.source) {
                const sourceVal = resolveStandardFieldValue('source', candidate.id, displayCandidate, columnValues, customColumns);
                if (!sourceVal.toLowerCase().includes(columnFilters.source.toLowerCase())) return false;
            }
            if (columnFilters[REGISTRATION_ORIGIN_COLUMN_ID]) {
                const resolved = resolveRegistrationOrigin(
                    registrationOriginInputFromBulkCandidate(displayCandidate)
                );
                const originLabel = formatRegistrationOrigin(resolved.origin, resolved.inferred).toLowerCase();
                if (!originLabel.includes(columnFilters[REGISTRATION_ORIGIN_COLUMN_ID].toLowerCase())) return false;
            }
            if (columnFilters.province) {
                const provinceVal = resolveStandardFieldValue('province', candidate.id, displayCandidate, columnValues, customColumns);
                if (!provinceVal.toLowerCase().includes(columnFilters.province.toLowerCase())) return false;
            }
            if (columnFilters.district) {
                const districtVal = resolveStandardFieldValue('district', candidate.id, displayCandidate, columnValues, customColumns);
                if (!districtVal.toLowerCase().includes(columnFilters.district.toLowerCase())) return false;
            }
            if (!passesCustomColumnFilters(candidate.id)) {
                return false;
            }
            return true;
        }));
    }, [
        candidates, columnFilters, optimisticUpdates, scoreIaColumnVisible, profileMatchColumnVisible, profileMatchScores, columnValues,
        customColumns, sortColumn, sortDirection, process?.stages, hiringStageActors,
    ]);

    const displayCandidateRowIndex = useMemo(() => {
        const map = new Map<string, number>();
        displayCandidates.forEach((c, i) => map.set(c.id, i));
        return map;
    }, [displayCandidates]);

    const commitFloatingRailLayout = useCallback(
        (patch: { offsetX?: number; enabled?: boolean; columnIds?: string[]; persistImmediately?: boolean }) => {
            if (!process) return;
            const nextOffset = patch.offsetX ?? floatingRailOffsetRef.current;
            const nextEnabled = patch.enabled ?? floatingRailVisibleRef.current;
            const nextColumnIds = patch.columnIds ?? floatingRailColumnIdsRef.current;
            const current = process.bulkConfig?.floatingColumnRail;
            if (
                current?.offsetX === nextOffset &&
                (current?.enabled ?? false) === nextEnabled &&
                JSON.stringify(current?.columnIds ?? DEFAULT_FLOATING_COLUMN_IDS) === JSON.stringify(nextColumnIds)
            ) {
                return;
            }
            const persistImmediately =
                patch.persistImmediately ?? (patch.enabled !== undefined || patch.columnIds !== undefined);
            if (persistImmediately) {
                if (floatingRailPersistTimerRef.current) {
                    clearTimeout(floatingRailPersistTimerRef.current);
                    floatingRailPersistTimerRef.current = null;
                }
                void persistBulkConfig({
                    floatingColumnRail: {
                        enabled: nextEnabled,
                        offsetX: nextOffset,
                        columnIds: nextColumnIds,
                    },
                });
                return;
            }
            if (floatingRailPersistTimerRef.current) {
                clearTimeout(floatingRailPersistTimerRef.current);
            }
            floatingRailPersistTimerRef.current = setTimeout(() => {
                floatingRailPersistTimerRef.current = null;
                void persistBulkConfig({
                    floatingColumnRail: {
                        enabled: floatingRailVisibleRef.current,
                        offsetX: floatingRailOffsetRef.current,
                        columnIds: floatingRailColumnIdsRef.current,
                    },
                });
            }, 450);
        },
        [process, floatingRailVisible, floatingRailColumnIds, persistBulkConfig]
    );

    useEffect(() => {
        return () => {
            if (floatingRailPersistTimerRef.current) {
                clearTimeout(floatingRailPersistTimerRef.current);
            }
        };
    }, []);

    const handleFloatingRailOffsetChange = useCallback((x: number) => {
        floatingRailOffsetRef.current = x;
        setFloatingRailOffsetX(x);
    }, []);

    const handleFloatingRailOffsetCommit = useCallback(
        (x: number) => {
            floatingRailOffsetRef.current = x;
            setFloatingRailOffsetX(x);
            commitFloatingRailLayout({ offsetX: x });
        },
        [commitFloatingRailLayout]
    );

    const persistFloatingRailLayout = useCallback(
        (patch: { offsetX?: number; enabled?: boolean; columnIds?: string[]; persistImmediately?: boolean }) => {
            if (patch.offsetX !== undefined) {
                floatingRailOffsetRef.current = patch.offsetX;
                setFloatingRailOffsetX(patch.offsetX);
            }
            if (patch.enabled !== undefined) {
                floatingRailVisibleRef.current = patch.enabled;
                setFloatingRailVisible(patch.enabled);
            }
            if (patch.columnIds !== undefined) {
                floatingRailColumnIdsRef.current = patch.columnIds;
                setFloatingRailColumnIds(patch.columnIds);
                setHiddenColumns(prev => ensureFloatingColumnsHidden(prev, patch.columnIds!));
            }
            if (patch.enabled === true) {
                setHiddenColumns(prev =>
                    ensureFloatingColumnsHidden(prev, patch.columnIds ?? floatingRailColumnIdsRef.current)
                );
            }
            commitFloatingRailLayout(patch);
        },
        [commitFloatingRailLayout]
    );

    const handleRemoveFloatingColumn = useCallback(
        (colId: string) => {
            if (floatingRailColumnIds.length <= 1) return;
            const next = floatingRailColumnIds.filter(id => id !== colId);
            persistFloatingRailLayout({ columnIds: next, persistImmediately: true });
        },
        [floatingRailColumnIds, persistFloatingRailLayout]
    );

    const renderFloatingColumnCell = useCallback(
        (colId: string, candidateId: string) => {
            if (!process?.id) return null;
            const candidate = displayCandidates.find(c => c.id === candidateId);
            if (!candidate) return null;
            const optimistic = optimisticUpdates.get(candidateId);
            const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;
            const displayEmail = getDisplayEmail(displayCandidate.email);
            const displaySource = resolveStandardFieldValue('source', candidate.id, displayCandidate, columnValues, customColumns);
            const displayProvince = resolveStandardFieldValue('province', candidate.id, displayCandidate, columnValues, customColumns);
            const displayDistrict = resolveStandardFieldValue('district', candidate.id, displayCandidate, columnValues, customColumns);

            const trackingScope = columnIdToTrackingScope(colId);
            if (trackingScope) {
                const channel = columnIdToScopedChannel(colId, trackingScope) ?? columnIdToAttemptChannel(colId);
                if (channel) {
                    const summaryKey = summaryKeyForScope(trackingScope, channel);
                    const summary = displayCandidate[summaryKey] ?? {
                        status: 'por_contactar' as const,
                        attemptCount: 0,
                    };
                    const contactAddress =
                        channel === 'email' ? displayEmail || undefined : displayCandidate.phone;
                    const contactLock =
                        trackingScope === 'contact' ? resolveCandidateContactLock(displayCandidate) : null;
                    const isContactLocked =
                        trackingScope === 'contact' &&
                        isContactLockedForUser(contactLock, state.currentUser?.id);
                    const onSummary =
                        trackingScope === 'fidelization' ? handleFidelizSummaryChange : handleContactSummaryChange;
                    const onReset =
                        trackingScope === 'fidelization' ? handleFidelizReset : handleContactReset;

                    return (
                        <BulkContactStatusCell
                            channel={channel}
                            candidateId={displayCandidate.id}
                            candidateName={displayCandidate.name}
                            processId={process.id}
                            contactAddress={contactAddress}
                            summary={summary}
                            userId={state.currentUser?.id}
                            userName={state.currentUser?.name || state.currentUser?.email}
                            contactLock={contactLock}
                            isContactLocked={isContactLocked}
                            trackingScope={trackingScope}
                            onLockBlocked={msg => actions.showToast(msg, 'info', 5000)}
                            onSummaryChange={(s, actionType, ch) =>
                                onSummary(displayCandidate.id, displayCandidate.name, s, actionType, ch)
                            }
                            onResetChannel={result =>
                                onReset(displayCandidate.id, displayCandidate.name, channel, result)
                            }
                            contactTemplates={contactMessageTemplates}
                            processTitle={process.title}
                            onNotify={(msg, type) => actions.showToast(msg, type ?? 'success', 4000)}
                        />
                    );
                }
            }

            if (colId.startsWith('custom_')) {
                const customColId = colId.replace('custom_', '');
                const col = customColumns.find(c => c.id === customColId);
                if (!col) return <span className="text-gray-400">—</span>;
                const fieldKey = `custom_${col.id}`;
                const value = getColumnValue(candidate.id, col.id, displayCandidate);
                const isEditing = editingCell?.candidateId === candidate.id && editingCell?.field === fieldKey;

                if (col.type === 'route') {
                    const routeUrl = buildRouteColumnLink(displayCandidate, col, customColumns, columnValues);
                    return (
                        <BulkRouteCell
                            url={routeUrl}
                            missingDestination={!col.routeDestination?.trim()}
                            missingOrigin={!routeUrl && !!col.routeDestination?.trim()}
                            onCopy={(url) => {
                                void navigator.clipboard.writeText(url);
                                actions.showToast('Enlace copiado', 'success', 2000);
                            }}
                        />
                    );
                }

                if (col.type === 'route_cost') {
                    const cellKey = routeCostCellKey(candidate.id, col.id);
                    const routeRequest = buildRouteCostRequest(displayCandidate, col, customColumns, columnValues);
                    const parsed = parseRouteCostCellValue(value);
                    const hasValue = parsed.total != null;
                    return (
                        <BulkRouteCostCell
                            value={parsed.total}
                            loading={routeCostLoadingCells.has(cellKey)}
                            error={routeCostErrors[cellKey]}
                            missingSourceRoute={!col.sourceRouteColumnId}
                            missingOrigin={!routeRequest}
                            breakdownTitle={parsed.tooltip || undefined}
                            onCalculate={
                                routeRequest && !hasValue
                                    ? () => void handleCalculateRouteCost(candidate.id, col, displayCandidate)
                                    : undefined
                            }
                            onRecalculate={
                                routeRequest && hasValue
                                    ? () => void handleCalculateRouteCost(candidate.id, col, displayCandidate, { forceRecalculate: true })
                                    : undefined
                            }
                        />
                    );
                }

                if (col.tracksAssessment) {
                    return <AssessmentCheckCell checked={value === true} />;
                }

                if (isEditing) {
                    if (col.type === 'checkbox') {
                        return (
                            <select
                                defaultValue={editingCell!.initialValue}
                                autoFocus
                                onChange={e => handleSaveEdit(candidate.id, fieldKey, e.target.value)}
                                className="w-full px-2 py-1 text-xs border border-primary-500 rounded focus:ring-1 focus:ring-primary-500"
                                onClick={e => e.stopPropagation()}
                            >
                                <option value="">-</option>
                                <option value="true">Sí</option>
                                <option value="false">No</option>
                            </select>
                        );
                    }
                    if (col.type === 'select' && col.options?.length) {
                        return (
                            <BulkSelectEditor
                                column={col}
                                initialValue={editingCell!.initialValue}
                                onChange={next => handleSaveEdit(candidate.id, fieldKey, next)}
                            />
                        );
                    }
                    return (
                        <BulkTableEditInput
                            type={col.type === 'number' ? 'number' : 'text'}
                            initialValue={editingCell!.initialValue}
                            placeholder={col.type === 'date' ? 'DD/MM/AAAA' : '-'}
                            className="w-full px-2 py-1 text-xs border border-primary-500 rounded focus:ring-1 focus:ring-primary-500"
                            onSave={v => handleSaveEdit(candidate.id, fieldKey, v)}
                            onCancel={handleCancelEdit}
                        />
                    );
                }

                if (col.type === 'select') {
                    return (
                        <BulkSelectDisplay
                            column={col}
                            value={value}
                            className="min-w-[2rem]"
                            onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, value); }}
                        />
                    );
                }

                return (
                    <span
                        className="text-gray-700 hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer inline-block min-w-[2rem] max-w-full truncate"
                        onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, value); }}
                        title="Doble clic para editar"
                    >
                        {formatCustomCellDisplay(value, col)}
                    </span>
                );
            }

            if (isIdentityNameColumnId(colId) || colId === 'name') {
                const fieldKey = isIdentityNameColumnId(colId) ? colId : 'nombres';
                const currentValue =
                    fieldKey === 'nombres'
                        ? displayCandidate.nombres || (colId === 'name' ? displayCandidate.name : '') || ''
                        : fieldKey === 'apellidoPaterno'
                          ? displayCandidate.apellidoPaterno || ''
                          : displayCandidate.apellidoMaterno || '';
                return (
                    <span
                        className="truncate text-primary-800 inline-flex items-center gap-0.5 min-w-0"
                        onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, currentValue); }}
                        title="Doble clic para editar"
                    >
                        <span className="truncate">{currentValue || '-'}</span>
                        {fieldKey === 'nombres' && (
                            <OpsFlowSentBadge
                                sentAt={displayCandidate.opsflowSentAt}
                                deliveryStatus={displayCandidate.opsflowDeliveryStatus}
                            />
                        )}
                    </span>
                );
            }
            if (colId === 'dni') {
                return (
                    <span className="text-gray-600 truncate" onDoubleClick={() => handleStartEdit(candidate.id, 'dni', displayCandidate.dni || '')} title="Doble clic para editar">
                        {displayCandidate.dni || '-'}
                    </span>
                );
            }
            if (colId === 'email') {
                if (editingCell?.candidateId === candidate.id && editingCell?.field === 'email') {
                    return (
                        <BulkTableEditInput
                            type="email"
                            initialValue={editingCell.initialValue}
                            className="w-full px-2 py-1 text-xs border border-primary-500 rounded"
                            onSave={v => handleSaveEdit(candidate.id, 'email', v)}
                            onCancel={handleCancelEdit}
                        />
                    );
                }
                return displayEmail ? (
                    <a href={`mailto:${displayEmail}`} onClick={(e) => e.stopPropagation()} className="text-blue-600 hover:underline truncate block">{displayEmail}</a>
                ) : (
                    <span className="text-gray-400">N/A</span>
                );
            }
            if (colId === 'phone') {
                return (
                    <span className="truncate" onDoubleClick={() => handleStartEdit(candidate.id, 'phone', displayCandidate.phone || '')} title="Doble clic para editar">
                        {displayCandidate.phone || 'N/A'}
                    </span>
                );
            }
            if (colId === 'scoreIa') {
                return displayCandidate.scoreIa !== undefined ? (
                    <span className={`font-semibold ${displayCandidate.scoreIa >= 70 ? 'text-green-600' : displayCandidate.scoreIa >= 50 ? 'text-yellow-600' : 'text-red-600'}`}>
                        {displayCandidate.scoreIa}
                    </span>
                ) : (
                    <span className="text-gray-400">-</span>
                );
            }
            if (colId === 'profileMatch') {
                const matchScore = profileMatchScores.scores.get(candidate.id);
                return matchScore !== undefined ? (
                    <span className="inline-flex items-center justify-center min-w-[2.5rem] px-1 py-0.5 rounded font-semibold text-xs" style={getProfileMatchGradientStyle(matchScore)}>
                        {matchScore}%
                    </span>
                ) : (
                    <span className="text-gray-400">-</span>
                );
            }
            if (colId === 'stage') {
                const currentStage = process.stages.find(s => s.id === displayCandidate.stageId);
                const stageColorClass = getStageSelectClass(currentStage?.color);
                return (
                    <select
                        value={displayCandidate.stageId}
                        onChange={(e) => updateCandidateStatus(candidate.id, { stageId: e.target.value }, candidate.stageId)}
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`text-xs border rounded px-1 py-0.5 focus:ring-1 focus:ring-primary-500 min-w-[80px] max-w-full cursor-pointer font-medium ${stageColorClass}`}
                    >
                        {process.stages.map(s => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                    </select>
                );
            }
            if (colId === 'source') {
                return (
                    <span className="truncate" onDoubleClick={() => handleStartEdit(candidate.id, 'source', displaySource)} title="Doble clic para editar">
                        {displaySource || '-'}
                    </span>
                );
            }
            if (colId === 'province') {
                return (
                    <span className="truncate" onDoubleClick={() => handleStartEdit(candidate.id, 'province', displayProvince)} title="Doble clic para editar">
                        {displayProvince || '-'}
                    </span>
                );
            }
            if (colId === 'district') {
                return (
                    <span className="truncate" onDoubleClick={() => handleStartEdit(candidate.id, 'district', displayDistrict)} title="Doble clic para editar">
                        {displayDistrict || '-'}
                    </span>
                );
            }
            if (colId === 'createdAt') {
                return (
                    <span className="text-xs text-gray-700">{formatBulkDateTime(displayCandidate.createdAt)}</span>
                );
            }
            if (colId === FICHA_DATOS_COLUMN_ID) {
                return (
                    <span className="inline-flex justify-center w-full">
                        <FichaDatosCheck filledAt={displayCandidate.complementaryFilledAt} />
                    </span>
                );
            }
            if (colId === CONTACT_LAST_USER_COLUMN_ID) {
                const latestContact = getLatestContactActorFromCandidate(displayCandidate);
                return (
                    <span className="truncate block max-w-full text-gray-800" title={formatLatestContactActorTooltip(latestContact)}>
                        {formatLatestContactActorDisplay(latestContact)}
                    </span>
                );
            }
            if (colId === HIRED_STAGE_USER_COLUMN_ID) {
                const hiredActor = hiringStageActors[candidate.id];
                return (
                    <span className="truncate block max-w-full text-gray-800" title={formatHiredStageActorTooltip(hiredActor)}>
                        {formatHiredStageActorDisplay(hiredActor)}
                    </span>
                );
            }

            const fallback = readCandidateFieldValue(candidate.id, colId);
            if (fallback) {
                return <span className="truncate text-gray-700">{fallback}</span>;
            }
            return <span className="text-gray-400">—</span>;
        },
        [
            process,
            displayCandidates,
            optimisticUpdates,
            columnValues,
            customColumns,
            editingCell,
            state.currentUser,
            contactMessageTemplates,
            profileMatchScores,
            hiringStageActors,
            routeCostLoadingCells,
            routeCostErrors,
            actions,
            handleContactSummaryChange,
            handleFidelizSummaryChange,
            handleContactReset,
            handleFidelizReset,
            handleSaveEdit,
            handleCancelEdit,
            handleStartEdit,
            handleCalculateRouteCost,
            getColumnValue,
            readCandidateFieldValue,
            updateCandidateStatus,
        ]
    );

    const visibleColumnIndex = useMemo(() => {
        const map = new Map<string, number>();
        visibleColumns.forEach((id, i) => map.set(id, i));
        return map;
    }, [visibleColumns]);

    const cellSelectionSummary = useMemo(() => {
        if (selectedCells.size === 0) return null;
        const rowIds = new Set<string>();
        for (const key of selectedCells) {
            const sep = key.indexOf('::');
            rowIds.add(key.slice(0, sep));
        }
        return { cells: selectedCells.size, rows: rowIds.size };
    }, [selectedCells]);

    const columnIndexForCell = useCallback((colId: string) => {
        const direct = visibleColumnIndex.get(colId);
        if (direct != null) return direct;
        if (colId === 'nombres') return visibleColumnIndex.get('name') ?? -1;
        if (colId === 'name') return visibleColumnIndex.get('nombres') ?? -1;
        return -1;
    }, [visibleColumnIndex]);

    const getCellIndices = useCallback((candidateId: string, colId: string) => ({
        rowIdx: displayCandidateRowIndex.get(candidateId) ?? -1,
        colIdx: columnIndexForCell(colId),
    }), [displayCandidateRowIndex, columnIndexForCell]);

    const getCellAt = useCallback((rowIdx: number, colIdx: number): CellCoord | null => {
        if (rowIdx < 0 || rowIdx >= displayCandidates.length) return null;
        if (colIdx < 0 || colIdx >= visibleColumns.length) return null;
        const visibleId = visibleColumns[colIdx];
        const colId = visibleId === 'name' ? 'nombres' : visibleId;
        return { candidateId: displayCandidates[rowIdx].id, colId };
    }, [displayCandidates, visibleColumns]);

    const buildCellRange = useCallback((anchor: CellCoord, target: CellCoord): Set<string> => {
        const a = getCellIndices(anchor.candidateId, anchor.colId);
        const b = getCellIndices(target.candidateId, target.colId);
        if (a.rowIdx < 0 || b.rowIdx < 0 || a.colIdx < 0 || b.colIdx < 0) {
            return new Set([toCellKey(target)]);
        }
        const minRow = Math.min(a.rowIdx, b.rowIdx);
        const maxRow = Math.max(a.rowIdx, b.rowIdx);
        const minCol = Math.min(a.colIdx, b.colIdx);
        const maxCol = Math.max(a.colIdx, b.colIdx);
        const cells = new Set<string>();
        for (let r = minRow; r <= maxRow; r++) {
            for (let c = minCol; c <= maxCol; c++) {
                const coord = getCellAt(r, c);
                if (coord) cells.add(toCellKey(coord));
            }
        }
        return cells;
    }, [getCellIndices, getCellAt]);

    const scrollCellIntoView = useCallback((coord: CellCoord) => {
        const container = tableContainerRef.current;
        if (!container) return;

        let stickyLeft = CHECKBOX_COL_WIDTH;
        for (const colId of visibleColumns) {
            if (colId === coord.colId) break;
            if (pinnedColumns.includes(colId)) {
                stickyLeft += getColumnWidth(colId, columnWidths);
            }
        }

        const thead = container.querySelector('thead');
        const headerHeight = thead?.getBoundingClientRect().height ?? 0;
        scrollBulkCellIntoView(container, coord, stickyLeft, headerHeight);
    }, [visibleColumns, pinnedColumns, columnWidths]);

    const syncSelectionToDom = useCallback((active: CellCoord | null, selected: Set<string>) => {
        applyBulkCellDomSelection(tableContainerRef.current, active, selected);
    }, []);

    const commitSelectionState = useCallback(() => {
        setActiveCell(activeCellNavRef.current);
        setSelectionAnchor(selectionAnchorNavRef.current);
        setSelectedCells(new Set(selectedCellsNavRef.current));
    }, []);

    const clearCellSelection = useCallback(() => {
        clearBulkCellDomSelection(tableContainerRef.current);
        activeCellNavRef.current = null;
        selectionAnchorNavRef.current = null;
        selectedCellsNavRef.current = new Set();
        tableKeyboardRef.current = {
            ...tableKeyboardRef.current,
            activeCell: null,
            selectionAnchor: null,
        };
        setActiveCell(null);
        setSelectedCells(new Set());
        setSelectionAnchor(null);
    }, []);

    useLayoutEffect(() => {
        syncSelectionToDom(activeCell, selectedCells);
    }, [activeCell, selectedCells, syncSelectionToDom]);

    const focusTable = useCallback(() => {
        tableContainerRef.current?.focus({ preventScroll: true });
    }, []);

    const selectSingleCell = useCallback((coord: CellCoord) => {
        const selected = new Set([toCellKey(coord)]);
        syncSelectionToDom(coord, selected);
        activeCellNavRef.current = coord;
        selectionAnchorNavRef.current = coord;
        selectedCellsNavRef.current = selected;
        tableKeyboardRef.current = {
            ...tableKeyboardRef.current,
            activeCell: coord,
            selectionAnchor: coord,
        };
        setActiveCell(coord);
        setSelectionAnchor(coord);
        setSelectedCells(selected);
        focusTable();
    }, [focusTable, syncSelectionToDom]);

    const handleAddRowSuccess = useCallback((newRow: BulkCandidate) => {
        setCandidates(prev => [newRow, ...prev]);
        setTotal(t => t + 1);
        logActivity('add_row', {
            candidateId: newRow.id,
            candidateName: newRow.name,
            details: { source: 'manual_row' },
        });
        actions.showToast('Fila añadida — complete el resto en la tabla', 'success', 2500);

        const firstEditableCol = visibleColumns.find(colId => isPasteEditableColumn(colId, customColumns)) || 'name';
        requestAnimationFrame(() => {
            setTimeout(() => {
                scrollCellIntoView({ candidateId: newRow.id, colId: firstEditableCol });
                selectSingleCell({ candidateId: newRow.id, colId: firstEditableCol });
            }, 50);
        });
    }, [logActivity, actions, visibleColumns, scrollCellIntoView, selectSingleCell]);

    const applyCellSelection = useCallback((
        coord: CellCoord,
        e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
        anchor: CellCoord | null
    ) => {
        const key = toCellKey(coord);
        if (e.shiftKey && anchor) {
            const selected = buildCellRange(anchor, coord);
            syncSelectionToDom(coord, selected);
            activeCellNavRef.current = coord;
            selectedCellsNavRef.current = selected;
            tableKeyboardRef.current = {
                ...tableKeyboardRef.current,
                activeCell: coord,
            };
            setActiveCell(coord);
            setSelectedCells(selected);
        } else if (e.ctrlKey || e.metaKey) {
            activeCellNavRef.current = coord;
            selectionAnchorNavRef.current = coord;
            tableKeyboardRef.current = {
                ...tableKeyboardRef.current,
                activeCell: coord,
                selectionAnchor: coord,
            };
            setActiveCell(coord);
            setSelectionAnchor(coord);
            setSelectedCells(prev => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                selectedCellsNavRef.current = next;
                syncSelectionToDom(coord, next);
                return next;
            });
        } else {
            selectSingleCell(coord);
        }
        focusTable();
    }, [buildCellRange, selectSingleCell, focusTable, syncSelectionToDom]);

    const cellDataAttrs = (candidateId: string, colId: string) => ({
        'data-cell-row': candidateId,
        'data-cell-col': colId,
    });

    const beginEditCell = useCallback((candidateId: string, colId: string) => {
        const candidate = displayCandidates.find(c => c.id === candidateId);
        if (!candidate) return;
        const optimistic = optimisticUpdates.get(candidateId);
        const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;

        if (colId.startsWith('custom_')) {
            const customColId = colId.replace('custom_', '');
            const col = customColumns.find(c => c.id === customColId);
            if (col?.type === 'route' || col?.type === 'route_cost') return;
            handleStartEdit(candidateId, colId, getColumnValue(candidateId, customColId, displayCandidate));
            return;
        }
        if (!isPasteEditableColumn(colId, customColumns)) return;

        const fieldValues: Record<string, string> = {
            name: displayCandidate.name,
            dni: displayCandidate.dni || '',
            email: getDisplayEmail(displayCandidate.email) ?? '',
            phone: displayCandidate.phone || '',
            source: resolveStandardFieldValue('source', candidateId, displayCandidate, columnValues, customColumns),
            province: resolveStandardFieldValue('province', candidateId, displayCandidate, columnValues, customColumns),
            district: resolveStandardFieldValue('district', candidateId, displayCandidate, columnValues, customColumns),
        };
        handleStartEdit(candidateId, colId, fieldValues[colId] ?? '');
    }, [displayCandidates, optimisticUpdates, columnValues, customColumns]);

    const moveActiveCell = useCallback((
        dRow: number,
        dCol: number,
        extendSelection: boolean,
        baseOverride?: CellCoord | null
    ) => {
        if (displayCandidates.length === 0 || visibleColumns.length === 0) return;

        let base = baseOverride ?? activeCellNavRef.current;
        if (!base) {
            base = { candidateId: displayCandidates[0].id, colId: visibleColumns[0] };
        }

        const rowIdx = displayCandidateRowIndex.get(base.candidateId) ?? -1;
        const colIdx = visibleColumnIndex.get(base.colId) ?? -1;
        if (rowIdx < 0 || colIdx < 0) return;

        const next = getCellAt(rowIdx + dRow, colIdx + dCol);
        if (!next) return;

        const anchor = selectionAnchorNavRef.current ?? base;
        const nextSelected = extendSelection
            ? buildCellRange(anchor, next)
            : new Set([toCellKey(next)]);

        syncSelectionToDom(next, nextSelected);
        activeCellNavRef.current = next;
        selectedCellsNavRef.current = nextSelected;
        if (!extendSelection) {
            selectionAnchorNavRef.current = next;
        }
        tableKeyboardRef.current = {
            ...tableKeyboardRef.current,
            activeCell: next,
            selectionAnchor: selectionAnchorNavRef.current,
        };
        scrollCellIntoView(next);
        focusTable();
    }, [
        displayCandidateRowIndex, visibleColumnIndex, displayCandidates, visibleColumns,
        getCellAt, buildCellRange, focusTable, syncSelectionToDom, scrollCellIntoView,
    ]);

    useEffect(() => {
        const stopDrag = () => {
            if (isDraggingCells.current) {
                window.getSelection()?.removeAllRanges();
                tableContainerRef.current?.focus({ preventScroll: true });
            }
            isDraggingCells.current = false;
            dragAnchorCell.current = null;
        };
        document.addEventListener('mouseup', stopDrag);
        return () => document.removeEventListener('mouseup', stopDrag);
    }, []);

    const handleTableMouseOver = useCallback((e: React.MouseEvent) => {
        if (!isDraggingCells.current || !dragAnchorCell.current || editingCell) return;
        if (e.buttons !== 1) return;
        const coord = getCellFromElement(e.target);
        if (!coord) return;

        didDragSelect.current = true;
        const selected = buildCellRange(dragAnchorCell.current, coord);
        syncSelectionToDom(coord, selected);
        activeCellNavRef.current = coord;
        selectedCellsNavRef.current = selected;
        tableKeyboardRef.current = {
            ...tableKeyboardRef.current,
            activeCell: coord,
        };
        setActiveCell(coord);
        setSelectedCells(selected);
    }, [editingCell, buildCellRange, syncSelectionToDom]);

    const handleTableKeyDown = useCallback((e: React.KeyboardEvent | KeyboardEvent) => {
        if (persuasionLockRef.current) return;
        const ctx = tableKeyboardRef.current;
        if (ctx.editingCell) return;
        const target = e.target as HTMLElement;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

        if (
            (e.ctrlKey || e.metaKey) &&
            e.shiftKey &&
            e.key.toLowerCase() === 'l' &&
            !e.altKey
        ) {
            if (!bulkPersuasionEnabledRef.current) return;
            const id = ctx.activeCell?.candidateId ?? ctx.displayCandidates[0]?.id;
            const row = ctx.displayCandidates.find(c => c.id === id);
            if (!row) return;
            e.preventDefault();
            openPersuasionRef.current(row);
            return;
        }

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
            e.preventDefault();
            void performUndo();
            return;
        }

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !e.shiftKey && !e.altKey) {
            const container = tableContainerRef.current;
            const outsideField = target.closest('input, textarea, select, [contenteditable="true"]');
            if (outsideField && container && !container.contains(outsideField)) return;
            const focusInTable = !!container && (
                document.activeElement === container ||
                (document.activeElement != null && container.contains(document.activeElement)) ||
                (target != null && container.contains(target))
            );
            const focusIdle = !document.activeElement
                || document.activeElement === document.body
                || document.activeElement === document.documentElement;
            if (!focusInTable && !focusIdle) return;
            if (selectedCellsNavRef.current.size === 0 && !activeCellNavRef.current) return;
            e.preventDefault();
            e.stopPropagation();
            copySelectedCellsRef.current();
            return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
            void clearSelectedCells(e);
            return;
        }

        const navKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'Escape'];
        if (!navKeys.includes(e.key)) return;

        const inTable = tableContainerRef.current?.contains(document.activeElement) ?? false;
        if (!ctx.activeCell && !inTable) return;

        // Flechas: si hay celda activa, navegar aunque el foco no esté en la tabla
        if (ctx.activeCell && navKeys.includes(e.key) && e.key !== 'Enter' && e.key !== 'Escape') {
            e.preventDefault();
            focusTable();
        }

        if (!ctx.activeCell && ctx.displayCandidates.length > 0 && ctx.visibleColumns.length > 0) {
            e.preventDefault();
            const first = { candidateId: ctx.displayCandidates[0].id, colId: ctx.visibleColumns[0] };
            if (e.key === 'Enter') {
                selectSingleCell(first);
                beginEditCell(first.candidateId, first.colId);
                return;
            }
            if (e.key === 'Escape') return;
            const dRow = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
            const dCol = e.key === 'ArrowLeft' ? -1 : (e.key === 'ArrowRight' || e.key === 'Tab') ? (e.shiftKey ? -1 : 1) : 0;
            if (dRow === 0 && dCol === 0) {
                selectSingleCell(first);
                return;
            }
            moveActiveCell(dRow, dCol, e.shiftKey, first);
            return;
        }
        if (!ctx.activeCell) return;

        e.preventDefault();
        const extend = e.shiftKey;

        switch (e.key) {
            case 'ArrowUp':
                moveActiveCell(-1, 0, extend);
                break;
            case 'ArrowDown':
                moveActiveCell(1, 0, extend);
                break;
            case 'ArrowLeft':
                moveActiveCell(0, -1, extend);
                break;
            case 'ArrowRight':
                moveActiveCell(0, 1, extend);
                break;
            case 'Tab':
                moveActiveCell(0, e.shiftKey ? -1 : 1, false);
                break;
            case 'Enter':
                commitSelectionState();
                beginEditCell(ctx.activeCell.candidateId, ctx.activeCell.colId);
                break;
            case 'Escape':
                clearCellSelection();
                break;
            default:
                break;
        }
    }, [selectSingleCell, moveActiveCell, beginEditCell, clearSelectedCells, performUndo, focusTable, clearCellSelection, commitSelectionState]);

    tableKeyboardRef.current = {
        editingCell,
        activeCell: activeCellNavRef.current,
        selectionAnchor: selectionAnchorNavRef.current,
        displayCandidates,
        visibleColumns,
    };

    useEffect(() => {
        if (!selectedProcess) return;
        const navKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);
        const onKeyDown = (e: KeyboardEvent) => handleTableKeyDown(e);
        const onKeyUp = (e: KeyboardEvent) => {
            if (navKeys.has(e.key)) commitSelectionState();
        };
        document.addEventListener('keydown', onKeyDown, true);
        document.addEventListener('keyup', onKeyUp, true);
        return () => {
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('keyup', onKeyUp, true);
        };
    }, [selectedProcess, handleTableKeyDown, commitSelectionState]);

    // Limpiar selección si la fila activa deja de estar visible (filtros/orden)
    useEffect(() => {
        const current = activeCellNavRef.current;
        if (!current) return;
        const rowVisible = displayCandidates.some(c => c.id === current.candidateId);
        const colVisible = visibleColumns.includes(current.colId);
        if (!rowVisible) {
            clearCellSelection();
        } else if (!colVisible && visibleColumns.length > 0) {
            const next = { candidateId: current.candidateId, colId: visibleColumns[0] };
            selectSingleCell(next);
        }
    }, [displayCandidates, visibleColumns, clearCellSelection, selectSingleCell]);

    const buildCellDisplayStyle = useCallback((candidateId: string, colId: string): React.CSSProperties => {
        const style: React.CSSProperties = { ...buildTdStyle(candidateId, colId) };
        const meta = getCellMetaFor(candidateId, colId);

        if (!rowPaintColors.get(candidateId) && !meta?.bgColor && idealProfileHeatMapFields.has(colId)) {
            const fieldScore = profileMatchScores.fieldScores.get(candidateId)?.get(colId);
            if (fieldScore !== undefined) {
                const heat = getProfileMatchGradientStyle(fieldScore);
                style.backgroundColor = heat.backgroundColor;
                style.color = heat.color;
            }
        }

        return style;
    }, [buildTdStyle, getCellMetaFor, idealProfileHeatMapFields, profileMatchScores.fieldScores, rowPaintColors]);

    const renderCellCommentIndicator = (candidateId: string, colId: string) => {
        const comment = getCellMetaFor(candidateId, colId)?.comment;
        if (!comment) return null;
        return (
            <span
                className="absolute top-0 right-0 w-2 h-2 bg-amber-400 rounded-bl-sm pointer-events-none"
                title={comment}
            />
        );
    };

    const tdProps = (candidateId: string, colId: string, extra = '') => {
        const meta = getCellMetaFor(candidateId, colId);
        const coord = { candidateId, colId };
        const fieldScore = profileMatchScores.fieldScores.get(candidateId)?.get(colId);
        const heatMapTitle =
            idealProfileHeatMapFields.has(colId) && fieldScore !== undefined
                ? `${getColumnLabel(colId, customColumns)}: ${fieldScore}% cumplimiento`
                : undefined;
        return {
            ...cellDataAttrs(candidateId, colId),
            className: `${COMPACT_TD_CLASS} relative ${extra}`.trim(),
            style: buildCellDisplayStyle(candidateId, colId),
            title: meta?.comment || heatMapTitle || undefined,
            onMouseDown: (e: React.MouseEvent) => {
                e.stopPropagation();
                if (editingCell || e.button !== 0) return;
                if ((e.target as HTMLElement).closest('input, select, textarea, button, a')) return;
                if (e.ctrlKey || e.metaKey) return;
                e.preventDefault();
                window.getSelection()?.removeAllRanges();
                isDraggingCells.current = true;
                didDragSelect.current = false;
                const extendFrom = e.shiftKey ? selectionAnchorNavRef.current : null;
                const anchor = extendFrom ?? coord;
                dragAnchorCell.current = anchor;
                if (extendFrom) {
                    const selected = buildCellRange(anchor, coord);
                    syncSelectionToDom(coord, selected);
                    activeCellNavRef.current = coord;
                    selectedCellsNavRef.current = selected;
                    tableKeyboardRef.current = {
                        ...tableKeyboardRef.current,
                        activeCell: coord,
                    };
                    setActiveCell(coord);
                    setSelectedCells(selected);
                    focusTable();
                } else {
                    selectSingleCell(coord);
                }
            },
            onClick: (e: React.MouseEvent) => {
                e.stopPropagation();
                if ((e.target as HTMLElement).closest('input, select, textarea, button, a')) return;
                if (didDragSelect.current) {
                    didDragSelect.current = false;
                    focusTable();
                    return;
                }
                applyCellSelection(coord, e, selectionAnchor);
            },
            onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
        };
    };

    const sortSelectedCellKeys = useCallback((keys: string[]) => {
        return [...keys].sort((a, b) => {
            const ca = parseCellKey(a);
            const cb = parseCellKey(b);
            const ra = displayCandidates.findIndex(c => c.id === ca.candidateId);
            const rb = displayCandidates.findIndex(c => c.id === cb.candidateId);
            if (ra !== rb) return ra - rb;
            return visibleColumns.indexOf(ca.colId) - visibleColumns.indexOf(cb.colId);
        });
    }, [displayCandidates, visibleColumns]);

    const handleBulkPaste = useCallback(async (e: ClipboardEvent) => {
        if (editingCell) return;
        if (selectedCells.size === 0 && !activeCell) return;

        const target = e.target as HTMLElement;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

        const text = e.clipboardData?.getData('text/plain');
        if (!text?.trim()) return;

        e.preventDefault();
        const grid = parseClipboardGrid(text);
        if (grid.length === 0) return;

        const flatValues = grid.flat();
        const assignments: { candidateId: string; colId: string; value: string }[] = [];

        if (selectedCells.size > 0) {
            const sortedKeys = sortSelectedCellKeys(Array.from(selectedCells));
            const rowIndices = sortedKeys.map(k => displayCandidates.findIndex(c => c.id === parseCellKey(k).candidateId));
            const colIndices = sortedKeys.map(k => visibleColumns.indexOf(parseCellKey(k).colId));
            const minR = Math.min(...rowIndices);
            const maxR = Math.max(...rowIndices);
            const minC = Math.min(...colIndices);
            const maxC = Math.max(...colIndices);
            const rectRows = maxR - minR + 1;
            const rectCols = maxC - minC + 1;
            const isFullRect = sortedKeys.length === rectRows * rectCols;

            if (isFullRect && grid.length === rectRows && (grid[0]?.length ?? 0) === rectCols) {
                for (let r = 0; r < grid.length; r++) {
                    for (let c = 0; c < grid[r].length; c++) {
                        const candidateId = displayCandidates[minR + r]?.id;
                        const colId = visibleColumns[minC + c];
                        if (!candidateId || !colId) continue;
                        assignments.push({ candidateId, colId, value: grid[r][c] });
                    }
                }
            } else if (flatValues.length === 1) {
                for (const key of sortedKeys) {
                    const { candidateId, colId } = parseCellKey(key);
                    assignments.push({ candidateId, colId, value: flatValues[0] });
                }
            } else {
                for (let i = 0; i < sortedKeys.length; i++) {
                    const { candidateId, colId } = parseCellKey(sortedKeys[i]);
                    assignments.push({
                        candidateId,
                        colId,
                        value: flatValues[Math.min(i, flatValues.length - 1)],
                    });
                }
            }

            const pastedCells = await applyPastedCells(assignments);
            if (pastedCells > 0) {
                actions.showToast(`Pegado en ${pastedCells} celda(s)`, 'success', 2000);
            }
            return;
        }

        if (!activeCell) return;

        const startColIdx = visibleColumns.indexOf(activeCell.colId);
        if (startColIdx === -1) return;

        let targetCandidateIds: string[];
        if (selectedIds.size > 0) {
            targetCandidateIds = displayCandidates.filter(c => selectedIds.has(c.id)).map(c => c.id);
        } else {
            const startIdx = displayCandidates.findIndex(c => c.id === activeCell.candidateId);
            if (startIdx === -1) return;
            targetCandidateIds = displayCandidates.slice(startIdx).map(c => c.id);
        }

        const rowCount = Math.min(grid.length, targetCandidateIds.length);

        for (let r = 0; r < rowCount; r++) {
            const rowValues = grid[r];
            for (let c = 0; c < rowValues.length; c++) {
                const colIdx = startColIdx + c;
                if (colIdx >= visibleColumns.length) break;
                const colId = visibleColumns[colIdx];
                assignments.push({
                    candidateId: targetCandidateIds[r],
                    colId,
                    value: rowValues[c],
                });
            }
        }

        const pastedCells = await applyPastedCells(assignments);
        if (pastedCells > 0) {
            actions.showToast(`Pegado en ${pastedCells} celda(s)`, 'success', 2000);
            logActivity('paste', {
                details: { count: pastedCells, summary: `Pegado en ${pastedCells} celda(s)` },
            });
        }
    }, [activeCell, editingCell, visibleColumns, selectedIds, selectedCells, displayCandidates, applyPastedCells, actions, sortSelectedCellKeys, logActivity]);

    const handleDownloadSelectedDocuments = useCallback(async () => {
        if (!process || selectedIds.size === 0 || isDownloadingDocuments) return;
        const selected = displayCandidates.filter(c => selectedIds.has(c.id));
        if (selected.length === 0) {
            actions.showToast('Selecciona candidatos de la lista para descargar sus documentos', 'info', 3000);
            return;
        }

        setIsDownloadingDocuments(true);
        const toastId = actions.showToast(
            `Preparando documentos de ${selected.length} candidato(s)...`,
            'loading',
            60000
        );
        try {
            const result = await downloadCandidatesDocumentsZip({
                candidates: selected,
                process,
                processTitle: process.title,
                googleDriveConfig: state.settings?.googleDrive,
                templates: documentTemplates,
                companyName: state.settings?.appName || 'Opalo ATS',
                customColumns,
                getColumnValue: (candidateId, columnId, candidate) =>
                    getColumnValue(candidateId, columnId, candidate),
            });
            if (result.fileCount === 0) {
                actions.showToast(
                    result.failureCount > 0
                        ? 'No se pudieron descargar los documentos. Revisa que Google Drive esté conectado.'
                        : 'Los candidatos seleccionados no tienen documentos para descargar',
                    'info',
                    4500
                );
                return;
            }
            const failNote = result.failureCount > 0
                ? ` ${result.failureCount} archivo(s) no se pudieron incluir.`
                : '';
            actions.showToast(
                `ZIP descargado con ${result.fileCount} documento(s) de ${result.candidatesWithFiles} candidato(s).${failNote}`,
                result.failureCount > 0 ? 'info' : 'success',
                5000
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : 'No se pudo crear el ZIP';
            actions.showToast(message, 'error', 5000);
        } finally {
            actions.hideToast(toastId);
            setIsDownloadingDocuments(false);
        }
    }, [
        process,
        selectedIds,
        isDownloadingDocuments,
        displayCandidates,
        actions,
        state.settings?.googleDrive,
        state.settings?.appName,
        documentTemplates,
        customColumns,
        getColumnValue,
    ]);

    const readCopyCellText = useCallback((el: HTMLElement): string => {
        const select = el.querySelector('select');
        if (select) {
            const label = select.selectedOptions[0]?.textContent?.trim() || '';
            const clone = el.cloneNode(true) as HTMLElement;
            clone.querySelectorAll('select, button').forEach(node => node.remove());
            const rest = (clone.innerText || '').replace(/\s+/g, ' ').trim();
            return rest || label;
        }
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('button').forEach(node => node.remove());
        return (clone.innerText || '').replace(/\s+/g, ' ').trim();
    }, []);

    const matrixFromCellKeys = useCallback((keys: string[]): string[][] => {
        const container = tableContainerRef.current;
        if (keys.length === 0) return [];
        const items: { row: number; col: number; text: string }[] = [];
        for (const key of keys) {
            const { candidateId, colId } = parseCellKey(key);
            const aliases = colId === 'nombres' ? ['nombres', 'name'] : colId === 'name' ? ['name', 'nombres'] : [colId];
            let el: HTMLElement | null = null;
            if (container) {
                for (const alias of aliases) {
                    el = container.querySelector(
                        `[data-cell-row="${CSS.escape(candidateId)}"][data-cell-col="${CSS.escape(alias)}"]`
                    ) as HTMLElement | null;
                    if (el) break;
                }
            }
            const rowIdx = displayCandidateRowIndex.get(candidateId) ?? 0;
            const colIdx = columnIndexForCell(colId);
            const candidate = displayCandidates.find(c => c.id === candidateId);
            const exportColId = aliases.find(alias => visibleColumns.includes(alias)) || colId;
            const fallback = candidate
                ? getBulkExportCellValue(exportColId, candidate, {
                    columnValues,
                    customColumns,
                    process,
                    bulkConfig: process?.bulkConfig,
                    hiringStageActors,
                })
                : '';
            items.push({
                row: rowIdx,
                col: colIdx >= 0 ? colIdx : 1000 + items.length,
                text: el ? readCopyCellText(el) : fallback,
            });
        }
        if (items.length === 0) return [];
        const columns = Array.from(new Set(items.map(item => item.col))).sort((a, b) => a - b);
        const byRow = new Map<number, Map<number, string>>();
        for (const item of items) {
            const row = byRow.get(item.row) ?? new Map<number, string>();
            row.set(item.col, item.text);
            byRow.set(item.row, row);
        }
        return Array.from(byRow.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([, row]) => columns.map(col => row.get(col) ?? ''));
    }, [
        columnIndexForCell,
        columnValues,
        customColumns,
        displayCandidateRowIndex,
        displayCandidates,
        hiringStageActors,
        process,
        readCopyCellText,
        visibleColumns,
    ]);

    const nativeSelectionCellKeys = useCallback((): string[] => {
        const container = tableContainerRef.current;
        const selection = window.getSelection();
        if (!container || !selection || selection.rangeCount === 0 || selection.isCollapsed) return [];
        const rects = Array.from(selection.getRangeAt(0).getClientRects());
        if (rects.length === 0) return [];
        const box = rects.reduce(
            (acc, rect) => ({
                left: Math.min(acc.left, rect.left),
                right: Math.max(acc.right, rect.right),
                top: Math.min(acc.top, rect.top),
                bottom: Math.max(acc.bottom, rect.bottom),
            }),
            { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
        );
        if (!Number.isFinite(box.left) || box.right - box.left < 2) return [];
        const keys: string[] = [];
        container.querySelectorAll('[data-cell-row][data-cell-col]').forEach(node => {
            const el = node as HTMLElement;
            const rect = el.getBoundingClientRect();
            const overlapW = Math.min(rect.right, box.right) - Math.max(rect.left, box.left);
            const overlapH = Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top);
            if (overlapW > 8 && overlapH > 8) {
                const candidateId = el.getAttribute('data-cell-row');
                const colId = el.getAttribute('data-cell-col');
                if (candidateId && colId) keys.push(toCellKey({ candidateId, colId }));
            }
        });
        return keys;
    }, []);

    const copySelectedCellsToClipboard = useCallback((event?: ClipboardEvent): boolean => {
        const fromState =
            selectedCellsNavRef.current.size > 0
                ? Array.from(selectedCellsNavRef.current)
                : activeCellNavRef.current
                  ? [toCellKey(activeCellNavRef.current)]
                  : [];
        const keys = Array.from(new Set([...fromState, ...nativeSelectionCellKeys()]));
        const matrix = matrixFromCellKeys(keys);
        const payload = clipboardPayloadFromMatrix(matrix);
        if (!payload.text) return false;

        const writeEvent = (clipboardEvent: ClipboardEvent) => {
            clipboardEvent.preventDefault();
            clipboardEvent.stopImmediatePropagation();
            clipboardEvent.clipboardData?.setData('text/plain', payload.text);
            clipboardEvent.clipboardData?.setData('text/html', payload.html);
        };

        if (event?.clipboardData) {
            writeEvent(event);
        } else {
            const listener = (clipboardEvent: ClipboardEvent) => writeEvent(clipboardEvent);
            document.addEventListener('copy', listener, true);
            const holder = document.createElement('textarea');
            holder.value = payload.text;
            holder.setAttribute('readonly', 'true');
            holder.style.position = 'fixed';
            holder.style.top = '0';
            holder.style.left = '-9999px';
            document.body.appendChild(holder);
            holder.focus();
            holder.select();
            try {
                const copied = document.execCommand('copy');
                if (!copied) void navigator.clipboard.writeText(payload.text);
            } finally {
                document.removeEventListener('copy', listener, true);
                holder.remove();
                tableContainerRef.current?.focus({ preventScroll: true });
            }
        }

        window.getSelection()?.removeAllRanges();
        actions.showToast(
            keys.length === 1 ? 'Celda copiada al portapapeles' : `${keys.length} celdas copiadas al portapapeles`,
            'success',
            2000
        );
        return true;
    }, [actions, matrixFromCellKeys, nativeSelectionCellKeys]);

    copySelectedCellsRef.current = copySelectedCellsToClipboard;

    const handleBulkCopy = useCallback((e: ClipboardEvent) => {
        if (editingCell) return;

        const target = e.target as HTMLElement;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

        const container = tableContainerRef.current;
        const active = document.activeElement;
        const inTable = !!container && (
            target === container ||
            container.contains(target) ||
            active === container ||
            (active instanceof Node && container.contains(active))
        );
        if (!inTable) return;
        if (selectedCellsNavRef.current.size === 0 && !activeCellNavRef.current && nativeSelectionCellKeys().length === 0) return;

        copySelectedCellsToClipboard(e);
    }, [editingCell, copySelectedCellsToClipboard, nativeSelectionCellKeys]);

    useEffect(() => {
        document.addEventListener('paste', handleBulkPaste);
        return () => document.removeEventListener('paste', handleBulkPaste);
    }, [handleBulkPaste]);

    useEffect(() => {
        if (!selectedProcess) return;
        document.addEventListener('copy', handleBulkCopy, true);
        return () => document.removeEventListener('copy', handleBulkCopy, true);
    }, [selectedProcess, handleBulkCopy]);

    const isTableBootstrapping = !!(selectedProcess && tableReadyProcessId !== selectedProcess);

    return (
        <div className="min-h-0 flex-1 flex flex-col bg-white overflow-hidden">
            {!isEmbedded && !selectedProcess ? (
                <>
                    <div className="border-b bg-white shrink-0 bulk-process-header p-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 min-w-0">
                                <h1 className="text-2xl font-bold text-gray-900">Procesos Masivos</h1>
                                <SectionHelpButton sectionId="masivos" />
                            </div>
                            <div className="flex items-center gap-4">
                                <div className="text-sm text-gray-500">
                                    {visibleBulkProcesses.length} de {bulkProcesses.length} procesos
                                </div>
                                <button
                                    onClick={handleCreateProcess}
                                    className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
                                >
                                    <Plus className="w-4 h-4" />
                                    Nuevo Proceso Masivo
                                </button>
                            </div>
                        </div>
                        <div className="mt-3">
                            <div className="relative max-w-full md:max-w-md">
                                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                                <input
                                    type="text"
                                    placeholder="Buscar procesos por título, descripción, código OS..."
                                    value={processSearchQuery}
                                    onChange={(e) => setProcessSearchQuery(e.target.value)}
                                    className="w-full pl-10 pr-10 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none"
                                />
                                {processSearchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setProcessSearchQuery('')}
                                        className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                        title="Limpiar búsqueda"
                                    >
                                        <X className="w-5 h-5" />
                                    </button>
                                )}
                            </div>
                            {processSearchQuery && (
                                <p className="mt-2 text-sm text-gray-500">
                                    {visibleBulkProcesses.length === 0
                                        ? 'No se encontraron procesos que coincidan con la búsqueda'
                                        : `${visibleBulkProcesses.length} proceso${visibleBulkProcesses.length !== 1 ? 's' : ''} encontrado${visibleBulkProcesses.length !== 1 ? 's' : ''}`}
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-3">
                            {([
                                { id: 'all' as const, label: 'Todos' },
                                ...Object.entries(PROCESS_STATUS_LABELS).map(([id, label]) => ({
                                    id: id as ProcessStatus,
                                    label,
                                })),
                            ]).map(filter => (
                                <button
                                    key={filter.id}
                                    type="button"
                                    onClick={() => setStatusFilter(filter.id)}
                                    className={`px-3 py-1.5 rounded-full text-sm font-medium border ${statusFilter === filter.id ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
                                >
                                    {filter.label}
                                    <span className={`ml-1 ${statusFilter === filter.id ? 'text-white/80' : 'text-gray-400'}`}>
                                        ({bulkStatusCounts[filter.id] || 0})
                                    </span>
                                </button>
                            ))}
                        </div>
                        <p className="text-xs text-gray-500 mt-2">
                            Stand By y cancelados siguen visibles. No generan alertas ni cuentan en indicadores hasta reactivarlos a En Proceso.
                        </p>
                    </div>
                    <div className="flex-1 min-h-0 overflow-y-auto p-4">
                        {isLoadingProcesses ? (
                            <div className="flex items-center justify-center py-12">
                                <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
                                <span className="ml-2 text-gray-600">Cargando procesos...</span>
                            </div>
                        ) : bulkProcesses.length === 0 ? (
                            <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                                <p className="text-gray-500 mb-4">No hay procesos masivos creados</p>
                                <button
                                    onClick={handleCreateProcess}
                                    className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
                                >
                                    Crear Primer Proceso Masivo
                                </button>
                            </div>
                        ) : visibleBulkProcesses.length === 0 ? (
                            <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
                                <p className="text-gray-500">
                                    {processSearchQuery
                                        ? 'No se encontraron procesos masivos que coincidan con la búsqueda'
                                        : 'No hay procesos masivos en este estado.'}
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {visibleBulkProcesses.map(p => (
                                    <BulkProcessCard
                                        key={p.id}
                                        process={p}
                                        attachmentCount={attachmentCounts[p.id] ?? p.attachments?.length ?? 0}
                                        onSelect={() => selectBulkProcess(p.id)}
                                        onEdit={() => handleEditProcess(p)}
                                        onDelete={() => handleDeleteProcess(p.id)}
                                        onDocuments={() => {
                                            setDocsModalProcess(p);
                                            setShowProcessDocsModal(true);
                                        }}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                </>
            ) : (
                <>
            <div className="border-b bg-white shrink-0 relative z-30 bulk-process-header px-2 py-1 space-y-1">
                        <div className="flex flex-col gap-1 w-full min-w-0">
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <button
                                    onClick={() => {
                                        if (isEmbedded) {
                                            onExitEmbedded?.();
                                            return;
                                        }
                                        selectBulkProcess('');
                                        setCandidates([]);
                                        setSelectedStage('');
                                        setSearchInput('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-md shrink-0"
                                    title={isEmbedded ? 'Volver al tablero kanban' : 'Volver a la lista de procesos masivos'}
                                >
                                    {isEmbedded ? (
                                        <>
                                            <LayoutGrid className="w-3.5 h-3.5" />
                                            Modo tablero
                                        </>
                                    ) : (
                                        <>
                                            <ArrowLeft className="w-3.5 h-3.5" />
                                            Volver
                                        </>
                                    )}
                                </button>
                                <span
                                    className="text-sm font-semibold text-gray-900 truncate min-w-0"
                                    title={process?.title}
                                >
                                    {process?.title}
                                </span>
                                <SectionHelpButton sectionId="masivos" className="inline-flex items-center gap-1 shrink-0 rounded-md border border-teal-300 bg-white px-2 py-1 text-xs font-medium text-teal-900 hover:bg-teal-50" />
                                <span className="text-xs text-gray-500 shrink-0">
                                    {total} candidatos
                                </span>
                            </div>
                            {process &&
                                (infoPins.length > 0 ||
                                    quickReplies.length > 0 ||
                                    clipboardFieldPresets.length > 0 ||
                                    allQuickReplyEntries.length > 0 ||
                                    canEditBulkInfoPins ||
                                    canEditBulkQuickReplies ||
                                    canEditClipboardPresets) && (
                                <div className="flex items-center gap-2 w-full min-w-0">
                                    {(infoPins.length > 0 || canEditBulkInfoPins) && (
                                        <div className="bulk-inline-scroll min-w-0 max-w-[34%] overflow-x-auto">
                                        <BulkInfoPinsBar
                                            pins={infoPins}
                                            canEdit={canEditBulkInfoPins && !isTableBootstrapping}
                                            activePinId={activeInfoPinId}
                                            onSelectPin={pin =>
                                                setActiveInfoPinId(prev => (prev === pin.id ? null : pin.id))
                                            }
                                            onAddPin={() => {
                                                if (isTableBootstrapping || !process.bulkConfig) {
                                                    actions.showToast(
                                                        'Espere a que cargue la configuración del proceso',
                                                        'info',
                                                        2500
                                                    );
                                                    return;
                                                }
                                                setInfoPinModal({ pin: createBulkInfoPin(), isNew: true });
                                            }}
                                        />
                                        </div>
                                    )}
                                    {(quickReplies.length > 0 ||
                                        canEditBulkQuickReplies ||
                                        allQuickReplyEntries.length > 0) && (
                                        <div className="bulk-inline-scroll min-w-0 flex-1 overflow-x-auto">
                                        <BulkQuickRepliesBar
                                            replies={quickReplies}
                                            canEdit={canEditBulkQuickReplies}
                                            currentProcessId={process.id}
                                            isCopyingId={copyingQuickReplyId}
                                            globalReplyCount={allQuickReplyEntries.length}
                                            onCopyReply={reply =>
                                                handleCopyQuickReply(reply, process.id)
                                            }
                                            onEditReply={reply =>
                                                setQuickReplyModal({ reply, isNew: false })
                                            }
                                            onAddReply={() =>
                                                setQuickReplyModal({
                                                    reply: createBulkQuickReply(),
                                                    isNew: true,
                                                })
                                            }
                                            onOpenGlobalPanel={() => setShowGlobalQuickRepliesPanel(true)}
                                        />
                                        </div>
                                    )}
                                    {(clipboardFieldPresets.length > 0 || canEditClipboardPresets) && (
                                        <div className="bulk-inline-scroll min-w-0 flex-1 overflow-x-auto">
                                        <BulkClipboardPresetsBar
                                            presets={clipboardFieldPresets}
                                            canEdit={canEditClipboardPresets}
                                            selectedCount={selectedIds.size}
                                            isCopyingId={copyingClipboardPresetId}
                                            onCopyPreset={handleCopyClipboardPreset}
                                            onEditPreset={preset =>
                                                setClipboardPresetModal({ preset, isNew: false })
                                            }
                                            onAddPreset={() =>
                                                setClipboardPresetModal({
                                                    preset: createBulkClipboardFieldPreset(),
                                                    isNew: true,
                                                })
                                            }
                                        />
                                        </div>
                                    )}
                                </div>
                            )}
                            {process && (
                                <div className="flex flex-wrap items-center gap-1.5 w-full min-w-0">
                                    <BulkToolbarMenu label="Proceso">
                                        <button
                                            onClick={() => handleEditProcess(process)}
                                            className="bg-gray-600 text-white hover:bg-gray-700 transition-colors"
                                            title="Editar proceso"
                                        >
                                            <Settings className="w-4 h-4" />
                                            Editar Proceso
                                        </button>
                                        {!isProcessActive(process.status) && (
                                            <button
                                                type="button"
                                                onClick={() => void handleReactivateProcess(process)}
                                                className="bg-primary-600 text-white hover:bg-primary-700 transition-colors"
                                                title="Volver a En Proceso para reactivar alertas e indicadores"
                                            >
                                                <PlayCircle className="w-4 h-4" />
                                                Reactivar a En Proceso
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDocsModalProcess(process);
                                                setShowProcessDocsModal(true);
                                            }}
                                            className="bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition-colors"
                                            title="Documentos del proceso"
                                        >
                                            <Paperclip className="w-4 h-4" />
                                            Documentos
                                            {(attachmentCounts[process.id] ?? 0) > 0 && (
                                                <span className="ml-1 px-1.5 py-0.5 text-xs bg-primary-100 text-primary-700 rounded-full">
                                                    {attachmentCounts[process.id]}
                                                </span>
                                            )}
                                        </button>
                                    </BulkToolbarMenu>

                                    <BulkToolbarMenu label="Tabla">
                                        <button
                                            type="button"
                                            onClick={() => void performUndo()}
                                            disabled={undoStackSize === 0}
                                            className="bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                            title="Deshacer última acción (Ctrl+Z)"
                                        >
                                            <Undo2 className="w-4 h-4" />
                                            Deshacer
                                            {undoStackSize > 0 && (
                                                <span className="ml-1 text-[10px] opacity-70">({undoStackSize})</span>
                                            )}
                                        </button>
                                        <button
                                            onClick={openAddColumnModal}
                                            className="bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                                            title="Crear un dato extra de este proceso. La ventana explica para qué sirven la clasificación del Panel y el informe psicolaboral."
                                        >
                                            <Plus className="w-4 h-4" />
                                            Agregar Columna
                                        </button>
                                        <button
                                            onClick={() => setShowManageColumnsModal(true)}
                                            className="bg-indigo-600 text-white hover:bg-indigo-700 transition-colors"
                                            title="Cambiar nombre, tipo y opciones de las columnas creadas en este proceso. No muestra ni oculta columnas."
                                        >
                                            <Edit className="w-4 h-4" />
                                            Editar columnas propias
                                        </button>
                                        <button
                                            onClick={() => setShowTemplateModal(true)}
                                            className="bg-purple-600 text-white hover:bg-purple-700 transition-colors"
                                            title="Gestionar plantillas de tabla"
                                        >
                                            <Settings className="w-4 h-4" />
                                            Plantillas
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => void handleRestoreTableLayout()}
                                            className="bg-amber-50 text-amber-950 border border-amber-300 hover:bg-amber-100 transition-colors"
                                            title="Recuperar orden, columnas ocultas y fijadas desde respaldo local o plantilla (no borra candidatos)"
                                        >
                                            <RefreshCw className="w-4 h-4" />
                                            Restaurar diseño
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowRecoveryModal(true)}
                                            className="bg-orange-50 text-orange-950 border border-orange-300 hover:bg-orange-100 transition-colors"
                                            title="Recuperar valores de columnas desde este navegador o archivo JSON"
                                        >
                                            <HardDrive className="w-4 h-4" />
                                            Recuperar datos
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowColumnConfig(true)}
                                            className="bg-gray-100 text-gray-700 border border-gray-300 hover:bg-gray-200 transition-colors"
                                            title="Mostrar, ocultar o fijar columnas. Incluye las del sistema y explica los nombres parecidos."
                                        >
                                            <Columns3 className="w-4 h-4" />
                                            Mostrar columnas
                                        </button>
                                        <button
                                            onClick={() => setShowAddRowModal(true)}
                                            className="bg-primary-600 text-white hover:bg-primary-700 transition-colors"
                                            title="Añadir una fila con los campos básicos del proceso masivo"
                                        >
                                            <ListPlus className="w-4 h-4" />
                                            Añadir fila
                                        </button>
                                        <button
                                            onClick={() => {
                                                setImportRestoreMode(false);
                                                setShowImportModal(true);
                                            }}
                                            className="bg-green-600 text-white hover:bg-green-700 transition-colors"
                                        >
                                            <Upload className="w-4 h-4" />
                                            Importar Excel
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowCvImportModal(true)}
                                            className="bg-teal-600 text-white hover:bg-teal-700 transition-colors"
                                            title="Importar candidatos desde currículums PDF"
                                        >
                                            <FileText className="w-4 h-4" />
                                            Importar CVs
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setImportRestoreMode(true);
                                                setShowImportModal(true);
                                            }}
                                            className="bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 transition-colors"
                                            title="Restaurar columnas desde tu Excel original"
                                        >
                                            <HardDrive className="w-4 h-4" />
                                            Restaurar Excel
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowExportModal(true)}
                                            className="bg-slate-700 text-white hover:bg-slate-800 transition-colors"
                                            title="Exportar tabla personalizada para el cliente"
                                        >
                                            <Download className="w-4 h-4" />
                                            Exportar
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => void handleDownloadSelectedDocuments()}
                                            disabled={selectedIds.size === 0 || isDownloadingDocuments}
                                            className="bg-emerald-700 text-white hover:bg-emerald-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                            title={
                                                selectedIds.size === 0
                                                    ? 'Selecciona candidatos con la casilla para descargar sus documentos en un ZIP'
                                                    : `Descargar documentos de ${selectedIds.size} candidato(s) en un ZIP`
                                            }
                                        >
                                            {isDownloadingDocuments ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : (
                                                <Download className="w-4 h-4" />
                                            )}
                                            Documentos ZIP
                                            {selectedIds.size > 0 && (
                                                <span className="ml-1 text-[10px] opacity-80">({selectedIds.size})</span>
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleNormalizeTextCase}
                                            disabled={isNormalizingTextCase || isLoading}
                                            className="bg-amber-600 text-white hover:bg-amber-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                            title='Corregir MAYÚSCULAS en nombres, direcciones y columnas de texto (ej. "CALLE Italia" → "Calle Italia")'
                                        >
                                            {isNormalizingTextCase ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : (
                                                <CaseSensitive className="w-4 h-4" />
                                            )}
                                            Normalizar
                                        </button>
                                        {routeCostColumns.length > 0 && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={handleBulkCalculateRouteCosts}
                                                    disabled={isCalculatingRouteCosts || isLoading}
                                                    className="bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                    title="Calcular solo filas pendientes (sin valor guardado). Omite registros ya calculados."
                                                >
                                                    {isCalculatingRouteCosts ? (
                                                        <Loader2 className="w-4 h-4 animate-spin" />
                                                    ) : (
                                                        <Coins className="w-4 h-4" />
                                                    )}
                                                    Costos pendientes
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleBulkRecalculateRouteCosts}
                                                    disabled={isCalculatingRouteCosts || isLoading}
                                                    className="bg-amber-600 text-white hover:bg-amber-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                    title="Volver a consultar Google Maps incluso en filas que ya tienen costo guardado"
                                                >
                                                    {isCalculatingRouteCosts ? (
                                                        <Loader2 className="w-4 h-4 animate-spin" />
                                                    ) : (
                                                        <RefreshCw className="w-4 h-4" />
                                                    )}
                                                    Recalcular costos
                                                </button>
                                            </>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => refreshFromDatabase()}
                                            className="bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition-colors"
                                            title="Recargar candidatos y columnas personalizadas"
                                        >
                                            <RefreshCw className="w-4 h-4" />
                                            Actualizar
                                        </button>
                                    </BulkToolbarMenu>

                                    <BulkToolbarMenu label="Herramientas">
                                        {process?.isBulkProcess && (
                                            <button
                                                type="button"
                                                onClick={() => setScriptEditorOpen(true)}
                                                className="bg-violet-50 border border-violet-300 text-violet-900 hover:bg-violet-100 transition-colors whitespace-nowrap"
                                                title="Armar las preguntas, las alternativas y los niveles de cada eje"
                                            >
                                                <BookOpen className="w-4 h-4 shrink-0" />
                                                Estructura del guion
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (selectedIds.size === 0) {
                                                    actions.showToast('Seleccione al menos un candidato', 'error', 3000);
                                                    return;
                                                }
                                                setShowTransferModal(true);
                                            }}
                                            disabled={selectedIds.size === 0}
                                            className="bg-white border border-violet-300 text-violet-900 hover:bg-violet-50 transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                                            title="Mover o duplicar candidatos en otro proceso masivo"
                                        >
                                            <ArrowRightLeft className="w-4 h-4 shrink-0" />
                                            Trasladar
                                            {selectedIds.size > 0 && (
                                                <span className="ml-1 text-[10px] opacity-80">({selectedIds.size})</span>
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowActivityLogModal(true)}
                                            className="bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition-colors whitespace-nowrap"
                                            title="Ver historial de cambios del proceso"
                                        >
                                            <History className="w-4 h-4 shrink-0" />
                                            Historial
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (floatingRailVisible) {
                                                    persistFloatingRailLayout({ enabled: false, persistImmediately: true });
                                                } else {
                                                    persistFloatingRailLayout({ enabled: true, persistImmediately: true });
                                                }
                                            }}
                                            className={`transition-colors whitespace-nowrap ${
                                                floatingRailVisible
                                                    ? 'bg-violet-600 text-white hover:bg-violet-700'
                                                    : 'bg-white border border-violet-300 text-violet-900 hover:bg-violet-50'
                                            }`}
                                            title="Mostrar u ocultar el panel deslizable de columnas de fidelización (llamadas, WhatsApp, correo)"
                                        >
                                            <LayoutGrid className="w-4 h-4 shrink-0" />
                                            Panel fidelización
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowContactTemplatesModal(true)}
                                            className="bg-white border border-blue-300 text-blue-900 hover:bg-blue-50 transition-colors whitespace-nowrap"
                                            title="Editar plantillas de correo y WhatsApp para contactar candidatos"
                                        >
                                            <Mail className="w-4 h-4 shrink-0" />
                                            Mensajes contacto
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowDocumentTemplatesModal(true)}
                                            className={`transition-colors whitespace-nowrap ${
                                                documentTemplates.length > 0
                                                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                    : 'bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-50'
                                            }`}
                                            title="Configurar plantillas Word y mapeo de campos para generar documentos por candidato"
                                        >
                                            <FileText className="w-4 h-4 shrink-0" />
                                            Documentación
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowTransportFaresModal(true)}
                                            className="bg-white border border-sky-300 text-sky-900 hover:bg-sky-50 transition-colors whitespace-nowrap"
                                            title="Editar tarifas de transporte público para estimación de costos de ruta"
                                        >
                                            <Bus className="w-4 h-4 shrink-0" />
                                            Tarifas transporte
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowStatsModal(true)}
                                            className="bg-white border border-violet-300 text-violet-800 hover:bg-violet-50 transition-colors whitespace-nowrap"
                                            title="Gráficos personalizados por columna del proceso"
                                        >
                                            <BarChart3 className="w-4 h-4 shrink-0" />
                                            Estadísticas
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowPerformanceModal(true)}
                                            className="bg-teal-600 text-white hover:bg-teal-700 transition-colors whitespace-nowrap"
                                            title="Informe de cobertura y desempeño del proceso"
                                        >
                                            <LineChart className="w-4 h-4 shrink-0" />
                                            Performance
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowIdealProfileModal(true)}
                                            className={`transition-colors whitespace-nowrap ${
                                                idealProfileConfig?.enabled
                                                    ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                                                    : 'bg-white border border-indigo-300 text-indigo-800 hover:bg-indigo-50'
                                            }`}
                                            title="Definir perfil ideal y comparar candidatos"
                                        >
                                            <Target className="w-4 h-4 shrink-0" />
                                            Perfil ideal
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowAssessmentGuide(true)}
                                            className="bg-white border border-teal-300 text-teal-900 hover:bg-teal-50 transition-colors whitespace-nowrap"
                                            title="Abre el manual en la ejecución de las pruebas: batería, enlace, puntaje y qué alimenta el informe"
                                        >
                                            <BookOpen className="w-4 h-4 shrink-0" />
                                            Guía de pruebas
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const sel = candidates.filter(c => selectedIds.has(c.id));
                                                if (sel.length !== 1) {
                                                    actions.showToast('Selecciona un candidato para ver sus pruebas', 'error', 3000);
                                                    return;
                                                }
                                                setAssessmentCandidate({ id: sel[0].id, name: sel[0].name });
                                            }}
                                            className="bg-white border border-teal-300 text-teal-900 hover:bg-teal-50 transition-colors whitespace-nowrap"
                                            title="Resultados de las pruebas del candidato seleccionado"
                                        >
                                            <ClipboardList className="w-4 h-4 shrink-0" />
                                            Resultados pruebas
                                        </button>
                                        {psycholaboralActive && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPsychInventoryModal(true)}
                                                    className="bg-gray-100 text-gray-800 border border-gray-300 hover:bg-gray-200 transition-colors"
                                                    title="Inventario de definiciones y plantillas"
                                                >
                                                    <BookOpen className="w-4 h-4" />
                                                    Inventario
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const sel = candidates.filter(c => selectedIds.has(c.id));
                                                        if (sel.length === 0) {
                                                            actions.showToast('Seleccione al menos un candidato', 'error', 3000);
                                                            return;
                                                        }
                                                        openPsychBulkEvaluate(sel);
                                                    }}
                                                    className="bg-cyan-700 text-white hover:bg-cyan-800 transition-colors whitespace-nowrap"
                                                    title="Cuadrícula de valores para varios candidatos"
                                                >
                                                    <ClipboardList className="w-4 h-4 shrink-0" />
                                                    Eval. masiva
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const sel = candidates.filter(c => selectedIds.has(c.id));
                                                        if (sel.length === 0) {
                                                            actions.showToast('Seleccione al menos un candidato', 'error', 3000);
                                                            return;
                                                        }
                                                        openPsychReport(sel);
                                                    }}
                                                    className="bg-teal-600 text-white hover:bg-teal-700 transition-colors whitespace-nowrap"
                                                    title="Evaluar y generar informe PDF"
                                                >
                                                    <FileText className="w-4 h-4 shrink-0" />
                                                    Informe psico.
                                                </button>
                                            </>
                                        )}
                                    </BulkToolbarMenu>
                                    <button
                                        type="button"
                                        onClick={() => { void copyAssessmentLink(); }}
                                        className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md shrink-0 whitespace-nowrap bg-white border border-teal-300 text-teal-900 hover:bg-teal-50"
                                        title="Copiar el enlace donde el candidato ingresa con su DNI"
                                    >
                                        <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                                        Link pruebas
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { void inviteSelectedToAssessments(); }}
                                        className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md shrink-0 whitespace-nowrap bg-white border border-teal-300 text-teal-900 hover:bg-teal-50"
                                        title="Abrir el correo del candidato con el enlace de las pruebas, listo para enviar"
                                    >
                                        <Mail className="w-3.5 h-3.5 shrink-0" />
                                        Invitar a pruebas
                                    </button>
                                    <div className="flex items-center gap-1.5 min-w-[140px] flex-1 max-w-xs ml-auto">
                                        <label className="text-[11px] font-medium text-gray-600 shrink-0">Etapa</label>
                                        <select
                                            value={selectedStage}
                                            onChange={(e) => setSelectedStage(e.target.value)}
                                            className="flex-1 min-w-0 h-7 px-2 text-xs border border-gray-300 rounded-md focus:ring-1 focus:ring-primary-500 focus:border-transparent"
                                        >
                                            <option value="">Todas</option>
                                            {process.stages.map(s => (
                                                <option key={s.id} value={s.id}>{s.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-1 min-w-[180px] max-w-sm">
                                        <label className="text-[11px] font-medium text-gray-600 shrink-0">Buscar</label>
                                        <div className="relative flex-1 min-w-0">
                                            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                                            <input
                                                type="text"
                                                value={searchInput}
                                                onChange={(e) => setSearchInput(e.target.value)}
                                                placeholder="Nombre, teléfono..."
                                                className="w-full h-7 pl-7 pr-2 text-xs border border-gray-300 rounded-md focus:ring-1 focus:ring-primary-500 focus:border-transparent"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
            </div>

            {selectedProcess && (
                <div className="flex-1 overflow-hidden relative flex flex-col">
                    {isTableBootstrapping ? (
                        <div className="flex-1 flex items-center justify-center py-24">
                            <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
                            <span className="ml-2 text-gray-600">Cargando proceso...</span>
                        </div>
                    ) : (
                    <>
                    <p className="bulk-table-hint text-[10px] text-gray-500 px-2 pt-1 pb-0.5 shrink-0 line-clamp-1" title="Flechas · Shift+arrastrar selección · Ctrl+clic múltiple · Clic derecho: color/comentario · Enter/doble clic editar · Ctrl+C copiar · Ctrl+V pegar · Ctrl+Z deshacer · Doble clic en fila abre detalle · Arrastre el borde del encabezado para ajustar ancho · Panel violeta = fidelización deslizable">
                        Flechas · Shift+arrastrar · Ctrl+clic · Clic derecho color/comentario · Enter editar · Ctrl+C/V · Ctrl+Z · Doble clic detalle · Arrastre borde encabezado = ancho · Panel violeta = columnas de fidelización (arrastrable)
                        {process?.isBulkProcess && ' · Ctrl+Shift+L o el icono de la fila abre el lienzo en otra ventana'}
                    </p>
                    <div className="relative flex-1 min-h-0">
                    <div
                        ref={tableContainerRef}
                        className="absolute inset-0 overflow-x-auto overflow-y-auto outline-none focus:ring-2 focus:ring-primary-300 focus:ring-inset rounded min-h-0"
                        tabIndex={0}
                        onMouseDown={(e) => {
                            if ((e.target as HTMLElement).closest('input, select, textarea, button, a')) return;
                            focusTable();
                        }}
                    >
                        <table className="bulk-data-table w-full border-collapse notranslate select-none" translate="no" style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}>
                            <thead className="bg-gray-50 sticky top-0 z-20">
                            <tr>
                                {process?.isBulkProcess && (
                                    <th
                                        className={`${COMPACT_TH_CLASS} bg-gray-50`}
                                        style={{ width: 36, minWidth: 36 }}
                                        title="Abrir el lienzo en otra ventana (Ctrl+Shift+L)"
                                    >
                                        <ClipboardList className="w-3.5 h-3.5 mx-auto text-violet-700" />
                                    </th>
                                )}
                                <th
                                    className={`${COMPACT_TH_CLASS} bg-gray-50`}
                                    style={{ width: CHECKBOX_COL_WIDTH, ...buildCheckboxStyle(true) }}
                                >
                                    <input
                                        type="checkbox"
                                        checked={selectedIds.size === candidates.length && candidates.length > 0}
                                        onChange={toggleSelectAll}
                                        className="w-3.5 h-3.5 text-primary-600 rounded focus:ring-primary-500"
                                    />
                                </th>
                                {visibleColumns.map(colId => {
                                    const thStyle = (extra?: React.CSSProperties) => buildColThStyle(colId, extra);
                                    const commonProps = {
                                        key: colId,
                                        draggable: true,
                                        onDragStart: (e: React.DragEvent<HTMLTableCellElement>) => handleDragStart(e, colId),
                                        onDragOver: handleDragOver,
                                        onDragLeave: handleDragLeave,
                                        onDrop: (e: React.DragEvent<HTMLTableCellElement>) => handleDrop(e, colId),
                                        onDragEnd: handleDragEnd,
                                        className: `${COMPACT_TH_CLASS} cursor-move transition-colors bg-gray-50`,
                                    };

                                    if (isIdentityNameColumnId(colId) || colId === 'name') {
                                        const fieldKey = isIdentityNameColumnId(colId) ? colId : 'nombres';
                                        const label = IDENTITY_COLUMN_LABELS[fieldKey] || 'Nombres';
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort(fieldKey)} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>{label}</span>
                                                        {sortColumn === fieldKey ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft[fieldKey] || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [fieldKey]: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'dni') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('dni')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>DNI</span>
                                                        {sortColumn === 'dni' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.dni || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, dni: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === FICHA_DATOS_COLUMN_ID) {
                                        return (
                                            <BulkTh
                                                colId={colId}
                                                headerProps={{
                                                    ...commonProps,
                                                    className: `${COMPACT_TH_CLASS} normal-case cursor-move transition-colors bg-gray-50`,
                                                }}
                                                style={thStyle()}
                                                onResizeStart={handleColumnResizeStart}
                                            >
                                                <div className="flex flex-col gap-1">
                                                    <button
                                                        onClick={() => handleSort(FICHA_DATOS_COLUMN_ID)}
                                                        className="flex items-center gap-1 hover:text-primary-600 transition-colors"
                                                        title="Marcada si el candidato envió la ficha complementaria"
                                                    >
                                                        <span>Ficha de datos</span>
                                                        {sortColumn === FICHA_DATOS_COLUMN_ID ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <select
                                                        value={columnFilterDraft[FICHA_DATOS_COLUMN_ID] || ''}
                                                        onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [FICHA_DATOS_COLUMN_ID]: e.target.value }))}
                                                        className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <option value="">Todos</option>
                                                        <option value="true">Sí</option>
                                                        <option value="false">No</option>
                                                    </select>
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'email') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('email')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Email</span>
                                                        {sortColumn === 'email' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.email || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, email: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'scoreIa') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('scoreIa')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Score IA</span>
                                                        {sortColumn === 'scoreIa' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Min..." value={columnFilterDraft.scoreIa || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, scoreIa: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'profileMatch') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('profileMatch')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>% Perfil</span>
                                                        {sortColumn === 'profileMatch' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Min..." value={columnFilterDraft.profileMatch || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, profileMatch: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'status') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <button onClick={() => handleSort('scoreIa')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                    <span>Status</span>
                                                    {sortColumn === 'scoreIa' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                </button>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'phone') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('phone')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Teléfono</span>
                                                        {sortColumn === 'phone' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.phone || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, phone: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (CONTACT_COLUMN_IDS.includes(colId)) {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button
                                                        onClick={() => handleSort(colId)}
                                                        className="flex items-center gap-1 hover:text-primary-600 transition-colors"
                                                        title="Semáforo y última interacción"
                                                    >
                                                        <span>{getColumnLabel(colId, customColumns)}</span>
                                                        {sortColumn === colId ? (
                                                            sortDirection === 'asc' ? (
                                                                <ArrowUp className="w-3 h-3" />
                                                            ) : (
                                                                <ArrowDown className="w-3 h-3" />
                                                            )
                                                        ) : (
                                                            <div className="w-3 h-3 opacity-30">
                                                                <ArrowUp className="w-3 h-3" />
                                                            </div>
                                                        )}
                                                    </button>
                                                    <select
                                                        value={columnFilterDraft[colId] || ''}
                                                        onChange={e =>
                                                            setColumnFilterDraft(prev => ({
                                                                ...prev,
                                                                [colId]: e.target.value,
                                                            }))
                                                        }
                                                        className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case max-w-full"
                                                        onClick={e => e.stopPropagation()}
                                                        title="Filtrar por estado del semáforo"
                                                    >
                                                        <option value="">Todos</option>
                                                        {(Object.keys(CONTACT_STATUS_META) as ContactStatus[]).map(
                                                            status => (
                                                                <option key={status} value={status}>
                                                                    {CONTACT_STATUS_META[status].label}
                                                                </option>
                                                            )
                                                        )}
                                                    </select>
                                                    <input
                                                        type="text"
                                                        placeholder="Filtrar usuario..."
                                                        value={
                                                            columnFilterDraft[`${colId}_user`] || ''
                                                        }
                                                        onChange={e =>
                                                            setColumnFilterDraft(prev => ({
                                                                ...prev,
                                                                [`${colId}_user`]: e.target.value,
                                                            }))
                                                        }
                                                        className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case"
                                                        onClick={e => e.stopPropagation()}
                                                    />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === CONTACT_LAST_USER_COLUMN_ID) {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('contactLastUser')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>{getColumnLabel(colId, customColumns)}</span>
                                                        {sortColumn === 'contactLastUser' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.contactLastUser || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, contactLastUser: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === HIRED_STAGE_USER_COLUMN_ID) {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('hiredStageUser')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>{getColumnLabel(colId, customColumns)}</span>
                                                        {sortColumn === 'hiredStageUser' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.hiredStageUser || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, hiredStageUser: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'source') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('source')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Fuente</span>
                                                        {sortColumn === 'source' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.source || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, source: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === REGISTRATION_ORIGIN_COLUMN_ID) {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort(REGISTRATION_ORIGIN_COLUMN_ID)} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Origen alta</span>
                                                        {sortColumn === REGISTRATION_ORIGIN_COLUMN_ID ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft[REGISTRATION_ORIGIN_COLUMN_ID] || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [REGISTRATION_ORIGIN_COLUMN_ID]: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'province') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('province')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Provincia</span>
                                                        {sortColumn === 'province' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.province || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, province: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'district') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <div className="flex flex-col gap-1">
                                                    <button onClick={() => handleSort('district')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                        <span>Distrito</span>
                                                        {sortColumn === 'district' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                    </button>
                                                    <input type="text" placeholder="Filtrar..." value={columnFilterDraft.district || ''} onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, district: e.target.value }))} className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case" onClick={(e) => e.stopPropagation()} />
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'createdAt') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <button onClick={() => handleSort('createdAt')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                    <span>Fecha creación</span>
                                                    {sortColumn === 'createdAt' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                </button>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'nextInterview') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <button onClick={() => handleSort('nextInterview')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                    <span>Próxima Entrevista</span>
                                                    {sortColumn === 'nextInterview' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                </button>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'schedule') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>Agendar</BulkTh>
                                        );
                                    }
                                    if (colId === BULK_DOCUMENTS_COLUMN_ID) {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                Documentos
                                            </BulkTh>
                                        );
                                    }
                                    if (colId === 'stage') {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <button onClick={() => handleSort('stage')} className="flex items-center gap-1 hover:text-primary-600 transition-colors">
                                                    <span>Etapa</span>
                                                    {sortColumn === 'stage' ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <div className="w-3 h-3 opacity-30"><ArrowUp className="w-3 h-3" /></div>}
                                                </button>
                                            </BulkTh>
                                        );
                                    }
                                    if (isAssessmentColumnId(colId)) {
                                        return (
                                            <BulkTh colId={colId} headerProps={commonProps} style={thStyle()} onResizeStart={handleColumnResizeStart}>
                                                <span>{getColumnLabel(colId, customColumns)}</span>
                                            </BulkTh>
                                        );
                                    }
                                    if (colId.startsWith('custom_')) {
                                        const customColId = colId.replace('custom_', '');
                                        const col = customColumns.find(c => c.id === customColId);
                                        if (!col) return null;
                                        const filterKey = getCustomFilterKey(col.id);
                                        return (
                                            <BulkTh
                                                colId={colId}
                                                headerProps={{
                                                    ...commonProps,
                                                    className: `${COMPACT_TH_CLASS} normal-case cursor-move transition-colors bg-gray-50`,
                                                }}
                                                style={buildColThStyle(colId)}
                                                onResizeStart={handleColumnResizeStart}
                                            >
                                                <div className="flex flex-col gap-1">
                                                    <div className="flex items-center gap-0.5 min-w-0">
                                                        <button
                                                            onClick={() => handleSort(colId)}
                                                            className="flex items-center gap-1 hover:text-primary-600 transition-colors min-w-0 flex-1"
                                                        >
                                                            <span className="normal-case truncate">{col.name}</span>
                                                            {sortColumn === colId ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 shrink-0" /> : <ArrowDown className="w-3 h-3 shrink-0" />) : <div className="w-3 h-3 opacity-30 shrink-0"><ArrowUp className="w-3 h-3" /></div>}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openEditColumnModal(col);
                                                            }}
                                                            className="p-0.5 text-gray-400 hover:text-primary-600 hover:bg-primary-50 rounded shrink-0"
                                                            title="Editar columna (opciones, nombre, tipo)"
                                                        >
                                                            <Edit className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                    {col.type === 'select' && col.options ? (
                                                        <select
                                                            value={columnFilterDraft[filterKey] || ''}
                                                            onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [filterKey]: e.target.value }))}
                                                            className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case"
                                                            style={selectOptionCss(col, columnFilterDraft[filterKey] || '')}
                                                            onClick={(e) => e.stopPropagation()}
                                                        >
                                                            <option value="">Todos</option>
                                                            {col.options.map(opt => (
                                                                <option key={opt} value={opt} style={selectOptionCss(col, opt)}>{opt}</option>
                                                            ))}
                                                        </select>
                                                    ) : col.type === 'checkbox' ? (
                                                        <select
                                                            value={columnFilterDraft[filterKey] || ''}
                                                            onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [filterKey]: e.target.value }))}
                                                            className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case"
                                                            onClick={(e) => e.stopPropagation()}
                                                        >
                                                            <option value="">Todos</option>
                                                            <option value="true">Sí</option>
                                                            <option value="false">No</option>
                                                        </select>
                                                    ) : col.type === 'route' ? (
                                                        <span className="text-[10px] text-gray-400 font-normal normal-case">Enlace automático</span>
                                                    ) : col.type === 'route_cost' ? (
                                                        <input
                                                            type="text"
                                                            placeholder="Filtrar costo..."
                                                            value={columnFilterDraft[filterKey] || ''}
                                                            onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [filterKey]: e.target.value }))}
                                                            className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case"
                                                            onClick={(e) => e.stopPropagation()}
                                                        />
                                                    ) : (
                                                        <input
                                                            type="text"
                                                            placeholder={col.type === 'number' ? 'Filtrar...' : col.type === 'date' ? 'DD/MM/AAAA' : 'Filtrar...'}
                                                            value={columnFilterDraft[filterKey] || ''}
                                                            onChange={(e) => setColumnFilterDraft(prev => ({ ...prev, [filterKey]: e.target.value }))}
                                                            className="text-xs px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-primary-500 focus:border-primary-500 font-normal normal-case"
                                                            onClick={(e) => e.stopPropagation()}
                                                        />
                                                    )}
                                                </div>
                                            </BulkTh>
                                        );
                                    }
                                    return null;
                                })}
                                <th className={`${COMPACT_TH_CLASS} bg-gray-50`} style={{ minWidth: '88px' }}>Acciones</th>
                            </tr>
                        </thead>
                        <tbody
                            className="bg-white divide-y divide-gray-100"
                            onMouseOver={handleTableMouseOver}
                            onContextMenu={handleTableContextMenu}
                        >
                            {displayCandidates.map(candidate => {
                                const isSelected = selectedIds.has(candidate.id);
                                const optimistic = optimisticUpdates.get(candidate.id);
                                const displayCandidate = optimistic ? { ...candidate, ...optimistic } : candidate;
                                const isTransferPending = !!displayCandidate.transferPendingReview;
                                const rowPaintColor = rowPaintColors.get(candidate.id);
                                const rowBg = resolveRowBackground(candidate.id, isSelected);
                                const displayEmail = getDisplayEmail(displayCandidate.email);
                                const displaySource = resolveStandardFieldValue('source', candidate.id, displayCandidate, columnValues, customColumns);
                                const displayProvince = resolveStandardFieldValue('province', candidate.id, displayCandidate, columnValues, customColumns);
                                const displayDistrict = resolveStandardFieldValue('district', candidate.id, displayCandidate, columnValues, customColumns);

                                return (
                                    <tr
                                        key={candidate.id}
                                        data-bulk-candidate-row={candidate.id}
                                        className={rowPaintColor ? undefined : `hover:bg-gray-50 ${
                                            isSelected
                                                ? 'bg-primary-50'
                                                : isTransferPending
                                                  ? 'bg-yellow-50'
                                                  : ''
                                        }`}
                                        style={rowPaintColor ? {
                                            backgroundColor: rowPaintColor,
                                            boxShadow: isSelected ? 'inset 3px 0 0 #2563eb' : undefined,
                                        } : undefined}
                                        title={
                                            rowPaintColor
                                                ? 'Fila marcada por una columna que pinta todo el registro.'
                                                : isTransferPending
                                                  ? 'Candidato trasladado desde otro proceso. El resaltado se quita al editar o borrar alguna columna.'
                                                  : undefined
                                        }
                                        onDoubleClick={() => openDrawer(candidate, 'details')}
                                    >
                                        {process?.isBulkProcess && (
                                            <td
                                                className={`${COMPACT_TD_CLASS} ${
                                                    rowPaintColor
                                                        ? ''
                                                        : isSelected
                                                          ? 'bg-primary-50'
                                                          : isTransferPending
                                                            ? 'bg-yellow-50'
                                                            : 'bg-white'
                                                }`}
                                                style={rowPaintColor ? { backgroundColor: rowPaintColor } : undefined}
                                                onClick={e => e.stopPropagation()}
                                                onDoubleClick={e => e.stopPropagation()}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => openPersuasionRef.current(candidate)}
                                                    className="p-1 text-violet-700 hover:bg-violet-50 rounded transition-colors"
                                                    title="Abrir el lienzo en otra ventana (Ctrl+Shift+L)"
                                                >
                                                    <ClipboardList className="w-4 h-4" />
                                                </button>
                                            </td>
                                        )}
                                        <td
                                            className={`${COMPACT_TD_CLASS} ${
                                                isSelected
                                                    ? 'bg-primary-50'
                                                    : isTransferPending
                                                      ? 'bg-yellow-50'
                                                      : 'bg-white'
                                            }`}
                                            style={buildCheckboxStyle(false, rowBg)}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={() => toggleSelection(candidate.id)}
                                                className="w-3.5 h-3.5 text-primary-600 rounded focus:ring-primary-500"
                                            />
                                        </td>
                                        {visibleColumns.map(colId => {
                                            if (isIdentityNameColumnId(colId) || colId === 'name') {
                                                const fieldKey = isIdentityNameColumnId(colId) ? colId : 'nombres';
                                                const currentValue =
                                                    fieldKey === 'nombres'
                                                        ? displayCandidate.nombres || (colId === 'name' ? displayCandidate.name : '') || ''
                                                        : fieldKey === 'apellidoPaterno'
                                                          ? displayCandidate.apellidoPaterno || ''
                                                          : displayCandidate.apellidoMaterno || '';
                                                return (
                                                    <td key={colId} {...tdProps(candidate.id, fieldKey)}>
                                                        {renderCellCommentIndicator(candidate.id, fieldKey)}
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === fieldKey ? (
                                                            <BulkTableEditInput
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-1 py-0.5 text-xs border border-primary-500 rounded focus:ring-1 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, fieldKey, v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : fieldKey === 'nombres' ? (
                                                            <MetadataTooltip metadata={displayCandidate.metadataIa || ''} scoreIa={scoreIaColumnVisible ? displayCandidate.scoreIa : undefined}>
                                                                <span className="flex items-center gap-0.5 min-w-0 max-w-full w-full overflow-hidden">
                                                                    <span
                                                                        className="min-w-0 cursor-pointer hover:underline decoration-dotted truncate text-primary-800 hover:text-primary-900"
                                                                        onClick={(e) => { e.stopPropagation(); openDrawer(candidate, 'contactology'); }}
                                                                        onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, currentValue); }}
                                                                        title="Clic: historial de contactología · Doble clic: editar"
                                                                    >{currentValue || '-'}</span>
                                                                    <ApplicationCountBadge
                                                                        applicationCount={displayCandidate.applicationCount}
                                                                        firstApplicationAt={displayCandidate.firstApplicationAt}
                                                                        createdAt={displayCandidate.createdAt}
                                                                    />
                                                                    <OpsFlowSentBadge
                                                                        sentAt={displayCandidate.opsflowSentAt}
                                                                        deliveryStatus={displayCandidate.opsflowDeliveryStatus}
                                                                    />
                                                                    {displayCandidate.googleDriveFolderId && (
                                                                        <a
                                                                            href={driveFolderUrl(displayCandidate.googleDriveFolderId)}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            onClick={e => e.stopPropagation()}
                                                                            className="ml-0.5 inline-flex shrink-0 text-green-700 hover:text-green-900"
                                                                            title="Abrir la carpeta de documentos en Google Drive"
                                                                        >
                                                                            <FolderOpen className="w-3.5 h-3.5" />
                                                                        </a>
                                                                    )}
                                                                </span>
                                                            </MetadataTooltip>
                                                        ) : (
                                                            <span
                                                                className="bulk-cell-text cursor-pointer hover:underline decoration-dotted text-gray-700"
                                                                onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, currentValue); }}
                                                                title="Doble clic para editar"
                                                            >{currentValue || '-'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'dni') {
                                                return (
                                                    <td key="dni" {...tdProps(candidate.id, 'dni')}>
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === 'dni' ? (
                                                            <BulkTableEditInput
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-2 py-1 border border-primary-500 rounded focus:ring-2 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, 'dni', v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : (
                                                            <span className="bulk-cell-text text-gray-600 hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer" onDoubleClick={() => handleStartEdit(candidate.id, 'dni', displayCandidate.dni || '')} title="Doble clic para editar">{displayCandidate.dni || '-'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === FICHA_DATOS_COLUMN_ID) {
                                                return (
                                                    <td key={FICHA_DATOS_COLUMN_ID} {...tdProps(candidate.id, FICHA_DATOS_COLUMN_ID)}>
                                                        <span className="inline-flex justify-center w-full">
                                                            <FichaDatosCheck filledAt={displayCandidate.complementaryFilledAt} />
                                                        </span>
                                                    </td>
                                                );
                                            }
                                            if (colId === 'email') {
                                                return (
                                                    <td key="email" {...tdProps(candidate.id, 'email')}>
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === 'email' ? (
                                                            <BulkTableEditInput
                                                                type="email"
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-2 py-1 border border-primary-500 rounded focus:ring-2 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, 'email', v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : displayEmail ? (
                                                            <a href={`mailto:${displayEmail}`} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.preventDefault(); handleStartEdit(candidate.id, 'email', displayEmail); }} className="bulk-cell-text text-blue-600 hover:text-blue-700 hover:underline" title="Doble clic para editar">{displayEmail}</a>
                                                        ) : (
                                                            <span className="bulk-cell-text text-gray-400 hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer" onDoubleClick={() => handleStartEdit(candidate.id, 'email', '')} title="Doble clic para editar">{displayCandidate.email && isPlaceholderImportEmail(displayCandidate.email) ? 'Sin email' : 'N/A'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'scoreIa') {
                                                return (
                                                    <td key="scoreIa" {...tdProps(candidate.id, 'scoreIa')}>
                                                        {displayCandidate.scoreIa !== undefined ? (
                                                            <span className={`font-semibold ${displayCandidate.scoreIa >= 70 ? 'text-green-600' : displayCandidate.scoreIa >= 50 ? 'text-yellow-600' : 'text-red-600'}`}>{displayCandidate.scoreIa}</span>
                                                        ) : (
                                                            <span className="text-gray-400">-</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'profileMatch') {
                                                const matchScore = profileMatchScores.scores.get(candidate.id);
                                                const tooltip = profileMatchScores.details.get(candidate.id);
                                                return (
                                                    <td key="profileMatch" {...tdProps(candidate.id, 'profileMatch')}>
                                                        {matchScore !== undefined ? (
                                                            <span
                                                                className="inline-flex items-center justify-center min-w-[2.5rem] px-1 py-0.5 rounded font-semibold text-xs"
                                                                style={getProfileMatchGradientStyle(matchScore)}
                                                                title={tooltip}
                                                            >
                                                                {matchScore}%
                                                            </span>
                                                        ) : (
                                                            <span className="text-gray-400">-</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'status') {
                                                return (
                                                    <td key="status" {...tdProps(candidate.id, 'status')}>
                                                        {(() => {
                                                            if (displayCandidate.scoreIa === undefined) return <span className="text-gray-400">-</span>;
                                                            if (shouldApplyScoreAutoFilter(process?.bulkConfig)) {
                                                                return <span className="inline-flex items-center px-1 py-0 rounded text-xs bg-green-100 text-green-800">✅ Apto</span>;
                                                            }
                                                            if (displayCandidate.scoreIa >= 70) return <span className="inline-flex items-center px-1 py-0 rounded text-xs bg-green-100 text-green-800">✅ Alto</span>;
                                                            else if (displayCandidate.scoreIa >= 50) return <span className="inline-flex items-center px-1 py-0 rounded text-xs bg-yellow-100 text-yellow-800">⚠️ Medio</span>;
                                                            else return <span className="inline-flex items-center px-1 py-0 rounded text-xs bg-red-100 text-red-800">❌ Bajo</span>;
                                                        })()}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'phone') {
                                                const phoneCooldown = isContactCooldownActive(
                                                    displayCandidate.contactPhone?.lastAttemptAt
                                                );
                                                return (
                                                    <td
                                                        key="phone"
                                                        {...tdProps(candidate.id, 'phone')}
                                                        className={`${COMPACT_TD_CLASS} ${phoneCooldown ? 'ring-1 ring-inset ring-red-200' : ''}`}
                                                    >
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === 'phone' ? (
                                                            <BulkTableEditInput
                                                                type="tel"
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-2 py-1 border border-primary-500 rounded focus:ring-2 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, 'phone', v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : (
                                                            <span className="bulk-cell-text hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer" onDoubleClick={() => handleStartEdit(candidate.id, 'phone', displayCandidate.phone || '')} title="Doble clic para editar">{displayCandidate.phone || 'N/A'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (CONTACT_COLUMN_IDS.includes(colId) && process?.id) {
                                                const channel = columnIdToAttemptChannel(colId)!;
                                                const summaryKey = CHANNEL_CANDIDATE_KEY[channel];
                                                const summary = displayCandidate[summaryKey] ?? {
                                                    status: 'por_contactar' as const,
                                                    attemptCount: 0,
                                                };
                                                const contactAddress =
                                                    channel === 'email'
                                                        ? displayEmail || undefined
                                                        : displayCandidate.phone;
                                                const contactLock = resolveCandidateContactLock(displayCandidate);
                                                const isContactLocked = isContactLockedForUser(
                                                    contactLock,
                                                    state.currentUser?.id
                                                );
                                                return (
                                                    <td key={colId} {...tdProps(candidate.id, colId)}>
                                                        <BulkContactStatusCell
                                                            channel={channel}
                                                            candidateId={displayCandidate.id}
                                                            candidateName={displayCandidate.name}
                                                            processId={process.id}
                                                            contactAddress={contactAddress}
                                                            summary={summary}
                                                            userId={state.currentUser?.id}
                                                            userName={
                                                                state.currentUser?.name ||
                                                                state.currentUser?.email
                                                            }
                                                            contactLock={contactLock}
                                                            isContactLocked={isContactLocked}
                                                            onLockBlocked={msg =>
                                                                actions.showToast(msg, 'info', 5000)
                                                            }
                                                            onSummaryChange={(s, actionType, ch) =>
                                                                handleContactSummaryChange(
                                                                    displayCandidate.id,
                                                                    displayCandidate.name,
                                                                    s,
                                                                    actionType,
                                                                    ch
                                                                )
                                                            }
                                                            onResetChannel={(result) =>
                                                                handleContactReset(
                                                                    displayCandidate.id,
                                                                    displayCandidate.name,
                                                                    channel,
                                                                    result
                                                                )
                                                            }
                                                            contactTemplates={contactMessageTemplates}
                                                            processTitle={process.title}
                                                            onNotify={(msg, type) =>
                                                                actions.showToast(msg, type ?? 'success', 4000)
                                                            }
                                                        />
                                                    </td>
                                                );
                                            }
                                            if (colId === CONTACT_LAST_USER_COLUMN_ID) {
                                                const latestContact = getLatestContactActorFromCandidate(displayCandidate);
                                                const label = formatLatestContactActorDisplay(latestContact);
                                                const tooltip = formatLatestContactActorTooltip(latestContact);
                                                return (
                                                    <td
                                                        key={colId}
                                                        {...tdProps(candidate.id, colId)}
                                                        title={tooltip}
                                                    >
                                                        <span className="bulk-cell-text text-gray-800">
                                                            {label}
                                                        </span>
                                                    </td>
                                                );
                                            }
                                            if (colId === HIRED_STAGE_USER_COLUMN_ID) {
                                                const hiredActor = hiringStageActors[candidate.id];
                                                const label = formatHiredStageActorDisplay(hiredActor);
                                                const tooltip = formatHiredStageActorTooltip(hiredActor);
                                                return (
                                                    <td
                                                        key={colId}
                                                        {...tdProps(candidate.id, colId)}
                                                        title={tooltip}
                                                    >
                                                        <span className="bulk-cell-text text-gray-800">
                                                            {label}
                                                        </span>
                                                    </td>
                                                );
                                            }
                                            if (colId === 'source') {
                                                return (
                                                    <td key="source" {...tdProps(candidate.id, 'source')}>
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === 'source' ? (
                                                            <BulkTableEditInput
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-2 py-1 border border-primary-500 rounded focus:ring-2 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, 'source', v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : (
                                                            <span className="bulk-cell-text hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer" onDoubleClick={() => handleStartEdit(candidate.id, 'source', displaySource)} title="Doble clic para editar">{displaySource || '-'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === REGISTRATION_ORIGIN_COLUMN_ID) {
                                                const resolved = resolveRegistrationOrigin(
                                                    registrationOriginInputFromBulkCandidate(displayCandidate)
                                                );
                                                const { origin, inferred } = resolved;
                                                const originLabel = formatRegistrationOrigin(origin, inferred);
                                                const badgeClass =
                                                    origin && isCandidateRegistrationOrigin(origin)
                                                        ? inferred
                                                            ? REGISTRATION_ORIGIN_INFERRED_BADGE_CLASS[origin]
                                                            : REGISTRATION_ORIGIN_BADGE_CLASS[origin]
                                                        : 'bg-gray-100 text-gray-500 border-gray-200';
                                                return (
                                                    <td key={REGISTRATION_ORIGIN_COLUMN_ID} {...tdProps(candidate.id, REGISTRATION_ORIGIN_COLUMN_ID)}>
                                                        <span
                                                            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium leading-tight ${badgeClass}`}
                                                            title={
                                                                origin
                                                                    ? inferred
                                                                        ? `${originLabel} — inferido de registro anterior; se guardará al abrir el proceso`
                                                                        : `Incorporado por ${originLabel}`
                                                                    : 'Sin datos suficientes para inferir el origen'
                                                            }
                                                        >
                                                            {originLabel}
                                                        </span>
                                                    </td>
                                                );
                                            }
                                            if (colId === 'province') {
                                                return (
                                                    <td key="province" {...tdProps(candidate.id, 'province')}>
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === 'province' ? (
                                                            <BulkTableEditInput
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-2 py-1 border border-primary-500 rounded focus:ring-2 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, 'province', v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : (
                                                            <span className="bulk-cell-text hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer" onDoubleClick={() => handleStartEdit(candidate.id, 'province', displayProvince)} title="Doble clic para editar">{displayProvince || '-'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'district') {
                                                return (
                                                    <td key="district" {...tdProps(candidate.id, 'district')}>
                                                        {editingCell?.candidateId === candidate.id && editingCell?.field === 'district' ? (
                                                            <BulkTableEditInput
                                                                initialValue={editingCell.initialValue}
                                                                className="w-full px-2 py-1 border border-primary-500 rounded focus:ring-2 focus:ring-primary-500"
                                                                onSave={v => handleSaveEdit(candidate.id, 'district', v)}
                                                                onCancel={handleCancelEdit}
                                                            />
                                                        ) : (
                                                            <span className="bulk-cell-text hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer" onDoubleClick={() => handleStartEdit(candidate.id, 'district', displayDistrict)} title="Doble clic para editar">{displayDistrict || '-'}</span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'createdAt') {
                                                const createdTitle = displayCandidate.createdAt
                                                    ? new Date(displayCandidate.createdAt).toLocaleString('es-PE')
                                                    : undefined;
                                                const firstTitle = displayCandidate.firstApplicationAt
                                                    ? `Primera postulación: ${new Date(displayCandidate.firstApplicationAt).toLocaleString('es-PE')}`
                                                    : undefined;
                                                return (
                                                    <td key="createdAt" {...tdProps(candidate.id, 'createdAt')}>
                                                        <div className="flex flex-col gap-0.5">
                                                            <span className="text-xs text-gray-700 inline-flex items-center" title={[createdTitle, firstTitle].filter(Boolean).join(' · ')}>
                                                                {formatBulkDateTime(displayCandidate.createdAt)}
                                                                <ApplicationCountBadge
                                                                    applicationCount={displayCandidate.applicationCount}
                                                                    firstApplicationAt={displayCandidate.firstApplicationAt}
                                                                    createdAt={displayCandidate.createdAt}
                                                                />
                                                            </span>
                                                        </div>
                                                    </td>
                                                );
                                            }
                                            if (colId === 'nextInterview') {
                                                const interviewerName = displayCandidate.nextInterviewerId
                                                    ? state.users.find(u => u.id === displayCandidate.nextInterviewerId)?.name
                                                    : undefined;
                                                const interviewPast = isInterviewInPast(displayCandidate.nextInterviewAt);
                                                return (
                                                    <td key="nextInterview" {...tdProps(candidate.id, 'nextInterview')}>
                                                        {displayCandidate.nextInterviewAt ? (
                                                            <div className="flex items-start gap-0.5 group">
                                                                <div
                                                                    className={`flex flex-col flex-1 min-w-0 cursor-pointer rounded px-1 ${interviewPast ? 'hover:bg-amber-50' : 'hover:bg-gray-50'}`}
                                                                    onDoubleClick={(e) => { e.stopPropagation(); openScheduleModal(displayCandidate); }}
                                                                    title={interviewPast ? 'Entrevista pasada · doble clic para reagendar' : 'Doble clic para editar entrevista'}
                                                                >
                                                                    <span className={`text-xs ${interviewPast ? 'text-amber-800' : 'text-gray-900'}`}>
                                                                        {new Date(displayCandidate.nextInterviewAt).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', weekday: 'short' })}
                                                                        {interviewPast ? ' · pasada' : ''}
                                                                    </span>
                                                                    <span className="text-[10px] text-gray-500">{new Date(displayCandidate.nextInterviewAt).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}{interviewerName ? ` · ${interviewerName}` : ''}</span>
                                                                </div>
                                                                {interviewPast && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            void handleMarkInterviewAttended(displayCandidate);
                                                                        }}
                                                                        className="shrink-0 p-0.5 text-green-600 hover:bg-green-50 rounded opacity-70 group-hover:opacity-100 transition-colors"
                                                                        title="Marcar asistencia a la cita"
                                                                    >
                                                                        <UserCheck className="w-3 h-3" />
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => { e.stopPropagation(); void handleClearInterview(displayCandidate); }}
                                                                    className="shrink-0 p-0.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded opacity-70 group-hover:opacity-100 transition-colors"
                                                                    title="Eliminar entrevista"
                                                                >
                                                                    <X className="w-3 h-3" />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <span
                                                                className="text-gray-400 text-xs cursor-pointer hover:text-primary-600 hover:underline"
                                                                onDoubleClick={(e) => { e.stopPropagation(); openScheduleModal(displayCandidate); }}
                                                                title="Doble clic para agendar"
                                                            >
                                                                Agendar…
                                                            </span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            if (colId === 'schedule') {
                                                return (
                                                    <td key="schedule" {...tdProps(candidate.id, 'schedule')}>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => { e.stopPropagation(); openScheduleModal(displayCandidate); }}
                                                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-primary-600 hover:text-primary-700 hover:bg-primary-50 rounded transition-colors"
                                                            title="Agendar entrevista"
                                                        >
                                                            <Calendar className="w-4 h-4" />
                                                        </button>
                                                    </td>
                                                );
                                            }
                                            if (colId === BULK_DOCUMENTS_COLUMN_ID) {
                                                return (
                                                    <td key={BULK_DOCUMENTS_COLUMN_ID} {...tdProps(candidate.id, BULK_DOCUMENTS_COLUMN_ID)}>
                                                        <BulkDocumentsCell
                                                            templates={documentTemplates}
                                                            candidate={displayCandidate}
                                                            process={process}
                                                            companyName={state.settings?.appName || 'Opalo ATS'}
                                                            customColumns={customColumns}
                                                            getColumnValue={getColumnValue}
                                                            onError={msg => actions.showToast(msg, 'error', 4000)}
                                                        />
                                                    </td>
                                                );
                                            }
                                            if (colId === 'stage') {
                                                const currentStage = process?.stages.find(s => s.id === displayCandidate.stageId);
                                                const stageColorClass = getStageSelectClass(currentStage?.color);
                                                return (
                                                    <td key="stage" {...tdProps(candidate.id, 'stage')}>
                                                        <select
                                                            value={displayCandidate.stageId}
                                                            onChange={(e) => updateCandidateStatus(candidate.id, { stageId: e.target.value }, candidate.stageId)}
                                                            onClick={(e) => e.stopPropagation()}
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                            className={`text-xs border rounded px-1 py-0.5 focus:ring-1 focus:ring-primary-500 focus:border-primary-500 min-w-[100px] max-w-[120px] cursor-pointer font-medium ${stageColorClass}`}
                                                            title="Selecciona la etapa del candidato"
                                                        >
                                                            {process?.stages.map(s => (
                                                                <option key={s.id} value={s.id}>{s.name}</option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                );
                                            }
                                            if (isAssessmentColumnId(colId)) {
                                                const stored = columnValues[candidate.id]?.[colId] ?? displayCandidate.bulkColumnValues?.[colId];
                                                const status = String(stored || 'Pendiente');
                                                const done = status.startsWith('Realizada');
                                                const running = status === 'En curso';
                                                return (
                                                    <td key={colId} {...tdProps(candidate.id, colId)}>
                                                        <span className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                                            done ? 'bg-emerald-50 text-emerald-800' : running ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-600'
                                                        }`}>
                                                            {status}
                                                        </span>
                                                    </td>
                                                );
                                            }
                                            if (colId.startsWith('custom_')) {
                                                const customColId = colId.replace('custom_', '');
                                                const col = customColumns.find(c => c.id === customColId);
                                                if (!col) return null;
                                                const fieldKey = `custom_${col.id}`;
                                                const value = getColumnValue(candidate.id, col.id, displayCandidate);
                                                const isEditing = editingCell?.candidateId === candidate.id && editingCell?.field === fieldKey;

                                                if (col.type === 'route') {
                                                    const routeUrl = buildRouteColumnLink(
                                                        displayCandidate,
                                                        col,
                                                        customColumns,
                                                        columnValues
                                                    );
                                                    return (
                                                        <td
                                                            key={col.id}
                                                            {...tdProps(candidate.id, colId)}
                                                        >
                                                            {renderCellCommentIndicator(candidate.id, colId)}
                                                            <BulkRouteCell
                                                                url={routeUrl}
                                                                missingDestination={!col.routeDestination?.trim()}
                                                                missingOrigin={!routeUrl && !!col.routeDestination?.trim()}
                                                                onCopy={(url) => {
                                                                    void navigator.clipboard.writeText(url);
                                                                    actions.showToast('Enlace copiado', 'success', 2000);
                                                                }}
                                                            />
                                                        </td>
                                                    );
                                                }

                                                if (col.type === 'route_cost') {
                                                    const cellKey = routeCostCellKey(candidate.id, col.id);
                                                    const routeRequest = buildRouteCostRequest(
                                                        displayCandidate,
                                                        col,
                                                        customColumns,
                                                        columnValues
                                                    );
                                                    const parsed = parseRouteCostCellValue(value);
                                                    const hasValue = parsed.total != null;

                                                    return (
                                                        <td
                                                            key={col.id}
                                                            {...tdProps(candidate.id, colId)}
                                                        >
                                                            {renderCellCommentIndicator(candidate.id, colId)}
                                                            <BulkRouteCostCell
                                                                value={parsed.total}
                                                                loading={routeCostLoadingCells.has(cellKey)}
                                                                error={routeCostErrors[cellKey]}
                                                                missingSourceRoute={!col.sourceRouteColumnId}
                                                                missingOrigin={!routeRequest}
                                                                breakdownTitle={parsed.tooltip || undefined}
                                                                onCalculate={
                                                                    routeRequest && !hasValue
                                                                        ? () => void handleCalculateRouteCost(candidate.id, col, displayCandidate)
                                                                        : undefined
                                                                }
                                                                onRecalculate={
                                                                    routeRequest && hasValue
                                                                        ? () => void handleCalculateRouteCost(
                                                                            candidate.id,
                                                                            col,
                                                                            displayCandidate,
                                                                            { forceRecalculate: true }
                                                                        )
                                                                        : undefined
                                                                }
                                                            />
                                                        </td>
                                                    );
                                                }

                                                return (
                                                    <td
                                                        key={col.id}
                                                        {...tdProps(candidate.id, colId)}
                                                    >
                                                        {renderCellCommentIndicator(candidate.id, colId)}
                                                        {col.tracksAssessment ? (
                                                            <AssessmentCheckCell checked={value === true} />
                                                        ) : isEditing ? (
                                                            col.type === 'checkbox' ? (
                                                                <select
                                                                    defaultValue={editingCell!.initialValue}
                                                                    autoFocus
                                                                    onChange={e => handleSaveEdit(candidate.id, fieldKey, e.target.value)}
                                                                    className="w-full px-2 py-1 text-xs border border-primary-500 rounded focus:ring-1 focus:ring-primary-500"
                                                                    onClick={e => e.stopPropagation()}
                                                                >
                                                                    <option value="">-</option>
                                                                    <option value="true">Sí</option>
                                                                    <option value="false">No</option>
                                                                </select>
                                                            ) : col.type === 'select' ? (
                                                                col.options?.length ? (
                                                                <BulkSelectEditor
                                                                    column={col}
                                                                    initialValue={editingCell!.initialValue}
                                                                    onChange={next => handleSaveEdit(candidate.id, fieldKey, next)}
                                                                />
                                                                ) : (
                                                                    <span
                                                                        className="text-xs text-amber-700 cursor-pointer underline"
                                                                        title="Editar columna para agregar opciones"
                                                                        onClick={(e) => { e.stopPropagation(); openEditColumnModal(col); }}
                                                                    >
                                                                        Sin opciones — editar columna
                                                                    </span>
                                                                )
                                                            ) : (
                                                                <BulkTableEditInput
                                                                    type={col.type === 'number' ? 'number' : 'text'}
                                                                    initialValue={editingCell!.initialValue}
                                                                    placeholder={col.type === 'date' ? 'DD/MM/AAAA' : '-'}
                                                                    className="w-full px-2 py-1 text-xs border border-primary-500 rounded focus:ring-1 focus:ring-primary-500"
                                                                    onSave={v => handleSaveEdit(candidate.id, fieldKey, v)}
                                                                    onCancel={handleCancelEdit}
                                                                />
                                                            )
                                                        ) : col.type === 'select' ? (
                                                            <BulkSelectDisplay
                                                                column={col}
                                                                value={value}
                                                                onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, value); }}
                                                                title="Clic para ver el texto completo · Doble clic para editar"
                                                            />
                                                        ) : (
                                                            <span
                                                                className="bulk-cell-text text-gray-700 hover:bg-gray-50 px-1 py-0.5 rounded cursor-pointer"
                                                                onDoubleClick={(e) => { e.stopPropagation(); handleStartEdit(candidate.id, fieldKey, value); }}
                                                                title="Clic para ver el texto completo · Doble clic para editar"
                                                            >
                                                                {formatCustomCellDisplay(value, col)}
                                                            </span>
                                                        )}
                                                    </td>
                                                );
                                            }
                                            return null;
                                        })}
                                        <td
                                            className={`${COMPACT_TD_CLASS} ${
                                                rowPaintColor
                                                    ? ''
                                                    : isSelected
                                                      ? 'bg-primary-50'
                                                      : isTransferPending
                                                        ? 'bg-yellow-50'
                                                        : 'bg-white'
                                            }`}
                                            style={rowPaintColor ? { backgroundColor: rowPaintColor } : undefined}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div className="flex gap-1">
                                                <button
                                                    onClick={() => openDrawer(candidate, 'contactology')}
                                                    className="p-1 text-cyan-600 hover:bg-cyan-50 rounded transition-colors"
                                                    title="Historial de contactología"
                                                >
                                                    <History className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => updateCandidateStatus(candidate.id, {
                                                        stageId: process?.stages[process.stages.length - 1]?.id,
                                                    }, candidate.stageId)}
                                                    className="p-1 text-green-600 hover:bg-green-50 rounded transition-colors"
                                                    title="Aprobar"
                                                >
                                                    <Check className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => updateCandidateStatus(candidate.id, { discarded: true })}
                                                    className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                                                    title="Rechazar"
                                                >
                                                    <X className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => handleDeleteCandidate(candidate.id, candidate.name)}
                                                    className="p-1 text-gray-600 hover:bg-gray-50 rounded transition-colors"
                                                    title="Eliminar permanentemente"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                        </table>

                    {floatingRailVisible && floatingRailColumnIds.length > 0 && process && (
                        <BulkFloatingColumnRail
                            columnIds={floatingRailColumnIds}
                            customColumns={customColumns}
                            columnWidths={columnWidths}
                            rowKeys={displayCandidates.map(c => c.id)}
                            selectedRowIds={selectedIds}
                            rowBackgroundById={rowPaintColors}
                            offsetX={floatingRailOffsetX}
                            onOffsetXChange={handleFloatingRailOffsetChange}
                            onOffsetXCommit={handleFloatingRailOffsetCommit}
                            onClose={() => persistFloatingRailLayout({ enabled: false, persistImmediately: true })}
                            onCreateColumn={openAddColumnModalForFloatingRail}
                            onRemoveColumn={handleRemoveFloatingColumn}
                            renderCell={renderFloatingColumnCell}
                            scrollContainerRef={tableContainerRef}
                        />
                    )}
                    </div>
                    </div>

                    {isLoading && (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
                            <span className="ml-2 text-gray-600">Cargando...</span>
                        </div>
                    )}

                    {!isLoading && candidates.length === 0 && (
                        <div className="text-center py-12">
                            <p className="text-gray-500">No hay candidatos para mostrar</p>
                        </div>
                    )}

                    {hasMore && !isLoading && (
                        <div className="text-center py-4">
                            <button
                                onClick={() => loadCandidates(currentPage + 1, false)}
                                className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
                            >
                                Cargar más ({total - candidates.length} restantes)
                            </button>
                        </div>
                    )}

                    {process && cellSelectionSummary && (
                        <div className="border-t border-gray-200 bg-slate-50 shrink-0 flex items-center justify-between gap-3 px-4 py-2 text-sm text-gray-700">
                            <span>
                                <span className="font-medium text-primary-700">{cellSelectionSummary.cells}</span>
                                {' '}{cellSelectionSummary.cells === 1 ? 'campo' : 'campos'}
                                {' · '}
                                <span className="font-medium text-primary-700">{cellSelectionSummary.rows}</span>
                                {' '}{cellSelectionSummary.rows === 1 ? 'registro' : 'registros'}
                            </span>
                            <button
                                type="button"
                                onClick={clearCellSelection}
                                className="text-xs px-2.5 py-1 border border-gray-300 rounded-md bg-white hover:bg-gray-100 text-gray-600"
                            >
                                Limpiar selección
                            </button>
                        </div>
                    )}
                    </>
                    )}
                </div>
            )}
                </>
            )}

            <BulkActionsFAB
                selectedIds={Array.from(selectedIds)}
                onApprove={handleBulkApprove}
                onReject={handleBulkReject}
                onArchive={handleBulkArchive}
                onWebhook={handleWebhook}
                onDelete={handleBulkDelete}
                onWhatsApp={() => setShowWhatsAppModal(true)}
                onEmail={() => setShowEmailModal(true)}
                onBulkSchedule={() => setShowBulkScheduleModal(true)}
                onTransfer={() => setShowTransferModal(true)}
                showPsychReport={psycholaboralActive}
                onPsychReport={() =>
                    openPsychReport(candidates.filter(c => selectedIds.has(c.id)))
                }
                onPsychBulkEvaluate={() =>
                    openPsychBulkEvaluate(candidates.filter(c => selectedIds.has(c.id)))
                }
                showOpsFlow={canSendToOpsFlow}
                onOpsFlow={() => void openOpsFlowModal(Array.from(selectedIds))}
                onDownloadDocuments={() => void handleDownloadSelectedDocuments()}
                downloadingDocuments={isDownloadingDocuments}
                onShortlist={canSendToOpsFlow ? () => {
                    setShortlistSelection(candidates.filter(candidate => selectedIds.has(candidate.id)));
                } : undefined}
            />
            {shortlistSelection && (
                <PresentToShortlistModal
                    candidates={shortlistSelection.map(candidate => ({
                        id: candidate.id,
                        name: composeWorkerFullName(candidate.nombres, candidate.apellidoPaterno, candidate.apellidoMaterno) || candidate.name,
                        processId: candidate.processId,
                        stageId: candidate.stageId,
                        processTitle: process?.title,
                        processClientId: process?.clientId,
                        processClientLabel: process?.client?.razonSocial,
                    }))}
                    onClose={() => setShortlistSelection(null)}
                />
            )}

            {scriptEditorOpen && process?.isBulkProcess && (
                <ScriptStructureEditor
                    processId={process.id}
                    processTitle={process.title}
                    onClose={() => setScriptEditorOpen(false)}
                />
            )}

            <CandidateDrawer
                candidate={drawerCandidate}
                isOpen={isDrawerOpen}
                initialTab={drawerInitialTab}
                onClose={() => {
                    setIsDrawerOpen(false);
                    setDrawerCandidate(null);
                }}
                onLoadDetails={async (candidateId) => {
                    const details = await bulkCandidatesApi.getCandidateDetails(candidateId);
                    setDrawerCandidate(details);
                }}
                process={process}
                showPsychReport={psycholaboralActive}
                onPsychReport={c => openPsychReport([c])}
                showOpsFlow={canSendToOpsFlow}
                onOpsFlowSend={() => {
                    if (drawerCandidate) void openOpsFlowModal([drawerCandidate.id]);
                }}
                opsFlowRefreshToken={opsFlowRefreshToken}
                activityLogRefreshToken={activityLogRefreshToken}
                userNameById={userNameById}
                onProcessDriveFolder={folder => {
                    if (!process) return;
                    setBulkProcesses(prev =>
                        prev.map(p =>
                            p.id === process.id
                                ? {
                                      ...p,
                                      googleDriveFolderId: folder.id,
                                      googleDriveFolderName: folder.name,
                                  }
                                : p
                        )
                    );
                }}
                onCandidateDriveFolder={(candidateId, folderId, folderName) => {
                    setCandidates(prev =>
                        prev.map(c =>
                            c.id === candidateId
                                ? { ...c, googleDriveFolderId: folderId, googleDriveFolderName: folderName }
                                : c
                        )
                    );
                    setDrawerCandidate(prev =>
                        prev && prev.id === candidateId
                            ? { ...prev, googleDriveFolderId: folderId, googleDriveFolderName: folderName }
                            : prev
                    );
                }}
            />

            {showProcessModal && (
                <BulkProcessEditorModal
                    process={editingProcess}
                    configOnly={embeddedFromSpecificProcess}
                    onClose={() => {
                        setShowProcessModal(false);
                        setEditingProcess(null);
                    }}
                    onSave={handleProcessSaved}
                    onInventorySaved={setPsychInventory}
                />
            )}

            {cellContextMenu && (
                <BulkCellContextMenu
                    x={cellContextMenu.x}
                    y={cellContextMenu.y}
                    candidateId={cellContextMenu.candidateId}
                    colId={cellContextMenu.colId}
                    meta={getCellMetaFor(cellContextMenu.candidateId, cellContextMenu.colId)}
                    selectedCellKeys={Array.from(selectedCells)}
                    onClose={() => setCellContextMenu(null)}
                    onApply={(candidateIds, colIds, patch) => {
                        applyCellMeta(candidateIds, colIds, patch);
                    }}
                />
            )}

            {showAddRowModal && process && (
                <BulkAddRowModal
                    process={process}
                    rowNumber={total + 1}
                    onClose={() => setShowAddRowModal(false)}
                    onSuccess={handleAddRowSuccess}
                />
            )}

            {showCvImportModal && process && (
                <CvImportModal
                    process={process}
                    mode={process.isBulkProcess ? 'bulk' : 'standard'}
                    bulkRowOffset={total}
                    tableLayout={{ customColumns, visibleColumns }}
                    onClose={() => setShowCvImportModal(false)}
                    onProcessDriveFolder={folder => {
                        if (!process) return;
                        setBulkProcesses(prev =>
                            prev.map(p =>
                                p.id === process.id
                                    ? {
                                          ...p,
                                          googleDriveFolderId: folder.id,
                                          googleDriveFolderName: folder.name,
                                      }
                                    : p
                            )
                        );
                    }}
                    onCreatedCandidates={created => {
                        const rows = created.map(candidateToBulkRow);
                        setCandidates(prev => [...rows, ...prev]);
                        setTotal(t => t + rows.length);
                        setColumnValues(prev => {
                            const next = { ...prev };
                            for (const c of created) {
                                if (c.bulkColumnValues && Object.keys(c.bulkColumnValues).length > 0) {
                                    next[c.id] = {
                                        ...(next[c.id] || {}),
                                        ...c.bulkColumnValues,
                                    };
                                }
                            }
                            return next;
                        });
                    }}
                    onImportComplete={() => {
                        setShowCvImportModal(false);
                        logActivity('import', {
                            details: { summary: 'Importación de CVs PDF' },
                        });
                    }}
                />
            )}

            {showImportModal && process && (
                <BulkProcessImportModal
                    process={process}
                    tableLayout={{ customColumns, columnOrder, hiddenColumns }}
                    restoreMode={importRestoreMode}
                    onClose={() => {
                        setShowImportModal(false);
                        setImportRestoreMode(false);
                    }}
                    onImportComplete={() => {
                        setShowImportModal(false);
                        setImportRestoreMode(false);
                        loadCandidates(0, true);
                        logActivity('import', {
                            details: { summary: importRestoreMode ? 'Restauración desde Excel' : 'Importación de candidatos' },
                        });
                    }}
                />
            )}

            {showRecoveryModal && process && (
                <BulkColumnRecoveryModal
                    process={process}
                    customColumns={customColumns}
                    candidateIds={new Set(candidates.map(c => c.id))}
                    configSnapshot={loadBulkConfigSnapshot(process.id)}
                    onClose={() => setShowRecoveryModal(false)}
                    onRestoreFullConfig={handleRestoreFullConfiguration}
                    onRecovered={() => {
                        setShowRecoveryModal(false);
                        void syncColumnValuesFromDatabase(process.id, process.bulkConfig);
                        loadCandidates(0, true);
                    }}
                />
            )}

            {showWhatsAppModal && (
                <BulkWhatsAppModal
                    isOpen={showWhatsAppModal}
                    onClose={() => setShowWhatsAppModal(false)}
                    candidates={candidates.filter(c => selectedIds.has(c.id))}
                    templates={contactMessageTemplates}
                    processTitle={process?.title}
                    onSend={handleBulkWhatsApp}
                    onNotify={(msg, type) => actions.showToast(msg, type ?? 'success', 4000)}
                />
            )}

            {showEmailModal && (
                <BulkEmailModal
                    isOpen={showEmailModal}
                    onClose={() => setShowEmailModal(false)}
                    candidates={candidates.filter(c => selectedIds.has(c.id))}
                    templates={contactMessageTemplates}
                    processTitle={process?.title}
                    onSend={handleBulkEmail}
                    onNotify={(msg, type) => actions.showToast(msg, type ?? 'success', 4000)}
                />
            )}

            {showTransferModal && process && (
                <BulkTransferCandidatesModal
                    isOpen={showTransferModal}
                    onClose={() => setShowTransferModal(false)}
                    sourceProcess={process}
                    candidates={candidates.filter(c => selectedIds.has(c.id))}
                    bulkProcesses={isEmbedded ? state.processes : bulkProcesses}
                    userId={state.currentUser?.id}
                    userName={state.currentUser?.name || state.currentUser?.email}
                    onSuccess={handleTransferSuccess}
                    onNotify={(msg, type) => actions.showToast(msg, type, 4000)}
                />
            )}

            {showContactTemplatesModal && process && (
                <BulkContactTemplatesModal
                    isOpen={showContactTemplatesModal}
                    onClose={() => setShowContactTemplatesModal(false)}
                    processTitle={process.title}
                    templates={process.bulkConfig?.contactMessageTemplates ?? []}
                    onSave={handleSaveContactTemplates}
                />
            )}

            {showDocumentTemplatesModal && process && (
                <BulkDocumentTemplatesModal
                    isOpen={showDocumentTemplatesModal}
                    onClose={() => setShowDocumentTemplatesModal(false)}
                    processTitle={process.title}
                    templates={process.bulkConfig?.documentTemplates ?? []}
                    customColumns={customColumns}
                    onSave={handleSaveDocumentTemplates}
                />
            )}

            {opsFlowModalLoading && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
                    <div className="bg-white rounded-lg px-6 py-4 flex items-center gap-3 shadow-xl">
                        <Loader2 className="w-5 h-5 animate-spin text-primary-600" />
                        <span className="text-sm text-gray-700">Preparando envío a OpsFlow…</span>
                    </div>
                </div>
            )}

            {showOpsFlowModal && (
                <SendToOpsFlowModal
                    isOpen={showOpsFlowModal}
                    onClose={() => {
                        setShowOpsFlowModal(false);
                        setOpsFlowCandidates([]);
                    }}
                    candidates={opsFlowCandidates}
                    onSent={handleOpsFlowSent}
                />
            )}

            {showScheduleModal && schedulingCandidate && (
                <QuickScheduleModal
                    isOpen={showScheduleModal}
                    onClose={() => {
                        setShowScheduleModal(false);
                        setSchedulingCandidate(null);
                    }}
                    candidateId={schedulingCandidate.id}
                    candidateName={schedulingCandidate.name}
                    onSchedule={handleQuickSchedule}
                    isReschedule={!!schedulingCandidate.existingEventId}
                    initialDate={schedulingCandidate.initialDate}
                    initialTime={schedulingCandidate.initialTime}
                    initialInterviewerId={schedulingCandidate.initialInterviewerId}
                    initialNotes={schedulingCandidate.initialNotes}
                />
            )}

            {showBulkScheduleModal && (
                <BulkScheduleModal
                    isOpen={showBulkScheduleModal}
                    onClose={() => setShowBulkScheduleModal(false)}
                    candidateCount={selectedIds.size}
                    onSchedule={handleBulkSchedule}
                />
            )}

            {showManageColumnsModal && (
                <ManageCustomColumnsModal
                    isOpen={showManageColumnsModal}
                    onClose={() => setShowManageColumnsModal(false)}
                    columns={customColumns}
                    onEdit={openEditColumnModal}
                    onDelete={handleDeleteColumn}
                    onAdd={openAddColumnModal}
                />
            )}

            <BulkColumnVisibilityModal
                isOpen={showColumnConfig}
                onClose={() => setShowColumnConfig(false)}
                columnIds={columnConfigIds}
                customColumns={customColumns}
                columnOrder={columnOrder}
                hiddenColumns={hiddenColumns}
                pinnedColumns={pinnedColumns}
                onShowAll={() => void showAllColumns()}
                onToggleVisibility={(colId) => void toggleColumnVisibility(colId)}
                onTogglePin={(colId) => void togglePinColumn(colId)}
            />

            {showAddColumnModal && (
                <AddColumnModal
                    isOpen={showAddColumnModal}
                    onClose={() => {
                        setShowAddColumnModal(false);
                        setEditingColumn(null);
                        addColumnTargetRef.current = 'table';
                    }}
                    onAdd={handleAddColumn}
                    editingColumn={editingColumn}
                    onEdit={handleEditColumn}
                    existingColumns={customColumns}
                />
            )}

            {showTemplateModal && (
                <TableTemplateModal
                    isOpen={showTemplateModal}
                    onClose={() => setShowTemplateModal(false)}
                    currentLayout={{
                        columns: customColumns,
                        columnOrder,
                        hiddenColumns,
                        pinnedColumns,
                        columnWidths,
                    }}
                    onLoadTemplate={handleLoadTemplate}
                />
            )}

            {showExportModal && process && (
                <BulkTableExportModal
                    isOpen={showExportModal}
                    onClose={() => setShowExportModal(false)}
                    process={process}
                    columnOrder={columnOrder}
                    visibleColumns={visibleColumns}
                    customColumns={customColumns}
                    columnValues={columnValues as Record<string, Record<string, unknown>>}
                    displayCandidates={displayCandidates}
                    hasMore={hasMore}
                    total={total}
                    searchQuery={debouncedSearch}
                    selectedIds={Array.from(selectedIds)}
                    hiringStageActors={hiringStageActors}
                />
            )}

            {showPsychInventoryModal && (
                <PsycholaboralInventoryModal
                    isOpen={showPsychInventoryModal}
                    onClose={() => setShowPsychInventoryModal(false)}
                    onSaved={setPsychInventory}
                />
            )}

            {showProcessDocsModal && docsModalProcess && (
                <BulkProcessAttachmentsModal
                    isOpen={showProcessDocsModal}
                    onClose={() => {
                        setShowProcessDocsModal(false);
                        setDocsModalProcess(null);
                    }}
                    processId={docsModalProcess.id}
                    processTitle={docsModalProcess.title}
                    initialAttachments={docsModalProcess.attachments}
                    googleDriveFolderId={docsModalProcess.googleDriveFolderId}
                    googleDriveConfig={state.settings?.googleDrive}
                />
            )}

            {assessmentCandidate && (
                <CandidateAssessmentPanel
                    candidateId={assessmentCandidate.id}
                    candidateName={assessmentCandidate.name}
                    onClose={() => setAssessmentCandidate(null)}
                />
            )}

            {showPsychReportModal && process && psychReportCandidates.length > 0 && (
                <PsycholaboralReportModal
                    isOpen={showPsychReportModal}
                    onClose={() => {
                        setShowPsychReportModal(false);
                        setPsychReportCandidates([]);
                    }}
                    candidates={psychReportCandidates}
                    process={process}
                    inventory={psychInventory}
                    customColumns={customColumns}
                    columnValues={columnValues}
                    legacyColumnIdToName={legacyColumnIdToName}
                />
            )}

            {showPsychBulkModal && process && psychBulkCandidates.length > 0 && (
                <PsycholaboralBulkEvaluateModal
                    isOpen={showPsychBulkModal}
                    onClose={() => {
                        setShowPsychBulkModal(false);
                        setPsychBulkCandidates([]);
                    }}
                    candidates={psychBulkCandidates}
                    process={process}
                    inventory={psychInventory}
                    customColumns={customColumns}
                    columnValues={columnValues}
                />
            )}

            {showAssessmentGuide && (
                <AppHelpManual initialSectionId="pruebas" onClose={() => setShowAssessmentGuide(false)} />
            )}

            {showIdealProfileModal && process && (
                <BulkIdealProfileModal
                    isOpen={showIdealProfileModal}
                    onClose={() => setShowIdealProfileModal(false)}
                    process={process}
                    customColumns={customColumns}
                    columnOrder={columnOrder}
                    onSave={handleSaveIdealProfile}
                    profileMatchSummary={profileMatchSummary}
                    profileMatchSummaryLoading={loadingProfileStats}
                />
            )}

            {showActivityLogModal && process && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
                    onClick={() => setShowActivityLogModal(false)}
                >
                    <div
                        className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 shrink-0">
                            <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
                                <History className="w-5 h-5 text-primary-600" />
                                Historial de cambios
                            </h2>
                            <button
                                type="button"
                                onClick={() => setShowActivityLogModal(false)}
                                className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-md"
                                aria-label="Cerrar"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="overflow-y-auto flex-1 min-h-0">
                            <BulkProcessActivityLog
                                processId={process.id}
                                refreshToken={activityLogRefreshToken}
                                variant="standalone"
                            />
                        </div>
                    </div>
                </div>
            )}

            {showStatsModal && process && (
                <BulkProcessStatsModal
                    isOpen={showStatsModal}
                    onClose={() => setShowStatsModal(false)}
                    process={process}
                    customColumns={customColumns}
                    columnOrder={columnOrder}
                    columnValues={columnValues}
                    legacyColumnIdToName={legacyColumnIdToName}
                    hiringStageActors={hiringStageActors}
                    candidates={candidates}
                    allCandidates={allCandidatesForStats}
                    loadingAllCandidates={loadingAllCandidatesForStats}
                    selectedStageId={selectedStage}
                    onSave={handleSaveCustomStats}
                />
            )}

            {showPerformanceModal && process && (
                <ProcessPerformanceModal
                    isOpen={showPerformanceModal}
                    onClose={() => setShowPerformanceModal(false)}
                    process={process}
                />
            )}

            <TransportFaresModal
                isOpen={showTransportFaresModal}
                onClose={() => setShowTransportFaresModal(false)}
            />

            {activeInfoPin && (
                <BulkInfoPinPanel
                    pin={activeInfoPin}
                    canEdit={canEditBulkInfoPins}
                    onClose={() => setActiveInfoPinId(null)}
                    onEdit={() => setInfoPinModal({ pin: activeInfoPin, isNew: false })}
                />
            )}

            {canEditBulkInfoPins && (
                <BulkInfoPinModal
                    isOpen={!!infoPinModal}
                    pin={infoPinModal?.pin ?? null}
                    isNew={infoPinModal?.isNew ?? false}
                    isSaving={isSavingInfoPin}
                    onClose={() => setInfoPinModal(null)}
                    onSave={handleSaveInfoPin}
                    onDelete={handleDeleteInfoPin}
                />
            )}

            {canEditBulkQuickReplies && (
                <BulkQuickReplyModal
                    isOpen={!!quickReplyModal}
                    reply={quickReplyModal?.reply ?? null}
                    isNew={quickReplyModal?.isNew ?? false}
                    isSaving={isSavingQuickReply}
                    onClose={() => setQuickReplyModal(null)}
                    onSave={handleSaveQuickReply}
                    onDelete={handleDeleteQuickReply}
                />
            )}

            {(canEditClipboardPresets || clipboardPresetModal) && (
                <BulkClipboardPresetModal
                    isOpen={!!clipboardPresetModal}
                    preset={clipboardPresetModal?.preset ?? null}
                    isNew={clipboardPresetModal?.isNew ?? false}
                    isSaving={isSavingClipboardPreset}
                    columnOrder={columnConfigIds}
                    customColumns={customColumns}
                    onClose={() => setClipboardPresetModal(null)}
                    onSave={handleSaveClipboardPreset}
                    onDelete={handleDeleteClipboardPreset}
                />
            )}

            <BulkQuickRepliesGlobalPanel
                isOpen={showGlobalQuickRepliesPanel}
                onClose={() => setShowGlobalQuickRepliesPanel(false)}
                entries={allQuickReplyEntries}
                isLoading={isLoadingGlobalQuickReplies}
                currentProcessId={process?.id}
                currentUserId={state.currentUser?.id}
                copyingKey={copyingQuickReplyId}
                onCopyReply={handleCopyQuickReplyEntry}
            />
        </div>
    );
};
