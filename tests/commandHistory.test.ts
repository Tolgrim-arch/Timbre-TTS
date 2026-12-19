import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CommandHistoryManager,
  createSnapshotCommand,
} from '../history/commandHistory';

test('CommandHistoryManager handles 100 undo/redo operations in exact LIFO/FIFO order', () => {
  const history = new CommandHistoryManager(100);
  let state = 0;

  for (let i = 1; i <= 100; i++) {
    const prev = state;
    const next = i;
    history.execute(
      createSnapshotCommand({
        label: `Paso ${i}`,
        category: 'script',
        before: prev,
        after: next,
        apply: (v) => {
          state = v;
        },
      }),
    );
  }

  assert.equal(state, 100);
  assert.equal(history.getSnapshot().undoCount, 100);
  assert.equal(history.getSnapshot().canRedo, false);

  for (let i = 99; i >= 0; i--) {
    history.undo();
    assert.equal(state, i);
  }

  assert.equal(history.getSnapshot().canUndo, false);
  assert.equal(history.getSnapshot().redoCount, 100);

  for (let i = 1; i <= 100; i++) {
    history.redo();
    assert.equal(state, i);
  }

  assert.equal(state, 100);
});

test('CommandHistoryManager groups compound edits into a single atomic transaction', () => {
  const history = new CommandHistoryManager(100);
  const state = { title: 'A', gainDb: 0 };

  history.runTransaction('Editar bloque y ganancia', 'script', () => {
    const beforeTitle = state.title;
    state.title = 'B';
    history.record(
      createSnapshotCommand({
        label: 'Título',
        category: 'script',
        before: beforeTitle,
        after: 'B',
        apply: (v) => {
          state.title = v;
        },
      }),
    );

    const beforeGain = state.gainDb;
    state.gainDb = -3;
    history.record(
      createSnapshotCommand({
        label: 'Ganancia',
        category: 'dsp',
        before: beforeGain,
        after: -3,
        apply: (v) => {
          state.gainDb = v;
        },
      }),
    );
  });

  assert.equal(history.getSnapshot().undoCount, 1);
  history.undo();
  assert.equal(state.title, 'A');
  assert.equal(state.gainDb, 0);
  history.redo();
  assert.equal(state.title, 'B');
  assert.equal(state.gainDb, -3);
});

test('CommandHistoryManager merges rapid commands sharing the same mergeKey', () => {
  const history = new CommandHistoryManager(100);
  let gain = 0;

  for (const nextGain of [1, 2, 3, 4]) {
    const before = gain;
    history.execute(
      createSnapshotCommand({
        label: `Ganancia ${nextGain} dB`,
        category: 'dsp',
        before,
        after: nextGain,
        mergeKey: 'gain_drag',
        mergeWindowMs: 2000,
        apply: (v) => {
          gain = v;
        },
      }),
    );
  }

  assert.equal(gain, 4);
  assert.equal(history.getSnapshot().undoCount, 1);
  history.undo();
  assert.equal(gain, 0);
  history.redo();
  assert.equal(gain, 4);
});
