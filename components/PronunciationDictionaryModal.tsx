import { X } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { THEME } from '../constants';
import { useI18n } from '../i18n';
import {
  PronunciationRule,
  applyPronunciationDictionary,
  createPronunciationRule,
  exportPronunciationRulesJson,
  parsePronunciationRulesJson,
} from '../script';
import { MenuOverlay, gameAudio } from '../utils/helper';

export interface PronunciationDictionaryModalProps {
  rules: PronunciationRule[];
  activeBlockTitle: string;
  activeBlockText: string;
  onChangeRules: (nextRules: PronunciationRule[]) => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
  onClose: () => void;
}

export const PronunciationDictionaryModal: React.FC<
  PronunciationDictionaryModalProps
> = ({
  rules,
  activeBlockTitle,
  activeBlockText,
  onChangeRules,
  onNotify,
  onClose,
}) => {
  const { t, tr } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [original, setOriginal] = useState('');
  const [replacement, setReplacement] = useState('');
  const [notes, setNotes] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(true);
  const [isRegex, setIsRegex] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(
    () => applyPronunciationDictionary(activeBlockText, rules),
    [activeBlockText, rules],
  );

  const enabledCount = useMemo(
    () => rules.filter((r) => r.enabled).length,
    [rules],
  );

  const resetForm = () => {
    setEditingId(null);
    setOriginal('');
    setReplacement('');
    setNotes('');
    setCaseSensitive(false);
    setWholeWord(true);
    setIsRegex(false);
    setFormError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOrig = original.trim();
    if (!cleanOrig) {
      setFormError(
        tr(
          'Introduce el término original a reemplazar.',
          'Enter the original term to replace.',
        ),
      );
      gameAudio.playErrorBuzz();
      return;
    }
    if (isRegex) {
      try {
        new RegExp(cleanOrig, caseSensitive ? 'g' : 'gi');
      } catch (err) {
        setFormError(
          tr(
            `Expresión regular inválida: ${err instanceof Error ? err.message : ''}`,
            `Invalid regular expression: ${err instanceof Error ? err.message : ''}`,
          ),
        );
        gameAudio.playErrorBuzz();
        return;
      }
    }

    if (editingId) {
      const next = rules.map((r) =>
        r.id === editingId
          ? {
              ...r,
              original: cleanOrig,
              replacement,
              notes: notes.trim() || undefined,
              caseSensitive,
              wholeWord,
              isRegex,
            }
          : r,
      );
      onChangeRules(next);
      gameAudio.playConfirmSelect();
      onNotify(
        tr(
          `Regla de pronunciación actualizada: «${cleanOrig}».`,
          `Pronunciation rule updated: "${cleanOrig}".`,
        ),
        'ok',
      );
      resetForm();
      return;
    }

    const created = createPronunciationRule({
      original: cleanOrig,
      replacement,
      notes: notes.trim() || undefined,
      caseSensitive,
      wholeWord,
      isRegex,
      enabled: true,
    });
    onChangeRules([created, ...rules]);
    gameAudio.playConfirmSelect();
    onNotify(
      tr(
        `Regla añadida: «${cleanOrig}» → «${replacement}».`,
        `Rule added: "${cleanOrig}" → "${replacement}".`,
      ),
      'ok',
    );
    resetForm();
  };

  const handleStartEdit = (rule: PronunciationRule) => {
    setEditingId(rule.id);
    setOriginal(rule.original);
    setReplacement(rule.replacement);
    setNotes(rule.notes ?? '');
    setCaseSensitive(rule.caseSensitive);
    setWholeWord(rule.wholeWord);
    setIsRegex(rule.isRegex);
    setFormError(null);
    gameAudio.playCrispClick();
  };

  const handleToggleRule = (id: string) => {
    onChangeRules(
      rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    );
    gameAudio.playCrispClick();
  };

  const handleDeleteRule = (id: string) => {
    onChangeRules(rules.filter((r) => r.id !== id));
    if (editingId === id) resetForm();
    gameAudio.playCrispClick();
  };

  const handleExportJson = () => {
    const { blob, filename } = exportPronunciationRulesJson(rules);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    gameAudio.playConfirmSelect();
    onNotify(
      tr(
        `Diccionario exportado (${rules.length} reglas).`,
        `Dictionary exported (${rules.length} rules).`,
      ),
      'ok',
    );
  };

  return (
    <MenuOverlay
      tone="neutral"
      zIndex={48}
      layout="fill"
      backdropClassName="bg-black/80"
    >
      <div className="min-h-full w-full flex items-center justify-center p-2 sm:p-4">
        <div
          className="w-full max-w-3xl max-h-[calc(100dvh-16px)] overflow-y-auto border p-5 [@media(max-height:450px)]:p-3 flex flex-col gap-4 [@media(max-height:450px)]:gap-2 rounded-[6px]"
          style={{
            backgroundColor: '#15181C',
            borderColor: '#2A3038',
            color: THEME.textPrimary,
            boxShadow: '0 20px 56px rgba(0, 0, 0, 0.65)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Hidden JSON import input */}
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                const { rules: imported, error } = parsePronunciationRulesJson(
                  String(reader.result ?? ''),
                );
                if (error) {
                  gameAudio.playErrorBuzz();
                  onNotify(error, 'err');
                  return;
                }
                if (imported.length === 0) {
                  gameAudio.playErrorBuzz();
                  onNotify(
                    tr(
                      'El archivo JSON no contiene reglas válidas.',
                      'The JSON file does not contain valid rules.',
                    ),
                    'warn',
                  );
                  return;
                }
                onChangeRules([...imported, ...rules]);
                gameAudio.playConfirmSelect();
                onNotify(
                  tr(
                    `${imported.length} regla(s) importada(s) al diccionario.`,
                    `${imported.length} rule(s) imported into the dictionary.`,
                  ),
                  'ok',
                );
              };
              reader.readAsText(file);
              e.target.value = '';
            }}
          />

          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: THEME.borderSubtle }}>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h2 className="text-base sm:text-lg font-bold leading-tight">
                {t('dict.title')}
              </h2>
              <p className="text-[11px]" style={{ color: THEME.textSecondary }}>
                {t('dict.subtitle', { enabled: enabledCount, total: rules.length })}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {(original.trim().length > 0 || replacement.trim().length > 0 || editingId !== null) && (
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
                  {editingId
                    ? tr('Editando sin guardar', 'Unsaved edit')
                    : tr('Sin guardar', 'Unsaved')}
                </span>
              )}
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="px-2.5 py-1 rounded border text-[11px] font-semibold min-h-[32px] hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                {t('dict.importJson')}
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="px-2.5 py-1 rounded border text-[11px] font-semibold min-h-[32px] hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.accentLight,
                }}
              >
                {t('dict.exportJson')}
              </button>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={onClose}
                className="w-8 h-8 rounded-md border flex items-center justify-center hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Add / Edit Rule Form */}
          <form
            onSubmit={handleSubmit}
            className="rounded-[6px] p-4 flex flex-col gap-3"
            style={{ backgroundColor: '#1A1E24' }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px]">
                <span style={{ color: THEME.textSecondary }}>
                  {t('dict.original')} {isRegex ? '(Regex)' : ''}
                </span>
                <input
                  type="text"
                  value={original}
                  onChange={(e) => {
                    setOriginal(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={tr('Ej.: K-09, NPC, HP...', 'E.g.: K-09, NPC, HP...')}
                  className="rounded border px-2.5 py-1.5 text-xs focus:outline-none"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textPrimary,
                  }}
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px]">
                <span style={{ color: THEME.textSecondary }}>
                  {t('dict.replacement')}
                </span>
                <input
                  type="text"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  placeholder={tr(
                    'Ej.: Ka cero nueve, ene pe ce...',
                    'E.g.: Kay oh nine, en pee see...',
                  )}
                  className="rounded border px-2.5 py-1.5 text-xs focus:outline-none"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textPrimary,
                  }}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={caseSensitive}
                    onChange={(e) => setCaseSensitive(e.target.checked)}
                    style={{ accentColor: THEME.accentPrimary }}
                  />
                  <span style={{ color: THEME.textSecondary }}>
                    {t('dict.caseSensitive')}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wholeWord}
                    onChange={(e) => setWholeWord(e.target.checked)}
                    style={{ accentColor: THEME.accentPrimary }}
                  />
                  <span style={{ color: THEME.textSecondary }}>
                    {t('dict.wholeWord')}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRegex}
                    onChange={(e) => setIsRegex(e.target.checked)}
                    style={{ accentColor: THEME.accentPrimary }}
                  />
                  <span style={{ color: THEME.textSecondary }}>
                    {t('dict.regex')}
                  </span>
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-2.5 py-1 rounded border text-xs font-semibold min-h-[32px]"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textSecondary,
                    }}
                  >
                    {t('dict.cancelEdit')}
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3 py-1 rounded text-xs font-bold min-h-[32px] hover:opacity-95"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: THEME.bgDeep,
                  }}
                >
                  {editingId ? t('dict.saveChanges') : t('dict.addRule')}
                </button>
              </div>
            </div>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tr(
                'Notas opcionales (p. ej. nombre propio de facción o sigla técnica)...',
                'Optional notes (e.g., character name or technical acronym)...',
              )}
              className="rounded border px-2.5 py-1 text-[11px] focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            />

            {formError && (
              <div
                className="text-[11px] font-medium"
                style={{ color: THEME.dangerRed }}
              >
                {formError}
              </div>
            )}
          </form>

          {/* Honest Live Preview: Visual Text vs TTS Payload */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span
                className="font-bold uppercase tracking-wider text-[10px]"
                style={{ color: THEME.textSecondary }}
              >
                {t('dict.livePreview', { title: activeBlockTitle || '—' })}
              </span>
              <span
                className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
                style={{
                  backgroundColor:
                    preview.appliedCount > 0 ? THEME.accentTint : THEME.bgPanel,
                  borderColor:
                    preview.appliedCount > 0
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                  color:
                    preview.appliedCount > 0
                      ? THEME.accentLight
                      : THEME.textMuted,
                }}
              >
                {preview.appliedCount > 0
                  ? tr(
                      `${preview.appliedCount} sustitución(es) aplicada(s)`,
                      `${preview.appliedCount} replacement(s) applied`,
                    )
                  : tr('Sin cambios en el texto activo', 'No changes in active text')}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              <div
                className="rounded border p-2 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{ color: THEME.textMuted }}
                >
                  {t('dict.visualText')}
                </span>
                <p
                  className="leading-relaxed whitespace-pre-wrap break-words"
                  style={{ color: THEME.textSecondary }}
                >
                  {activeBlockText.trim() || tr('— (Bloque vacío) —', '— (Empty block) —')}
                </p>
              </div>
              <div
                className="rounded border p-2 flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor:
                    preview.appliedCount > 0
                      ? THEME.accentMuted
                      : THEME.borderSubtle,
                }}
              >
                <span
                  className="text-[10px] font-mono uppercase"
                  style={{
                    color:
                      preview.appliedCount > 0
                        ? THEME.accentLight
                        : THEME.textMuted,
                  }}
                >
                  {t('dict.ttsText')}
                </span>
                <p
                  className="leading-relaxed whitespace-pre-wrap break-words"
                  style={{ color: THEME.textPrimary }}
                >
                  {preview.resolvedText.trim() || tr('— (Bloque vacío) —', '— (Empty block) —')}
                </p>
              </div>
            </div>
          </div>

          {/* Rules List */}
          <div className="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto touch-auto pr-0.5">
            {rules.length === 0 ? (
              <div
                className="rounded-md border p-4 text-center text-xs"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textMuted,
                }}
              >
                {t('dict.empty')}
              </div>
            ) : (
              rules.map((rule) => {
                const isAppliedNow = preview.appliedRuleIds.includes(rule.id);
                const isInvalid = preview.invalidRuleIds.includes(rule.id);
                return (
                  <div
                    key={rule.id}
                    className="rounded-[5px] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#1E2228] transition-colors"
                    style={{
                      backgroundColor: isAppliedNow ? '#202923' : '#191D22',
                      borderLeft: isInvalid
                        ? `2px solid ${THEME.dangerRed}`
                        : isAppliedNow
                          ? `2px solid ${THEME.accentPrimary}`
                          : '2px solid transparent',
                      opacity: rule.enabled ? 1 : 0.6,
                    }}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        aria-label={tr(
                          `Activar regla ${rule.original}`,
                          `Enable rule ${rule.original}`,
                        )}
                        onChange={() => handleToggleRule(rule.id)}
                        className="mt-0.5 cursor-pointer"
                        style={{ accentColor: THEME.accentPrimary }}
                      />
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <code
                            className="font-mono px-1.5 py-0.5 rounded"
                            style={{
                              backgroundColor: THEME.bgDeep,
                              color: THEME.textPrimary,
                            }}
                          >
                            {rule.original}
                          </code>
                          <span style={{ color: THEME.textMuted }}>→</span>
                          <code
                            className="font-mono px-1.5 py-0.5 rounded"
                            style={{
                              backgroundColor: THEME.accentTint,
                              color: THEME.accentLight,
                            }}
                          >
                            {rule.replacement || tr('(vacío)', '(empty)')}
                          </code>
                          {rule.caseSensitive && (
                            <span
                              className="text-[9px] font-mono px-1 rounded border"
                              style={{
                                borderColor: THEME.borderStrong,
                                color: THEME.textSecondary,
                              }}
                            >
                              Aa
                            </span>
                          )}
                          {rule.wholeWord && (
                            <span
                              className="text-[9px] font-mono px-1 rounded border"
                              style={{
                                borderColor: THEME.borderStrong,
                                color: THEME.textSecondary,
                              }}
                            >
                              {tr('Palabra', 'Word')}
                            </span>
                          )}
                          {rule.isRegex && (
                            <span
                              className="text-[9px] font-mono px-1 rounded border"
                              style={{
                                borderColor: THEME.warningAmber,
                                color: THEME.warningAmber,
                              }}
                            >
                              Regex
                            </span>
                          )}
                          {isAppliedNow && (
                            <span
                              className="text-[9px] font-mono px-1 rounded"
                              style={{
                                backgroundColor: THEME.accentTint,
                                color: THEME.accentLight,
                              }}
                            >
                              {tr('Coincide', 'Matches')}
                            </span>
                          )}
                        </div>
                        {rule.notes && (
                          <span
                            className="text-[10px] truncate"
                            style={{ color: THEME.textMuted }}
                          >
                            {rule.notes}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(rule)}
                        className="px-2 py-1 rounded border text-[11px] hover:opacity-90"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.borderSubtle,
                          color: THEME.textSecondary,
                        }}
                      >
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        aria-label={tr(
                          `Eliminar regla ${rule.original}`,
                          `Delete rule ${rule.original}`,
                        )}
                        onClick={() => handleDeleteRule(rule.id)}
                        className="px-2 py-1 rounded border text-[11px] hover:opacity-90"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.borderSubtle,
                          color: THEME.dangerRed,
                        }}
                      >
                        {t('common.delete')}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </MenuOverlay>
  );
};
