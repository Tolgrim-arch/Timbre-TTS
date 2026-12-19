import { RotateCw, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { THEME } from '../../constants';
import {
  DEFAULT_SHORTCUT_DEFINITIONS,
  SHORTCUT_CATEGORY_LABELS,
  ShortcutCategoryId,
  ShortcutConflict,
  eventToComboString,
  formatShortcutLabel,
  normalizeComboString,
  shortcutRegistry,
  useShortcutsSnapshot,
} from '../../shortcuts/shortcutRegistry';
import { useI18n } from '../../i18n';
import { gameAudio } from '../../utils/helper';

const ALL_CATEGORIES: ShortcutCategoryId[] = [
  'general',
  'workspaces',
  'transport',
  'script',
  'waveform',
  'multitrack',
  'view',
];

const IconSearch = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

export const KeyboardShortcutsTab: React.FC<{
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
}> = ({ onNotify }) => {
  const { t, tr } = useI18n();
  const snapshot = useShortcutsSnapshot();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<
    ShortcutCategoryId | 'all'
  >('all');
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    commandId: string;
    combo: string;
    conflicts: ShortcutConflict[];
  } | null>(null);

  // Inline live key-capture listener when rebinding a shortcut
  useEffect(() => {
    if (!capturingId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setCapturingId(null);
        return;
      }

      if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        shortcutRegistry.setBinding(capturingId, '');
        setCapturingId(null);
        setPendingConflict(null);
        gameAudio.playCrispClick();
        onNotify?.(
          tr('Atajo borrado (sin asignar).', 'Shortcut cleared (unassigned).'),
          'ok',
        );
        return;
      }

      const combo = eventToComboString(e);
      if (!combo) return;

      const conflicts = shortcutRegistry.findConflicts(capturingId, combo);
      if (conflicts.length > 0) {
        setPendingConflict({ commandId: capturingId, combo, conflicts });
        setCapturingId(null);
        gameAudio.playErrorBuzz();
        return;
      }

      shortcutRegistry.setBinding(capturingId, combo);
      setCapturingId(null);
      setPendingConflict(null);
      gameAudio.playConfirmSelect();
      onNotify?.(
        tr(
          `Atajo actualizado a ${formatShortcutLabel(combo)}.`,
          `Shortcut updated to ${formatShortcutLabel(combo)}.`,
        ),
        'ok',
      );
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingId, onNotify, tr]);

  const filteredDefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DEFAULT_SHORTCUT_DEFINITIONS.filter((def) => {
      if (selectedCategory !== 'all' && def.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const binding = snapshot.bindings[def.id];
      const formatted = binding?.combo ? formatShortcutLabel(binding.combo) : '';
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        SHORTCUT_CATEGORY_LABELS[def.category].toLowerCase().includes(q) ||
        formatted.toLowerCase().includes(q)
      );
    });
  }, [search, selectedCategory, snapshot.bindings]);

  const grouped = useMemo(() => {
    const map = new Map<ShortcutCategoryId, typeof filteredDefs>();
    for (const def of filteredDefs) {
      const list = map.get(def.category) ?? [];
      list.push(def);
      map.set(def.category, list);
    }
    return map;
  }, [filteredDefs]);

  return (
    <div className="flex flex-col gap-3">
      {/* Top Search + Global Reset Bar (flat) */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex-1 min-w-[200px] max-w-md flex items-center gap-2 rounded-[5px] px-3 py-2"
            style={{ backgroundColor: '#1B1F25' }}
          >
            <span style={{ color: THEME.textMuted }}>
              <IconSearch />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('pref.shortcuts.searchPlaceholder')}
              aria-label={t('pref.shortcuts.searchPlaceholder')}
              className="w-full min-w-0 bg-transparent text-xs focus:outline-none"
              style={{ color: THEME.textPrimary }}
            />
            {search && (
              <button
                type="button"
                aria-label={t('common.clear')}
                onClick={() => setSearch('')}
                style={{ color: THEME.textMuted }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {snapshot.modifiedCount > 0 && (
              <span
                className="text-[10px] font-mono px-1.5 py-0.5 border flex items-center gap-1"
                style={{
                  backgroundColor: 'rgba(201, 162, 91, 0.14)',
                  borderColor: THEME.warningAmber,
                  borderRadius: '2px',
                  color: THEME.warningAmber,
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: THEME.warningAmber }}
                />
                {t('pref.shortcuts.modified', { count: snapshot.modifiedCount })}
              </span>
            )}
            <button
              type="button"
              disabled={snapshot.modifiedCount === 0}
              onClick={() => {
                shortcutRegistry.resetAll();
                setPendingConflict(null);
                setCapturingId(null);
                gameAudio.playConfirmSelect();
                onNotify?.(
                  tr(
                    'Atajos restablecidos a los valores predeterminados.',
                    'Shortcuts reset to defaults.',
                  ),
                  'ok',
                );
              }}
              className="px-2.5 py-1 border text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 hover:opacity-90"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
                color: THEME.textPrimary,
              }}
            >
              <RotateCw size={11} />
              <span>{t('pref.shortcuts.resetAll')}</span>
            </button>
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className="px-2 py-0.5 border text-[10px] font-medium"
            style={{
              borderRadius: '2px',
              backgroundColor:
                selectedCategory === 'all' ? THEME.accentTint : THEME.bgDeep,
              borderColor:
                selectedCategory === 'all'
                  ? THEME.accentPrimary
                  : THEME.borderSubtle,
              color:
                selectedCategory === 'all'
                  ? THEME.accentLight
                  : THEME.textSecondary,
            }}
          >
            {t('common.allFem')} ({DEFAULT_SHORTCUT_DEFINITIONS.length})
          </button>
          {ALL_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className="px-2 py-0.5 border text-[10px] font-medium"
                style={{
                  borderRadius: '2px',
                  backgroundColor: active ? THEME.accentTint : THEME.bgDeep,
                  borderColor: active ? THEME.accentPrimary : THEME.borderSubtle,
                  color: active ? THEME.accentLight : THEME.textSecondary,
                }}
              >
                {SHORTCUT_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>

        <p className="text-[10.5px]" style={{ color: THEME.textMuted }}>
          {t('pref.shortcuts.hint')}
        </p>
      </div>

      {/* Real-time Conflict Resolution Banner */}
      {pendingConflict && (
        <div
          role="alert"
          className="border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'rgba(201, 162, 91, 0.14)',
            borderColor: THEME.warningAmber,
            borderRadius: '2px',
          }}
        >
          <div className="min-w-0 flex-1">
            <strong style={{ color: THEME.warningAmber }}>
              {tr('Conflicto de atajo', 'Shortcut conflict')} ({formatShortcutLabel(pendingConflict.combo)}):
            </strong>{' '}
            <span style={{ color: THEME.textPrimary }}>
              {tr('ya está asignado a', 'already assigned to')}{' '}
              <strong>
                {pendingConflict.conflicts.map((c) => `«${c.label}»`).join(', ')}
              </strong>
              . {tr('¿Deseas reemplazarlo?', 'Do you want to replace it?')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                shortcutRegistry.setBinding(
                  pendingConflict.commandId,
                  pendingConflict.combo,
                  { replaceConflicts: true },
                );
                setPendingConflict(null);
                gameAudio.playConfirmSelect();
                onNotify?.(
                  tr(
                    'Conflicto resuelto: atajo reemplazado.',
                    'Conflict resolved: shortcut replaced.',
                  ),
                  'ok',
                );
              }}
              className="px-2.5 py-1 text-[11px] font-bold"
              style={{
                backgroundColor: THEME.warningAmber,
                borderRadius: '2px',
                color: THEME.bgDeep,
              }}
            >
              {t('pref.shortcuts.replace')}
            </button>
            <button
              type="button"
              onClick={() => setPendingConflict(null)}
              className="px-2.5 py-1 border text-[11px] font-semibold"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
                color: THEME.textSecondary,
              }}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Shortcuts Table Grouped by Category */}
      {filteredDefs.length === 0 ? (
        <div
          className="border p-6 text-center text-xs flex flex-col items-center gap-2"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            borderRadius: '2px',
            color: THEME.textMuted,
          }}
        >
          <span>{t('pref.shortcuts.empty')}</span>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedCategory('all');
            }}
            className="px-2.5 py-1 border text-[11px] font-semibold"
            style={{
              backgroundColor: THEME.bgSurface,
              borderColor: THEME.accentMuted,
              borderRadius: '2px',
              color: THEME.accentLight,
            }}
          >
            {t('common.clearFilters')}
          </button>
        </div>
      ) : (
        Array.from(grouped.entries()).map(([category, defs]) => (
          <section key={category} className="pt-3 flex flex-col gap-1">
            <h3
              className="px-2 pb-1.5 text-[13.5px] font-semibold"
              style={{ color: '#E6EAEF' }}
            >
              {SHORTCUT_CATEGORY_LABELS[category]}
            </h3>
            <div className="flex flex-col gap-0.5">
              {defs.map((def) => {
                const binding = snapshot.bindings[def.id] ?? {
                  combo: normalizeComboString(def.defaultCombo),
                  enabled: true,
                };
                const isModified =
                  binding.combo !== normalizeComboString(def.defaultCombo) ||
                  !binding.enabled;
                const isCapturing = capturingId === def.id;
                const conflicts =
                  binding.enabled && binding.combo
                    ? shortcutRegistry.findConflicts(def.id, binding.combo)
                    : [];

                return (
                  <div
                    key={def.id}
                    className="px-2.5 py-2 rounded-[4px] flex flex-wrap items-center justify-between gap-2 text-[13px] hover:bg-[#1B1F25] transition-colors"
                    style={{ opacity: binding.enabled ? 1 : 0.55 }}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={binding.enabled}
                        aria-label={tr(
                          `Activar atajo ${def.label}`,
                          `Enable shortcut ${def.label}`,
                        )}
                        onChange={(e) => {
                          shortcutRegistry.setEnabled(def.id, e.target.checked);
                          gameAudio.playCrispClick();
                        }}
                        className="mt-0.5 cursor-pointer shrink-0"
                        style={{ accentColor: THEME.accentPrimary }}
                      />
                      <div className="min-w-0 flex flex-col">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="font-medium"
                            style={{ color: THEME.textPrimary }}
                          >
                            {def.label}
                          </span>
                          {isModified && (
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              title={tr(
                                'Modificado respecto al valor predeterminado',
                                'Modified from default',
                              )}
                              style={{ backgroundColor: THEME.warningAmber }}
                            />
                          )}
                          {conflicts.length > 0 && (
                            <span
                              className="text-[9.5px] font-mono px-1.5 py-0.5 border"
                              style={{
                                backgroundColor: 'rgba(201, 162, 91, 0.14)',
                                borderColor: THEME.warningAmber,
                                borderRadius: '2px',
                                color: THEME.warningAmber,
                              }}
                            >
                              {tr('Conflicto', 'Conflict')}: {conflicts[0].label}
                            </span>
                          )}
                        </div>
                        <span
                          className="text-[10.5px]"
                          style={{ color: THEME.textMuted }}
                        >
                          {def.description}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingConflict(null);
                          setCapturingId(isCapturing ? null : def.id);
                          gameAudio.playCrispClick();
                        }}
                        className="min-w-[132px] px-2.5 py-1 border font-mono text-[10.5px] text-center transition-colors"
                        style={{
                          borderRadius: '2px',
                          backgroundColor: isCapturing
                            ? THEME.accentTint
                            : THEME.bgPanel,
                          borderColor: isCapturing
                            ? THEME.accentPrimary
                            : conflicts.length > 0
                              ? THEME.warningAmber
                              : THEME.borderStrong,
                          color: isCapturing
                            ? THEME.accentLight
                            : binding.combo
                              ? THEME.textPrimary
                              : THEME.textMuted,
                        }}
                      >
                        {isCapturing
                          ? t('pref.shortcuts.pressCombo')
                          : binding.combo
                            ? formatShortcutLabel(binding.combo)
                            : t('pref.shortcuts.unassigned')}
                      </button>

                      {isModified && (
                        <button
                          type="button"
                          title={tr(
                            `Restablecer a ${formatShortcutLabel(def.defaultCombo)}`,
                            `Reset to ${formatShortcutLabel(def.defaultCombo)}`,
                          )}
                          aria-label={tr(
                            `Restablecer ${def.label}`,
                            `Reset ${def.label}`,
                          )}
                          onClick={() => {
                            shortcutRegistry.resetOne(def.id);
                            gameAudio.playCrispClick();
                          }}
                          className="w-7 h-7 border flex items-center justify-center hover:bg-[#20242A]"
                          style={{
                            borderRadius: '2px',
                            backgroundColor: THEME.bgPanel,
                            borderColor: THEME.borderSubtle,
                            color: THEME.textSecondary,
                          }}
                        >
                          <RotateCw size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
};
