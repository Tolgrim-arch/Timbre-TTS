import { Activity, Clock, Info, Package, RotateCw, Shield, X, Zap } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { THEME } from '../../constants';
import {
  ENGINE_STATE_LABELS,
  EngineAvailabilityState,
  TTSProvider,
  TTSProviderStatusDetail,
} from '../../engine/ttsProvider';
import { StorageDiagnosticsReport } from '../../storage/projectDatabase';
import {
  PROJECT_SCHEMA_VERSION,
  ProjectAudioAssetRef,
  ProjectSummaryItem,
  ProjectTtsProviderRef,
} from '../../storage/projectSchema';
import { useI18n } from '../../i18n';
import { formatEngineStateStyle } from '../../StudioModals';
import { MenuOverlay, gameAudio } from '../../utils/helper';
import { StudioMoreMenu } from '../ui';

export type ProjectManagerTab = 'recent' | 'current' | 'storage';

export interface ProjectManagerPanelProps {
  initialTab?: ProjectManagerTab;
  activeProjectId: string;
  activeProjectName: string;
  activeProjectDescription: string;
  isDirty: boolean;
  lastSavedAt: number | null;
  lastAutosaveAt: number | null;
  activeBlockCount: number;
  activeTrackCount: number;
  activeClipCount: number;
  activeAudioRefs: ProjectAudioAssetRef[];
  activeTtsProviderRefs: ProjectTtsProviderRef[];
  providers: TTSProvider[];
  providerSnapshots: Record<string, TTSProviderStatusDetail>;
  recentProjects: ProjectSummaryItem[];
  storageDiagnostics: StorageDiagnosticsReport | null;
  isBusy: boolean;
  embedded?: boolean;
  onRefreshData: () => Promise<void>;
  onCreateNewProject: () => void;
  onOpenProject: (projectId: string) => Promise<void>;
  onDuplicateProject: (projectId?: string) => Promise<void>;
  onRenameProject: (projectId: string, nextName: string) => Promise<void>;
  onUpdateCurrentMeta: (name: string, description: string) => void;
  onSaveCurrentProject: () => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onExportPortableProject: (projectId?: string) => Promise<void>;
  onExportMetadataJson: () => void;
  onImportPortableFile: (
    file: File,
    duplicateAsNewId: boolean,
  ) => Promise<void>;
  onCollectOrphanAudio: () => Promise<void>;
  onClearOldAutosaves: () => Promise<void>;
  onOpenProvidersModal: () => void;
  onOpenHistory?: () => void;
  onAfterOpenProject?: () => void;
}

type ProjectManagerModalProps = Omit<
  ProjectManagerPanelProps,
  'embedded' | 'onAfterOpenProject'
> & {
  onClose: () => void;
};

function formatBytes(
  bytes: number | null | undefined,
  locale = 'es',
): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const numFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes >= 1024 * 1024 * 1024) {
    return `${numFmt.format(bytes / (1024 * 1024 * 1024))} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${numFmt.format(bytes / (1024 * 1024))} MB`;
  }
  if (bytes >= 1024) {
    return `${numFmt.format(bytes / 1024)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

/**
 * Reusable 3-tab IndexedDB binary Project Manager (`Proyectos recientes`,
 * `Proyecto actual`, `Almacenamiento`). Renders cleanly embedded inside
 * `Biblioteca → Proyectos` or inside `ProjectManagerModal`.
 */
export const ProjectManagerPanel: React.FC<ProjectManagerPanelProps> = ({
  initialTab = 'recent' as ProjectManagerTab,
  activeProjectId,
  activeProjectName,
  activeProjectDescription,
  isDirty,
  lastSavedAt,
  lastAutosaveAt,
  activeBlockCount,
  activeTrackCount,
  activeClipCount,
  activeAudioRefs,
  activeTtsProviderRefs,
  providers,
  providerSnapshots,
  recentProjects,
  storageDiagnostics,
  isBusy,
  embedded = false,
  onRefreshData,
  onCreateNewProject,
  onOpenProject,
  onDuplicateProject,
  onRenameProject,
  onUpdateCurrentMeta,
  onSaveCurrentProject,
  onDeleteProject,
  onExportPortableProject,
  onExportMetadataJson,
  onImportPortableFile,
  onCollectOrphanAudio,
  onClearOldAutosaves,
  onOpenProvidersModal,
  onOpenHistory,
  onAfterOpenProject,
}) => {
  const { locale, t, tr, formatNumber, formatDateTime } = useI18n();
  const dateFmtOpts: Intl.DateTimeFormatOptions = {
    dateStyle: 'medium',
    timeStyle: 'short',
  };
  const [tab, setTab] = useState<ProjectManagerTab>(initialTab);
  const [duplicateOnImport, setDuplicateOnImport] = useState(true);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState(activeProjectName);
  const [descDraft, setDescDraft] = useState(activeProjectDescription);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNameDraft(activeProjectName);
    setDescDraft(activeProjectDescription);
  }, [activeProjectName, activeProjectDescription]);

  useEffect(() => {
    void onRefreshData();
  }, [onRefreshData]);

  const resolveProviderStatus = (
    ref: ProjectTtsProviderRef,
  ): { state: EngineAvailabilityState; label: string } => {
    const provider = providers.find((p) => p.id === ref.providerId);
    if (!provider) {
      return {
        state: 'not_installed',
        label: t('engine.not_installed'),
      };
    }
    const detail = providerSnapshots[provider.id] ?? provider.getStatusDetail();
    const state = detail.engineState;
    const labelMap: Record<EngineAvailabilityState, string> = {
      available: t('engine.available'),
      disconnected: t('engine.disconnected'),
      not_installed: t('engine.not_installed'),
    };
    return {
      state,
      label: labelMap[state] ?? ENGINE_STATE_LABELS[state],
    };
  };

  return (
    <div
      className={`flex flex-col flex-1 min-h-0 overflow-hidden ${
        embedded ? 'w-full h-full' : ''
      }`}
      style={{
        backgroundColor: embedded ? THEME.bgDeep : THEME.bgPanel,
        color: THEME.textPrimary,
      }}
    >
      {/* Hidden file input for importing .vfproj.zip or .json */}
      <input
        ref={importInputRef}
        type="file"
        accept=".zip,.vfproj.zip,.json,application/zip,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void onImportPortableFile(file, duplicateOnImport);
          }
          e.target.value = '';
        }}
      />

      {/* 3 Clean Tabs */}
      <div
        className={`flex items-center justify-between border-b shrink-0 ${
          embedded ? 'px-4 sm:px-6' : ''
        }`}
        style={{
          backgroundColor: embedded ? '#131519' : THEME.bgDeep,
          borderColor: THEME.borderSubtle,
        }}
      >
        <div
          className={`grid grid-cols-3 text-xs font-semibold ${
            embedded ? 'w-full max-w-xl' : 'w-full'
          }`}
        >
          {(
            [
              {
                id: 'recent',
                label: t('lib.projects.tabRecent', { count: recentProjects.length }),
              },
              { id: 'current', label: t('lib.projects.tabCurrent') },
              { id: 'storage', label: t('lib.projects.tabStorage') },
            ] as { id: ProjectManagerTab; label: string }[]
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'storage' || item.id === 'recent') {
                    void onRefreshData();
                  }
                  gameAudio.playCrispClick();
                }}
                className="py-2.5 px-2 border-b-2 transition-colors truncate cursor-pointer"
                style={{
                  borderColor: active ? THEME.accentPrimary : 'transparent',
                  backgroundColor:
                    active && !embedded ? THEME.bgPanel : 'transparent',
                  color: active ? THEME.accentLight : THEME.textSecondary,
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {embedded && onOpenHistory && (
          <button
            type="button"
            onClick={() => {
              gameAudio.playCrispClick();
              onOpenHistory();
            }}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium hover:bg-[#1E2228] shrink-0 cursor-pointer"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderSubtle,
              color: THEME.textSecondary,
            }}
          >
            <Clock size={12} />
            <span>{t('lib.projects.historyBtn')}</span>
          </button>
        )}
      </div>

      {/* Tab Body */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 flex flex-col gap-3 touch-auto ${
          embedded ? 'w-full max-w-5xl mx-auto' : ''
        }`}
      >
        {/* ============================================================ */}
        {/* TAB 1: PROYECTOS RECIENTES                                   */}
        {/* ============================================================ */}
        {tab === 'recent' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    gameAudio.playCrispClick();
                    onCreateNewProject();
                    onAfterOpenProject?.();
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-bold min-h-[36px] disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: THEME.bgDeep,
                  }}
                >
                  {t('lib.projects.new')}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    gameAudio.playCrispClick();
                    importInputRef.current?.click();
                  }}
                  className="px-3 py-1.5 rounded-md border text-xs font-semibold min-h-[36px] disabled:opacity-45 hover:opacity-90 cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.accentMuted,
                    color: THEME.accentLight,
                  }}
                >
                  {t('lib.projects.import')}
                </button>
              </div>

              <label
                className="flex items-center gap-1.5 text-[11px] cursor-pointer"
                style={{ color: THEME.textSecondary }}
              >
                <input
                  type="checkbox"
                  checked={duplicateOnImport}
                  onChange={(e) => setDuplicateOnImport(e.target.checked)}
                  style={{ accentColor: THEME.accentPrimary }}
                />
                <span>{t('lib.projects.importCopy')}</span>
              </label>
            </div>

            {recentProjects.length === 0 ? (
              <div
                className="rounded-lg border p-6 text-center flex flex-col items-center gap-2"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                <Package size={24} style={{ color: THEME.textSecondary }} />
                <div className="text-[13.5px] font-semibold" style={{ color: THEME.textPrimary }}>
                  {t('lib.projects.empty')}
                </div>
                <p
                  className="text-[12.5px] max-w-md"
                  style={{ color: THEME.textSecondary }}
                >
                  {t('lib.projects.emptyHint')}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {recentProjects.map((proj) => {
                  const isCurrent = proj.id === activeProjectId;
                  const isRenaming = renamingId === proj.id;
                  const isConfirmDel = confirmDeleteId === proj.id;

                  return (
                    <div
                      key={proj.id}
                      className="rounded-[6px] px-4 py-3 flex items-center justify-between gap-3 transition-colors hover:bg-[#1C2026]"
                      style={{
                        backgroundColor: isCurrent ? '#202923' : '#16191E',
                        borderLeft: isCurrent
                          ? `2px solid ${THEME.accentPrimary}`
                          : '2px solid transparent',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && renameDraft.trim()) {
                                  void onRenameProject(proj.id, renameDraft.trim());
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingId(null);
                                }
                              }}
                              autoFocus
                              className="flex-1 min-w-0 rounded-[4px] border px-2 py-1 text-[13px]"
                              style={{
                                backgroundColor: '#101215',
                                borderColor: THEME.accentPrimary,
                                color: '#E6EAEF',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (renameDraft.trim()) {
                                  void onRenameProject(proj.id, renameDraft.trim());
                                }
                                setRenamingId(null);
                              }}
                              className="px-2.5 py-1 rounded-[4px] text-[12px] font-medium"
                              style={{ backgroundColor: THEME.accentPrimary, color: '#0F1410' }}
                            >
                              {t('common.accept')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="px-2 py-1 rounded-[4px] text-[12px] text-[#9BA4AE] hover:bg-[#222730]"
                            >
                              {t('common.cancel')}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-[14px] font-medium truncate" style={{ color: '#E6EAEF' }}>
                              {proj.name}
                            </span>
                            {isCurrent && (
                              <span className="text-[12px]" style={{ color: THEME.accentLight }}>
                                {t('lib.projects.openBadge')}
                              </span>
                            )}
                          </div>
                        )}

                        <div
                          className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px]"
                          style={{ color: 'var(--vf-text-secondary)' }}
                        >
                          <span>{formatDateTime(proj.updatedAt, dateFmtOpts)}</span>
                          <span>· {proj.blockCount} {t('common.blocks')}</span>
                          <span>· {proj.trackCount} {t('common.tracks')}</span>
                          {proj.totalAudioBytes > 0 && (
                            <span className="font-mono text-[11.5px]">· {formatBytes(proj.totalAudioBytes, locale)}</span>
                          )}
                        </div>
                      </div>

                      {/* Calm actions: Abrir (or Confirmar) + `⋯` overflow menu */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isConfirmDel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void onDeleteProject(proj.id);
                              }}
                              className="px-2.5 py-1 rounded-[4px] text-[12px] font-medium cursor-pointer"
                              style={{ backgroundColor: THEME.dangerRed, color: '#fff' }}
                            >
                              {t('common.confirm')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-[4px] text-[12px] text-[#A7B0BA] hover:bg-[#222730] cursor-pointer"
                            >
                              {t('common.no')}
                            </button>
                          </div>
                        ) : (
                          <>
                            {!isCurrent && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  void onOpenProject(proj.id).then(() =>
                                    onAfterOpenProject?.(),
                                  );
                                }}
                                className="px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#ECEFF3] hover:bg-[#252B34] disabled:opacity-45 cursor-pointer"
                                style={{ backgroundColor: '#1E2329' }}
                              >
                                {t('common.open')}
                              </button>
                            )}
                            <StudioMoreMenu
                              ariaLabel={tr(`Opciones de ${proj.name}`, `Options for ${proj.name}`)}
                              items={[
                                {
                                  id: 'dup',
                                  label: t('lib.projects.duplicate'),
                                  disabled: isBusy,
                                  onSelect: () => void onDuplicateProject(proj.id),
                                },
                                {
                                  id: 'exp_zip',
                                  label: tr('Exportar .vfproj.zip', 'Export .vfproj.zip'),
                                  disabled: isBusy,
                                  onSelect: () => void onExportPortableProject(proj.id),
                                },
                                {
                                  id: 'rename',
                                  label: t('common.rename'),
                                  disabled: isBusy,
                                  onSelect: () => {
                                    setRenamingId(proj.id);
                                    setRenameDraft(proj.name);
                                  },
                                },
                                { id: 'sep1', separator: true },
                                {
                                  id: 'del',
                                  label: tr('Eliminar proyecto', 'Delete project'),
                                  danger: true,
                                  disabled: isBusy,
                                  onSelect: () => setConfirmDeleteId(proj.id),
                                },
                              ]}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ============================================================ */}
        {/* TAB 2: PROYECTO ACTUAL                                       */}
        {/* ============================================================ */}
        {tab === 'current' && (
          <>
            <div
              className="rounded-lg border p-3.5 flex flex-col gap-2.5"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: THEME.textSecondary }}
                >
                  {tr('Identidad y metadatos', 'Identity & metadata', '项目信息与元数据', 'プロジェクト情報とメタデータ', '프로젝트 정보 및 메타데이터', 'Информация и метаданные')}
                </span>
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span
                    className="px-2 py-0.5 rounded border"
                    style={{
                      backgroundColor: isDirty
                        ? 'rgba(201, 162, 91, 0.14)'
                        : THEME.accentTint,
                      borderColor: isDirty
                        ? THEME.warningAmber
                        : THEME.accentPrimary,
                      color: isDirty ? THEME.warningAmber : THEME.accentLight,
                    }}
                  >
                    {isDirty
                      ? tr('• Cambios sin guardar', '• Unsaved changes', '• 有未保存更改', '• 未保存の変更あり', '• 저장되지 않은 변경 사항', '• Есть несохранённые изменения')
                      : tr('Guardado en IndexedDB', 'Saved in IndexedDB', '已保存至 IndexedDB', 'IndexedDB に保存済み', 'IndexedDB에 저장됨', 'Сохранено в IndexedDB')}
                  </span>
                  {lastSavedAt && (
                    <span style={{ color: THEME.textMuted }}>
                      {t('common.saved')}: {formatDateTime(lastSavedAt, dateFmtOpts)}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-xs">
                  <span style={{ color: THEME.textSecondary }}>
                    {tr('Nombre del proyecto', 'Project name', '项目名称', 'プロジェクト名', '프로젝트 이름', 'Название проекта')}
                  </span>
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      onUpdateCurrentMeta(e.target.value, descDraft);
                    }}
                    className="rounded-md border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderStrong,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>

                <div className="flex flex-col gap-1 text-xs justify-end">
                  <span style={{ color: THEME.textSecondary }}>
                    {tr('Resumen estructural', 'Structure summary', '结构摘要', '構成概要', '구성 요약', 'Сводка структуры')}
                  </span>
                  <div
                    className="rounded-md border px-2.5 py-1.5 font-mono text-[11px] flex flex-wrap gap-x-3 gap-y-0.5"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textSecondary,
                    }}
                  >
                    <span>{activeBlockCount} {t('common.blocks')}</span>
                    <span>{activeTrackCount} {t('common.tracks')}</span>
                    <span>{activeClipCount} {tr('clips multipista', 'multitrack clips')}</span>
                    <span>{activeAudioRefs.length} {tr('audios binarios', 'binary audios')}</span>
                  </div>
                </div>
              </div>

              <label className="flex flex-col gap-1 text-xs">
                <span style={{ color: THEME.textSecondary }}>
                  {tr('Descripción y notas de producción', 'Description & production notes')}
                </span>
                <textarea
                  rows={2}
                  value={descDraft}
                  placeholder={tr(
                    'Notas sobre personajes, mezcla, versiones o idioma del guion...',
                    'Notes about characters, mix, versions, or script language...',
                  )}
                  onChange={(e) => {
                    setDescDraft(e.target.value);
                    onUpdateCurrentMeta(nameDraft, e.target.value);
                  }}
                  className="rounded-md border px-2.5 py-1.5 text-xs resize-y"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textPrimary,
                  }}
                />
              </label>

              {lastAutosaveAt && (
                <div
                  className="text-[11px] font-mono flex items-center gap-1.5"
                  style={{ color: THEME.textMuted }}
                >
                  <Clock size={12} />
                  <span>
                    {formatDateTime(lastAutosaveAt, dateFmtOpts)}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onSaveCurrentProject()}
                  className="px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 min-h-[36px] disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: THEME.bgDeep,
                  }}
                >
                  <Zap size={13} />
                  <span>{t('lib.projects.saveNow')}</span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onDuplicateProject()}
                  className="px-3 py-1.5 rounded-md border text-xs font-semibold min-h-[36px] disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textPrimary,
                  }}
                >
                  {t('lib.projects.duplicate')}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onExportPortableProject()}
                  className="px-3 py-1.5 rounded-md border text-xs font-semibold min-h-[36px] disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: THEME.accentTint,
                    borderColor: THEME.accentPrimary,
                    color: THEME.accentLight,
                  }}
                >
                  {t('lib.projects.exportZip')}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onExportMetadataJson}
                  className="px-3 py-1.5 rounded-md border text-xs font-medium min-h-[36px] disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  {t('lib.projects.exportJson')}
                </button>
              </div>
            </div>

            {/* Referenced TTS Providers */}
            <div
              className="rounded-lg border p-3.5 flex flex-col gap-2"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: THEME.textSecondary }}
                >
                  {tr('Proveedores TTS referenciados', 'Referenced TTS providers')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onAfterOpenProject?.();
                    onOpenProvidersModal();
                  }}
                  className="text-[11px] font-semibold underline cursor-pointer"
                  style={{ color: THEME.accentLight }}
                >
                  {tr('Gestionar proveedores ↗', 'Manage providers ↗')}
                </button>
              </div>

              <div
                className="rounded border px-2.5 py-1.5 text-[11px] flex items-start gap-2"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                <Info
                  size={14}
                  className="shrink-0 mt-0.5"
                  style={{ color: THEME.accentLight }}
                />
                <span>
                  {tr(
                    'Este proyecto es 100% reproducible, editable y exportable sin tener modelos neuronales instalados: sus audios binarios se almacenan de forma independiente en IndexedDB.',
                    'This project stays 100% playable, editable, and exportable without neural models installed: its binary audio assets live independently in IndexedDB.',
                  )}
                </span>
              </div>

              {activeTtsProviderRefs.length === 0 ? (
                <div className="text-[11px]" style={{ color: THEME.textMuted }}>
                  {tr(
                    'Sin referencias a proveedores TTS externos (solo guion y/o audio local).',
                    'No external TTS provider references (script and/or local audio only).',
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {activeTtsProviderRefs.map((ref) => {
                    const st = resolveProviderStatus(ref);
                    const style = formatEngineStateStyle(st.state);
                    return (
                      <div
                        key={ref.providerId}
                        className="rounded border px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                        style={{
                          backgroundColor: THEME.bgDeep,
                          borderColor: THEME.borderSubtle,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold flex items-center gap-2">
                            <span>{ref.providerName}</span>
                            {ref.modelId && (
                              <span
                                className="font-mono text-[10px]"
                                style={{ color: THEME.textMuted }}
                              >
                                {ref.modelId}
                              </span>
                            )}
                          </div>
                          {ref.voiceIds.length > 0 && (
                            <div
                              className="font-mono text-[10px] truncate"
                              style={{ color: THEME.textMuted }}
                            >
                              {tr('Voces', 'Voices')}: {ref.voiceIds.join(', ')}
                            </div>
                          )}
                        </div>
                        <span
                          className="text-[10px] font-mono px-2 py-0.5 rounded border shrink-0"
                          style={{
                            backgroundColor: style.bg,
                            borderColor: style.border,
                            color: style.color,
                          }}
                        >
                          {st.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Attached Binary Audio Assets */}
            <div
              className="rounded-lg border p-3.5 flex flex-col gap-2"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: THEME.textSecondary }}
                >
                  {tr('Audios binarios adjuntos', 'Attached binary audios')} ({activeAudioRefs.length})
                </span>
                <span
                  className="font-mono text-[11px]"
                  style={{ color: THEME.textMuted }}
                >
                  Total:{' '}
                  {formatBytes(
                    activeAudioRefs.reduce((s, a) => s + a.byteLength, 0),
                    locale,
                  )}
                </span>
              </div>

              {activeAudioRefs.length === 0 ? (
                <div className="text-[11px]" style={{ color: THEME.textMuted }}>
                  {tr(
                    'Aún no hay audios guardados en este proyecto.',
                    'No audio assets saved in this project yet.',
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                  {activeAudioRefs.map((a) => (
                    <div
                      key={a.assetId}
                      className="rounded border px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      style={{
                        backgroundColor: THEME.bgDeep,
                        borderColor: THEME.borderSubtle,
                      }}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className="font-mono text-[9px] px-1.5 py-0.5 rounded border shrink-0"
                          style={{
                            backgroundColor:
                              a.origin === 'imported'
                                ? THEME.importedTint
                                : THEME.accentTint,
                            borderColor:
                              a.origin === 'imported'
                                ? THEME.importedBorder
                                : THEME.accentPrimary,
                            color:
                              a.origin === 'imported'
                                ? THEME.importedLight
                                : THEME.accentLight,
                          }}
                        >
                          {a.origin === 'imported' ? 'IMP' : 'GEN'}
                        </span>
                        <span className="font-medium truncate">
                          {a.sourceFileName || a.name}
                        </span>
                      </div>
                      <div
                        className="font-mono text-[10px] flex items-center gap-2 shrink-0"
                        style={{ color: THEME.textMuted }}
                      >
                        <span>{formatNumber(a.durationSec, { maximumFractionDigits: 1 })} s</span>
                        <span>{formatNumber(a.sampleRate / 1000, { maximumFractionDigits: 1 })} kHz</span>
                        <span>{formatBytes(a.byteLength, locale)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ============================================================ */}
        {/* TAB 3: ALMACENAMIENTO Y DIAGNÓSTICO                          */}
        {/* ============================================================ */}
        {tab === 'storage' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Activity size={14} style={{ color: THEME.accentLight }} />
                <span>{t('lib.projects.storageTitle')}</span>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onRefreshData()}
                className="px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1 hover:opacity-90 cursor-pointer"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                <RotateCw size={11} />
                <span>{t('lib.projects.refresh')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div
                className="rounded-lg border p-3 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: storageDiagnostics?.indexedDbAvailable
                    ? THEME.accentPrimary
                    : THEME.dangerRed,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{ color: THEME.textMuted }}
                >
                  {t('modal.diagnostics.indexedDb')}
                </span>
                <span
                  className="text-xs font-bold"
                  style={{
                    color: storageDiagnostics?.indexedDbAvailable
                      ? THEME.accentLight
                      : THEME.dangerRed,
                  }}
                >
                  {storageDiagnostics?.indexedDbAvailable
                    ? t('modal.diagnostics.available')
                    : t('modal.diagnostics.unavailable')}
                </span>
                <span
                  className="text-[10px] font-mono truncate"
                  style={{ color: THEME.textSecondary }}
                >
                  {storageDiagnostics?.databaseName ?? 'voiceforge-studio-db'}
                </span>
              </div>

              <div
                className="rounded-lg border p-3 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{ color: THEME.textMuted }}
                >
                  {tr('Soporte OPFS', 'OPFS Support')}
                </span>
                <span
                  className="text-xs font-bold"
                  style={{
                    color: storageDiagnostics?.opfsAvailable
                      ? THEME.accentLight
                      : THEME.warningAmber,
                  }}
                >
                  {storageDiagnostics?.opfsAvailable
                    ? t('modal.diagnostics.available')
                    : t('modal.diagnostics.notExposed')}
                </span>
                <span
                  className="text-[10px]"
                  style={{ color: THEME.textSecondary }}
                >
                  Origin Private File System
                </span>
              </div>

              <div
                className="rounded-lg border p-3 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor:
                    (storageDiagnostics?.localStorageAudioBytes ?? 0) === 0
                      ? THEME.accentPrimary
                      : THEME.dangerRed,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase flex items-center gap-1"
                  style={{ color: THEME.textMuted }}
                >
                  <Shield size={10} />
                  {t('modal.diagnostics.localStorageAudio')}
                </span>
                <span
                  className="text-xs font-bold font-mono"
                  style={{
                    color:
                      (storageDiagnostics?.localStorageAudioBytes ?? 0) === 0
                        ? THEME.accentLight
                        : THEME.dangerRed,
                  }}
                >
                  {formatBytes(storageDiagnostics?.localStorageAudioBytes ?? 0, locale)}{' '}
                  {(storageDiagnostics?.localStorageAudioBytes ?? 0) === 0
                    ? '(0 Base64)'
                    : tr('(Base64 detectado)', '(Base64 detected)')}
                </span>
                <span
                  className="text-[10px] font-mono"
                  style={{ color: THEME.textSecondary }}
                >
                  {t('pref.title')}:{' '}
                  {formatBytes(storageDiagnostics?.localStorageTotalBytes ?? 0, locale)}
                </span>
              </div>
            </div>

            <div
              className="rounded-lg border p-3 flex flex-col gap-2"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  {tr('Cuota de almacenamiento del navegador', 'Browser storage quota')}
                </span>
                <span
                  className="font-mono text-[11px]"
                  style={{ color: THEME.textSecondary }}
                >
                  {storageDiagnostics?.estimateSupported
                    ? `${formatBytes(storageDiagnostics.usageBytes, locale)} / ${formatBytes(storageDiagnostics.quotaBytes, locale)} (${formatNumber(storageDiagnostics.usagePercent ?? 0, { maximumFractionDigits: 1 })}%)`
                    : 'navigator.storage.estimate() not supported'}
                </span>
              </div>
              <div
                className="w-full h-2.5 rounded-full overflow-hidden border"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(
                      storageDiagnostics?.usagePercent ? 2 : 0,
                      Math.min(100, storageDiagnostics?.usagePercent ?? 0),
                    )}%`,
                    backgroundColor:
                      (storageDiagnostics?.usagePercent ?? 0) > 85
                        ? THEME.dangerRed
                        : THEME.accentPrimary,
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div
                className="rounded-lg border p-3 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{ color: THEME.textMuted }}
                >
                  {tr('Proyectos (Metadatos)', 'Projects (Metadata)')}
                </span>
                <span className="text-sm font-bold font-mono">
                  {storageDiagnostics?.projectsCount ?? 0}
                </span>
                <span
                  className="text-[11px] font-mono"
                  style={{ color: THEME.textSecondary }}
                >
                  {formatBytes(storageDiagnostics?.projectsBytes ?? 0, locale)}
                </span>
              </div>

              <div
                className="rounded-lg border p-3 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{ color: THEME.textMuted }}
                >
                  {tr('Blobs de audio binarios', 'Binary audio blobs')}
                </span>
                <span className="text-sm font-bold font-mono">
                  {storageDiagnostics?.audioBlobsCount ?? 0}
                </span>
                <span
                  className="text-[11px] font-mono"
                  style={{ color: THEME.textSecondary }}
                >
                  {formatBytes(storageDiagnostics?.audioBlobsBytes ?? 0, locale)}
                  {(storageDiagnostics?.orphanAudioBlobsCount ?? 0) > 0 && (
                    <span style={{ color: THEME.warningAmber }}>
                      {' '}
                      · {storageDiagnostics?.orphanAudioBlobsCount} {tr('huérfano(s)', 'orphan(s)')}
                    </span>
                  )}
                </span>
              </div>

              <div
                className="rounded-lg border p-3 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{ color: THEME.textMuted }}
                >
                  {tr('Instantáneas autoguardado', 'Autosave snapshots')}
                </span>
                <span className="text-sm font-bold font-mono">
                  {storageDiagnostics?.autosavesCount ?? 0}
                </span>
                <span
                  className="text-[11px] font-mono"
                  style={{ color: THEME.textSecondary }}
                >
                  {formatBytes(storageDiagnostics?.autosavesBytes ?? 0, locale)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onCollectOrphanAudio()}
                className="px-3 py-2 rounded-md border text-xs font-semibold min-h-[38px] disabled:opacity-45 hover:opacity-90 cursor-pointer"
                style={{
                  backgroundColor: THEME.accentTint,
                  borderColor: THEME.accentPrimary,
                  color: THEME.accentLight,
                }}
              >
                {t('lib.projects.cleanOrphans')}
                {(storageDiagnostics?.orphanAudioBlobsCount ?? 0) > 0
                  ? ` (${storageDiagnostics?.orphanAudioBlobsCount} · ${formatBytes(storageDiagnostics?.orphanAudioBlobsBytes, locale)})`
                  : ''}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onClearOldAutosaves()}
                className="px-3 py-2 rounded-md border text-xs font-semibold min-h-[38px] disabled:opacity-45 hover:opacity-90 cursor-pointer"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                {t('lib.projects.cleanAutosaves')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  onClose,
  ...panelProps
}) => {
  const { tr } = useI18n();
  return (
    <MenuOverlay
      tone="neutral"
      zIndex={46}
      layout="fill"
      backdropClassName="bg-black/80"
    >
      <div className="min-h-full w-full flex flex-col items-center justify-center p-2 sm:p-4">
        <div
          className="w-full max-w-3xl max-h-[calc(100dvh-16px)] flex flex-col border overflow-hidden"
          style={{
            backgroundColor: THEME.bgPanel,
            borderColor: THEME.borderStrong,
            borderRadius: '4px',
            color: THEME.textPrimary,
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
          }}
        >
          {/* Header */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b shrink-0"
            style={{
              backgroundColor: THEME.bgSurface,
              borderColor: THEME.borderSubtle,
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Package size={18} style={{ color: THEME.accentLight }} />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold leading-tight truncate">
                  {tr('Gestor de Proyectos', 'Project Manager', '项目管理器', 'プロジェクトマネージャー', '프로젝트 관리자', 'Менеджер проектов')}
                </h2>
                <p
                  className="text-[11px] truncate"
                  style={{ color: THEME.textSecondary }}
                >
                  {tr(
                    `IndexedDB binario · Esquema v${PROJECT_SCHEMA_VERSION} · Paquetes portables .vfproj.zip`,
                    `Binary IndexedDB · Schema v${PROJECT_SCHEMA_VERSION} · Portable .vfproj.zip packages`,
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                gameAudio.playCrispClick();
                onClose();
              }}
              aria-label={tr('Cerrar Gestor de Proyectos', 'Close Project Manager')}
              className="w-8 h-8 rounded-md border flex items-center justify-center shrink-0 hover:opacity-90 cursor-pointer"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              <X size={16} />
            </button>
          </div>

          <ProjectManagerPanel
            {...panelProps}
            onAfterOpenProject={onClose}
          />
        </div>
      </div>
    </MenuOverlay>
  );
};
