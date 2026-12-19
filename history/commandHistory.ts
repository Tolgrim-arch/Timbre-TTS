/**
 * Studio-Wide Command & Transaction-Based Undo/Redo History Engine.
 *
 * Guarantees:
 * - Supports up to `maxHistory = 100` operations (strictly >= 50 operations).
 * - ZERO Audio Buffer Duplication: commands hold ONLY lightweight immutable metadata
 *   or state references (`assetId` strings, block/clip/track/waveform/DSP configs) —
 *   NEVER cloning `Float32Array` PCM or `AudioBuffer` payloads.
 * - Explicit `runTransaction(label, category, fn)` groups compound mutations into one
 *   clean atomic undoable command.
 * - Coalescing (`mergeKey` + `mergeWindowMs`) collapses rapid slider drags or typing
 *   bursts into a single human-readable Spanish history entry.
 * - Direct jump-to-step (`jumpTo(targetUndoCount)`) for the Historial de operaciones UI.
 */

export type StudioCommandCategory =
  | 'script'
  | 'waveform'
  | 'dsp'
  | 'multitrack'
  | 'mixer'
  | 'presets'
  | 'project';

export const COMMAND_CATEGORY_LABELS: Record<StudioCommandCategory, string> = {
  script: 'Guion',
  waveform: 'Onda',
  dsp: 'DSP',
  multitrack: 'Multipista',
  mixer: 'Mezclador',
  presets: 'Preajustes',
  project: 'Proyecto',
};

export interface StudioCommand {
  readonly id: string;
  readonly label: string;
  readonly category: StudioCommandCategory;
  readonly timestamp: number;
  readonly mergeKey?: string;
  readonly mergeWindowMs?: number;
  undo(): void;
  redo(): void;
  mergeWith?(next: StudioCommand): StudioCommand;
}

export interface HistoryEntrySummary {
  readonly id: string;
  readonly label: string;
  readonly category: StudioCommandCategory;
  readonly timestamp: number;
}

export interface CommandHistorySnapshot {
  readonly undoStack: readonly HistoryEntrySummary[];
  readonly redoStack: readonly HistoryEntrySummary[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoCount: number;
  readonly redoCount: number;
  readonly maxHistory: number;
  readonly nextUndoLabel: string | null;
  readonly nextRedoLabel: string | null;
}

let cmdIdSeq = 0;

export function makeCommandId(prefix = 'cmd'): string {
  cmdIdSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${cmdIdSeq.toString(36)}`;
}

/**
 * Convenience builder for lightweight before/after value commands that never duplicate PCM.
 */
export function createSnapshotCommand<T>(params: {
  label: string;
  category: StudioCommandCategory;
  before: T;
  after: T;
  apply: (state: T) => void;
  mergeKey?: string;
  mergeWindowMs?: number;
}): StudioCommand {
  const id = makeCommandId();
  const timestamp = Date.now();
  const { label, category, before, after, apply, mergeKey, mergeWindowMs } = params;

  const build = (
    curBefore: T,
    curAfter: T,
    curLabel: string,
    curTimestamp: number,
  ): StudioCommand => ({
    id,
    label: curLabel,
    category,
    timestamp: curTimestamp,
    mergeKey,
    mergeWindowMs,
    undo() {
      apply(curBefore);
    },
    redo() {
      apply(curAfter);
    },
    mergeWith(next: StudioCommand) {
      // Preserve original `curBefore` and adopt newest `next.redo`
      return {
        id,
        label: next.label || curLabel,
        category,
        timestamp: next.timestamp,
        mergeKey,
        mergeWindowMs,
        undo() {
          apply(curBefore);
        },
        redo() {
          next.redo();
        },
        mergeWith: build(curBefore, curAfter, next.label, next.timestamp).mergeWith,
      };
    },
  });

  return build(before, after, label, timestamp);
}

interface ActiveTransaction {
  label: string;
  category: StudioCommandCategory;
  commands: StudioCommand[];
}

export class CommandHistoryManager {
  private readonly maxHistory: number;
  private undoStack: StudioCommand[] = [];
  private redoStack: StudioCommand[] = [];
  private listeners = new Set<() => void>();
  private transactionStack: ActiveTransaction[] = [];
  private isReplaying = false;

  constructor(maxHistory = 100) {
    this.maxHistory = Math.max(50, Math.round(maxHistory));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Records a command whose forward effect has ALREADY been applied (standard for React state).
   */
  record(command: StudioCommand): void {
    if (this.isReplaying) return;

    if (this.transactionStack.length > 0) {
      this.transactionStack[this.transactionStack.length - 1].commands.push(
        command,
      );
      return;
    }

    const top = this.undoStack[this.undoStack.length - 1];
    if (
      top &&
      command.mergeKey &&
      top.mergeKey === command.mergeKey &&
      command.timestamp - top.timestamp <= (command.mergeWindowMs ?? 650)
    ) {
      const merged = top.mergeWith
        ? top.mergeWith(command)
        : {
            id: top.id,
            label: command.label,
            category: command.category,
            timestamp: command.timestamp,
            mergeKey: command.mergeKey,
            mergeWindowMs: command.mergeWindowMs,
            undo: () => top.undo(),
            redo: () => command.redo(),
          };
      this.undoStack[this.undoStack.length - 1] = merged;
      this.redoStack = [];
      this.emit();
      return;
    }

    this.undoStack.push(command);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.splice(0, this.undoStack.length - this.maxHistory);
    }
    this.redoStack = [];
    this.emit();
  }

  /**
   * Executes `command.redo()` immediately and pushes it onto the history stack.
   */
  execute(command: StudioCommand): void {
    if (this.isReplaying) return;
    this.isReplaying = true;
    try {
      command.redo();
    } finally {
      this.isReplaying = false;
    }
    this.record(command);
  }

  /**
   * Groups all commands recorded inside `fn()` into ONE atomic undoable transaction.
   */
  runTransaction<T>(
    label: string,
    category: StudioCommandCategory,
    fn: () => T,
  ): T {
    const tx: ActiveTransaction = { label, category, commands: [] };
    this.transactionStack.push(tx);
    let result: T;
    try {
      result = fn();
    } finally {
      this.transactionStack.pop();
    }

    if (tx.commands.length === 1) {
      const single = tx.commands[0];
      this.record({
        ...single,
        label: label || single.label,
        category,
      });
    } else if (tx.commands.length > 1) {
      const grouped = [...tx.commands];
      this.record({
        id: makeCommandId('tx'),
        label,
        category,
        timestamp: Date.now(),
        undo() {
          for (let i = grouped.length - 1; i >= 0; i--) {
            grouped[i].undo();
          }
        },
        redo() {
          for (let i = 0; i < grouped.length; i++) {
            grouped[i].redo();
          }
        },
      });
    }
    return result;
  }

  undo(): StudioCommand | null {
    if (this.undoStack.length === 0 || this.isReplaying) return null;
    const cmd = this.undoStack.pop()!;
    this.isReplaying = true;
    try {
      cmd.undo();
    } finally {
      this.isReplaying = false;
    }
    this.redoStack.push(cmd);
    this.emit();
    return cmd;
  }

  redo(): StudioCommand | null {
    if (this.redoStack.length === 0 || this.isReplaying) return null;
    const cmd = this.redoStack.pop()!;
    this.isReplaying = true;
    try {
      cmd.redo();
    } finally {
      this.isReplaying = false;
    }
    this.undoStack.push(cmd);
    this.emit();
    return cmd;
  }

  /**
   * Jumps directly to a target `undoStack.length` step (`0` = initial state,
   * `undoCount + redoCount` = latest state) by replaying undo/redo cleanly.
   */
  jumpTo(targetUndoCount: number): number {
    const maxStep = this.undoStack.length + this.redoStack.length;
    const clamped = Math.max(0, Math.min(maxStep, Math.round(targetUndoCount)));
    let stepsMoved = 0;

    this.isReplaying = true;
    try {
      while (this.undoStack.length > clamped) {
        const cmd = this.undoStack.pop();
        if (!cmd) break;
        cmd.undo();
        this.redoStack.push(cmd);
        stepsMoved += 1;
      }
      while (this.undoStack.length < clamped) {
        const cmd = this.redoStack.pop();
        if (!cmd) break;
        cmd.redo();
        this.undoStack.push(cmd);
        stepsMoved += 1;
      }
    } finally {
      this.isReplaying = false;
    }

    if (stepsMoved > 0) {
      this.emit();
    }
    return stepsMoved;
  }

  clear(): void {
    if (this.undoStack.length === 0 && this.redoStack.length === 0) return;
    this.undoStack = [];
    this.redoStack = [];
    this.emit();
  }

  getSnapshot(): CommandHistorySnapshot {
    const undoSummaries: HistoryEntrySummary[] = this.undoStack.map((c) => ({
      id: c.id,
      label: c.label,
      category: c.category,
      timestamp: c.timestamp,
    }));
    const redoSummaries: HistoryEntrySummary[] = this.redoStack.map((c) => ({
      id: c.id,
      label: c.label,
      category: c.category,
      timestamp: c.timestamp,
    }));
    return {
      undoStack: undoSummaries,
      redoStack: redoSummaries,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      maxHistory: this.maxHistory,
      nextUndoLabel:
        this.undoStack.length > 0
          ? this.undoStack[this.undoStack.length - 1].label
          : null,
      nextRedoLabel:
        this.redoStack.length > 0
          ? this.redoStack[this.redoStack.length - 1].label
          : null,
    };
  }
}
