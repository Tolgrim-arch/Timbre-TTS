import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatShortcutLabel,
  normalizeComboString,
  shortcutRegistry,
} from '../shortcuts/shortcutRegistry';

test('normalizeComboString canonicalizes modifiers and keys consistently', () => {
  assert.equal(normalizeComboString('ctrl+shift+z'), 'Mod+Shift+Z');
  assert.equal(normalizeComboString('Cmd+k'), 'Mod+K');
  assert.equal(normalizeComboString('alt + +'), 'Alt+=');
  assert.equal(normalizeComboString('Spacebar'), 'Space');
  assert.equal(normalizeComboString('Ctrl+Alt'), '');
});

test('shortcutRegistry detects conflicts, rebinds cleanly, and resets to defaults', () => {
  shortcutRegistry.resetAll();
  const initialUndo = shortcutRegistry.getCombo('general.undo');
  assert.equal(initialUndo, 'Mod+Z');

  // Assigning Mod+S (already bound to save_project) reports conflict
  const conflicts = shortcutRegistry.findConflicts('general.undo', 'Ctrl+S');
  assert.ok(conflicts.some((c) => c.commandId === 'general.save_project'));

  // Rebind with replaceConflicts clears conflicting shortcut
  const remaining = shortcutRegistry.setBinding('general.undo', 'Mod+S', {
    replaceConflicts: true,
  });
  assert.equal(remaining.length, 0);
  assert.equal(shortcutRegistry.getCombo('general.undo'), 'Mod+S');
  assert.equal(shortcutRegistry.getCombo('general.save_project'), '');
  assert.ok(shortcutRegistry.getSnapshot().modifiedCount >= 2);

  // Format label produces readable Spanish text
  assert.ok(formatShortcutLabel('Space').includes('Espacio'));

  // Reset restores original defaults
  shortcutRegistry.resetAll();
  assert.equal(shortcutRegistry.getCombo('general.undo'), 'Mod+Z');
  assert.equal(shortcutRegistry.getCombo('general.save_project'), 'Mod+S');
  assert.equal(shortcutRegistry.getSnapshot().modifiedCount, 0);
});
