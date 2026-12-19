import { Activity, Clock, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { shortcutRegistry, useShortcutsSnapshot } from '../../shortcuts/shortcutRegistry';
import { gameAudio } from '../../utils/helper';

const RECENT_COMMANDS_STORAGE_KEY = 'voiceforge_recent_commands_v1';
const MAX_RECENTS = 6;

export interface CommandPaletteAction {
  id: string;
  label: string;
  category: string;
  description?: string;
  keywords?: string[];
  shortcutId?: string;
  shortcutLabel?: string;
  disabled?: boolean;
  execute: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  actions: CommandPaletteAction[];
  onClose: () => void;
}

function loadRecentIds(): string[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(RECENT_COMMANDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENTS)
      : [];
  } catch {
    return [];
  }
}

function saveRecentIds(ids: string[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(
      RECENT_COMMANDS_STORAGE_KEY,
      JSON.stringify(ids.slice(0, MAX_RECENTS)),
    );
  } catch {
    // Ignore storage errors
  }
}

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Simple fast Spanish-friendly fuzzy matcher with relevance score.
 * Returns -1 if query does not match.
 */
function fuzzyScore(action: CommandPaletteAction, rawQuery: string): number {
  const q = normalizeSearch(rawQuery.trim());
  if (!q) return 1;

  const label = normalizeSearch(action.label);
  const category = normalizeSearch(action.category);
  const desc = normalizeSearch(action.description ?? '');
  const kw = normalizeSearch((action.keywords ?? []).join(' '));
  const combined = `${label} ${category} ${desc} ${kw}`;

  // Exact or prefix match on label
  if (label === q) return 200;
  if (label.startsWith(q)) return 160;
  if (label.includes(q)) return 130;

  // Tokenized multi-word match
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => combined.includes(t))) {
    let score = 110;
    for (const t of tokens) {
      if (label.includes(t)) score += 12;
      else if (category.includes(t)) score += 5;
    }
    return score;
  }

  if (category.includes(q) || kw.includes(q)) return 95;
  if (desc.includes(q)) return 75;

  // Subsequence fuzzy match on label
  let qi = 0;
  let consecutive = 0;
  let bestConsecutive = 0;
  for (let i = 0; i < label.length && qi < q.length; i++) {
    if (label[i] === q[qi]) {
      qi += 1;
      consecutive += 1;
      if (consecutive > bestConsecutive) bestConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }
  if (qi === q.length) {
    return 40 + bestConsecutive * 5 - Math.max(0, label.length - q.length) * 0.2;
  }
  return -1;
}

const IconSearch = () => (
  <svg
    width="15"
    height="15"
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

/**
 * Instant, zero-blur dark matte Command Palette (`Ctrl+K` / `Cmd+K`) with
 * fuzzy Spanish search, recent commands tracking, live configured shortcut
 * badges, and full keyboard navigation (ArrowUp/Down/Home/End/Enter/Escape).
 */
export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  actions,
  onClose,
}) => {
  const { t, tr } = useI18n();
  const shortcutsSnapshot = useShortcutsSnapshot();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentIds());
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    setQuery('');
    setActiveIndex(0);
    setRecentIds(loadRecentIds());
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      if (previousFocus && previousFocus.isConnected) {
        requestAnimationFrame(() => previousFocus.focus());
      }
    };
  }, [open]);

  const displayedItems = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const actionMap = new Map<string, CommandPaletteAction>();
      for (const a of actions) {
        actionMap.set(a.id, a);
      }
      const recents: Array<{ action: CommandPaletteAction; isRecent: boolean }> = [];
      const seen = new Set<string>();
      for (const rid of recentIds) {
        const found = actionMap.get(rid);
        if (found) {
          recents.push({ action: found, isRecent: true });
          seen.add(found.id);
        }
      }
      const rest = actions
        .filter((a) => !seen.has(a.id))
        .map((action) => ({ action, isRecent: false }));
      return [...recents, ...rest];
    }

    const scored: Array<{
      action: CommandPaletteAction;
      score: number;
      isRecent: boolean;
    }> = [];
    const recentSet = new Set(recentIds);
    for (const action of actions) {
      const s = fuzzyScore(action, q);
      if (s > 0) {
        scored.push({
          action,
          score: s + (recentSet.has(action.id) ? 8 : 0),
          isRecent: recentSet.has(action.id),
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map(({ action, isRecent }) => ({ action, isRecent }));
  }, [actions, query, recentIds]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Keep active row visible when navigating with arrows
  useEffect(() => {
    if (!open || !listRef.current) return;
    const node = listRef.current.querySelector<HTMLElement>(
      `[data-cmd-index="${activeIndex}"]`,
    );
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const executeItem = (action: CommandPaletteAction) => {
    if (action.disabled) return;
    const nextRecents = [
      action.id,
      ...recentIds.filter((id) => id !== action.id),
    ].slice(0, MAX_RECENTS);
    setRecentIds(nextRecents);
    saveRecentIds(nextRecents);
    onClose();
    gameAudio.playCrispClick();
    action.execute();
  };

  if (!open) return null;

  const hasRecentsHeader = !query.trim() && recentIds.some((id) => actions.some((a) => a.id === id));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('cmd.aria')}
      data-playground-modal="true"
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[8vh] sm:pt-[11vh] px-3 pb-3"
      style={{ backgroundColor: 'rgba(8, 10, 12, 0.72)' }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          return;
        }
        if (displayedItems.length === 0) return;

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIndex((idx) => (idx + 1) % displayedItems.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex(
            (idx) => (idx - 1 + displayedItems.length) % displayedItems.length,
          );
        } else if (e.key === 'Home') {
          e.preventDefault();
          setActiveIndex(0);
        } else if (e.key === 'End') {
          e.preventDefault();
          setActiveIndex(displayedItems.length - 1);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = displayedItems[activeIndex]?.action;
          if (chosen && !chosen.disabled) {
            executeItem(chosen);
          }
        }
      }}
    >
      <div
        className="vf-enter-popover w-full max-w-2xl max-h-[76dvh] flex flex-col border overflow-hidden rounded-[8px]"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-primary)',
          boxShadow: 'var(--vf-shadow-popover)',
        }}
      >
        {/* Top Fuzzy Search Input */}
        <div
          className="flex items-center gap-3 px-4 py-3 border-b shrink-0"
          style={{
            backgroundColor: 'var(--vf-bg-elevated)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          <span style={{ color: 'var(--vf-text-secondary)' }} className="shrink-0">
            <IconSearch />
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('cmd.placeholder')}
            aria-label={t('cmd.searchAria')}
            className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none"
            style={{ color: 'var(--vf-text-primary)' }}
          />
          {query && (
            <button
              type="button"
              aria-label={t('cmd.clearSearchAria')}
              onClick={() => setQuery('')}
              className="p-1 rounded-[4px] text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-secondary)]"
            >
              <X size={16} />
            </button>
          )}
          <kbd
            className="hidden sm:inline font-mono text-[11px] px-1.5 py-0.5 rounded-[4px] shrink-0"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              color: 'var(--vf-text-secondary)',
            }}
          >
            Esc
          </kbd>
        </div>

        {/* Scrollable Command Results */}
        <div
          ref={listRef}
          role="listbox"
          aria-label={t('cmd.aria')}
          className="flex-1 min-h-0 overflow-y-auto touch-auto py-1.5 px-1.5"
        >
          {displayedItems.length === 0 ? (
            <div
              className="px-4 py-10 text-center flex flex-col items-center gap-3 text-[13px]"
              style={{ color: '#8A93A0' }}
            >
              <Activity size={18} style={{ color: '#6D7684' }} />
              <span>{t('cmd.empty', { query })}</span>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="px-3 py-1.5 rounded-[4px] text-[12.5px] text-[#C6CDD5] hover:bg-[#1E2228] transition-colors"
              >
                {t('cmd.showAll')}
              </button>
            </div>
          ) : (
            displayedItems.map(({ action, isRecent }, idx) => {
              const prevIsRecent = idx > 0 ? displayedItems[idx - 1].isRecent : false;
              const prevCat = idx > 0 ? displayedItems[idx - 1].action.category : null;
              const showRecentHeading = idx === 0 && hasRecentsHeader && isRecent;
              const showCategoryHeading =
                !query.trim() &&
                !isRecent &&
                (prevIsRecent || prevCat !== action.category);

              const liveBadge = action.shortcutId
                ? shortcutRegistry.getDisplayLabel(action.shortcutId)
                : action.shortcutLabel ?? '';
              void shortcutsSnapshot.version;
              const isSelected = idx === activeIndex;

              return (
                <React.Fragment key={action.id}>
                  {showRecentHeading && (
                    <div
                      className="px-2.5 pt-2 pb-1 text-[11px] font-medium flex items-center gap-1.5"
                      style={{ color: '#9BA4AE' }}
                    >
                      <Clock size={11} />
                      <span>{t('cmd.recents')}</span>
                    </div>
                  )}
                  {showCategoryHeading && (
                    <div
                      className={`px-2.5 pb-1 text-[11px] font-medium ${
                        idx === 0 ? 'pt-1.5' : 'pt-3.5'
                      }`}
                      style={{
                        color: '#7D8694',
                      }}
                    >
                      {action.category}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={action.disabled}
                    data-cmd-index={idx}
                    onPointerEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(action)}
                    className="w-full px-2.5 py-2 rounded-[4px] text-left flex items-center justify-between gap-3 transition-colors disabled:opacity-40"
                    style={{
                      backgroundColor: isSelected ? 'var(--vf-accent-soft)' : 'transparent',
                      color: isSelected ? 'var(--vf-text-primary)' : 'var(--vf-text-secondary)',
                    }}
                  >
                    <div className="min-w-0 flex-1 flex flex-col">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="text-[13.5px] font-medium truncate"
                          style={{
                            color: isSelected ? 'var(--vf-accent)' : 'var(--vf-text-primary)',
                          }}
                        >
                          {action.label}
                        </span>
                        {query.trim() && (
                          <span
                            className="text-[11.5px] shrink-0"
                            style={{ color: 'var(--vf-text-tertiary)' }}
                          >
                            {action.category}
                          </span>
                        )}
                      </div>
                      {action.description && (
                        <span
                          className="text-[12px] truncate"
                          style={{ color: 'var(--vf-text-secondary)' }}
                        >
                          {action.description}
                        </span>
                      )}
                    </div>

                    {liveBadge && (
                      <kbd
                        className="font-mono text-[11px] px-1.5 py-0.5 rounded-[4px] shrink-0 whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          color: isSelected ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {liveBadge}
                      </kbd>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Navigation Hints */}
        <div
          className="px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11.5px] shrink-0"
          style={{
            backgroundColor: 'var(--vf-bg-primary)',
            borderColor: 'var(--vf-border-subtle)',
            color: 'var(--vf-text-secondary)',
          }}
        >
          <span>{t('cmd.count', { count: displayedItems.length })}</span>
          <div className="hidden sm:flex items-center gap-3 text-[11.5px]">
            <span><kbd className="font-mono">↑↓</kbd> {t('cmd.hintNav')}</span>
            <span><kbd className="font-mono">{tr('Intro', 'Enter', '回车', 'Enter', 'Enter', 'Enter')}</kbd> {t('cmd.hintRun')}</span>
            <span><kbd className="font-mono">Esc</kbd> {t('cmd.hintClose')}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
