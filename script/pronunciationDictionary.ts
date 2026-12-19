import { PronunciationRule } from './scriptTypes';
import { escapeRegex, isWholeWordBoundary } from './scriptTextUtils';

const LS_PRONUNCIATION_KEY = 'voiceforge_pronunciation_dictionary_v1';

export const DEFAULT_PRONUNCIATION_RULES: PronunciationRule[] = [
  {
    id: 'pron_default_k09',
    original: 'K-09',
    replacement: 'Ka cero nueve',
    enabled: true,
    caseSensitive: false,
    wholeWord: true,
    isRegex: false,
    notes: 'Lectura natural del identificador del Autómata K-09.',
  },
  {
    id: 'pron_default_wav',
    original: 'WAV',
    replacement: 'uav',
    enabled: false,
    caseSensitive: true,
    wholeWord: true,
    isRegex: false,
    notes: 'Ejemplo desactivado: sigla técnica de formato de audio.',
  },
];

export function sanitizePronunciationRule(
  raw: Partial<PronunciationRule>,
): PronunciationRule | null {
  const original = typeof raw.original === 'string' ? raw.original.trim() : '';
  if (!original) return null;
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id
        : `pron_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    original,
    replacement: typeof raw.replacement === 'string' ? raw.replacement : '',
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    caseSensitive: Boolean(raw.caseSensitive),
    wholeWord: typeof raw.wholeWord === 'boolean' ? raw.wholeWord : true,
    isRegex: Boolean(raw.isRegex),
    notes: typeof raw.notes === 'string' ? raw.notes.trim() : undefined,
  };
}

export function createPronunciationRule(
  partial: Partial<PronunciationRule> & { original: string; replacement: string },
): PronunciationRule {
  return {
    id: `pron_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    original: partial.original.trim(),
    replacement: partial.replacement,
    enabled: partial.enabled ?? true,
    caseSensitive: partial.caseSensitive ?? false,
    wholeWord: partial.wholeWord ?? true,
    isRegex: partial.isRegex ?? false,
    notes: partial.notes?.trim() || undefined,
  };
}

export function loadPronunciationDictionary(): PronunciationRule[] {
  try {
    const raw = localStorage.getItem(LS_PRONUNCIATION_KEY);
    if (!raw) return DEFAULT_PRONUNCIATION_RULES.map((r) => ({ ...r }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return DEFAULT_PRONUNCIATION_RULES.map((r) => ({ ...r }));
    }
    const clean = parsed
      .map((item) =>
        item && typeof item === 'object'
          ? sanitizePronunciationRule(item as Partial<PronunciationRule>)
          : null,
      )
      .filter((r): r is PronunciationRule => r !== null);
    return clean;
  } catch {
    return DEFAULT_PRONUNCIATION_RULES.map((r) => ({ ...r }));
  }
}

export function savePronunciationDictionary(rules: PronunciationRule[]): void {
  try {
    localStorage.setItem(LS_PRONUNCIATION_KEY, JSON.stringify(rules));
  } catch {
    // Ignore localStorage quota issues
  }
}

export interface PronunciationResolveResult {
  resolvedText: string;
  appliedCount: number;
  appliedRuleIds: string[];
  invalidRuleIds: string[];
}

/**
 * Non-destructively transforms visual script text into the string sent to `TTSProvider.synthesize`.
 * Visual editor text is NEVER modified.
 */
export function applyPronunciationDictionary(
  text: string,
  rules: PronunciationRule[],
): PronunciationResolveResult {
  if (!text || rules.length === 0) {
    return {
      resolvedText: text,
      appliedCount: 0,
      appliedRuleIds: [],
      invalidRuleIds: [],
    };
  }

  let current = text;
  let appliedCount = 0;
  const appliedRuleIds: string[] = [];
  const invalidRuleIds: string[] = [];

  for (const rule of rules) {
    if (!rule.enabled || !rule.original.trim()) continue;
    const flags = rule.caseSensitive ? 'g' : 'gi';
    let re: RegExp;
    try {
      const pattern = rule.isRegex ? rule.original : escapeRegex(rule.original);
      re = new RegExp(pattern, flags);
    } catch {
      invalidRuleIds.push(rule.id);
      continue;
    }

    let ruleMatches = 0;
    const matches: Array<{ start: number; end: number; match: RegExpExecArray }> =
      [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(current)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      const start = m.index;
      const end = start + m[0].length;
      if (!rule.wholeWord || isWholeWordBoundary(current, start, end)) {
        matches.push({ start, end, match: m });
      }
    }

    if (matches.length > 0) {
      for (let i = matches.length - 1; i >= 0; i--) {
        const entry = matches[i];
        let rep = rule.replacement;
        if (rule.isRegex) {
          // Support $1..$9 capture groups in regex replacements
          rep = rep.replace(/\$(\d+)/g, (_, gIdx) => {
            const idx = Number(gIdx);
            return entry.match[idx] ?? '';
          });
        }
        current =
          current.slice(0, entry.start) + rep + current.slice(entry.end);
        ruleMatches++;
      }
      appliedCount += ruleMatches;
      appliedRuleIds.push(rule.id);
    }
  }

  return {
    resolvedText: current,
    appliedCount,
    appliedRuleIds,
    invalidRuleIds,
  };
}

export function exportPronunciationRulesJson(
  rules: PronunciationRule[],
): { blob: Blob; filename: string } {
  const payload = JSON.stringify(
    {
      studio: 'VoiceForge Studio',
      type: 'pronunciation_dictionary',
      version: 1,
      exportedAt: new Date().toISOString(),
      rules,
    },
    null,
    2,
  );
  return {
    blob: new Blob([payload], { type: 'application/json' }),
    filename: 'voiceforge_diccionario_pronunciacion.json',
  };
}

export function parsePronunciationRulesJson(
  jsonText: string,
): { rules: PronunciationRule[]; error: string | null } {
  try {
    const parsed = JSON.parse(jsonText) as unknown;
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { rules?: unknown }).rules)
        ? (parsed as { rules: unknown[] }).rules
        : null;

    if (!rawList) {
      return {
        rules: [],
        error: 'El archivo JSON no contiene un listado válido de reglas.',
      };
    }

    const rules = rawList
      .map((item) =>
        item && typeof item === 'object'
          ? sanitizePronunciationRule(item as Partial<PronunciationRule>)
          : null,
      )
      .filter((r): r is PronunciationRule => r !== null);

    return { rules, error: null };
  } catch {
    return { rules: [], error: 'No se pudo analizar el archivo JSON.' };
  }
}
