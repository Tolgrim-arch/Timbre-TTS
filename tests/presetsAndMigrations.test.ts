import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultEffectChainConfig } from '../audio/core/effects/effectRegistry';
import {
  PRESET_BUNDLE_FORMAT,
  PRESET_SCHEMA_VERSION,
  serializePresetBundle,
  validatePresetBundleJson,
} from '../presets/presetSchema';
import type {
  EffectPreset,
  ProcessingPreset,
  VoicePreset,
} from '../presets/presetTypes';
import { migrateProjectDocument } from '../storage/projectMigrations';
import {
  PROJECT_SCHEMA_VERSION,
  containsBase64AudioPayload,
} from '../storage/projectSchema';

test('presetSchema serializes and validates v1.0.0 bundle and forces formant_shift disabled', () => {
  const procPreset: ProcessingPreset = {
    id: 'proc_test',
    name: 'Cadena Test',
    category: 'processing',
    description: 'Prueba',
    folder: 'Test',
    tags: ['dsp'],
    favorite: false,
    isFactory: false,
    createdAt: 1000,
    updatedAt: 1000,
    schemaVersion: PRESET_SCHEMA_VERSION,
    chainConfig: createDefaultEffectChainConfig(),
  };
  const formantPreset: EffectPreset = {
    id: 'eff_formant_test',
    name: 'Formante Extensión',
    category: 'effect',
    description: 'Solo extensión',
    folder: 'Test',
    tags: ['formant'],
    favorite: false,
    isFactory: false,
    createdAt: 1000,
    updatedAt: 1000,
    schemaVersion: PRESET_SCHEMA_VERSION,
    effectType: 'formant_shift',
    moduleParams: { shiftSemitones: 2, preservePitch: true },
    enabled: true, // must be forced false by validator
  };
  const voicePreset: VoicePreset = {
    id: 'voice_test',
    name: 'Aldric Remoto',
    category: 'voice',
    description: 'Identidad',
    folder: 'Voces',
    tags: ['es'],
    favorite: true,
    isFactory: false,
    createdAt: 1000,
    updatedAt: 1000,
    schemaVersion: PRESET_SCHEMA_VERSION,
    targetProviderId: 'local-backend',
    targetProviderName: 'LocalBackendProvider',
    targetVoiceId: 'es_aldric_01',
    targetVoiceName: 'Aldric',
    neuralParams: { speed: 1.0, emotion: 'heroico' },
    pendingEngineBinding: true,
    resolvedAt: null,
  };

  const json = serializePresetBundle([procPreset, formantPreset, voicePreset]);
  const report = validatePresetBundleJson(json);

  assert.equal(report.valid, true);
  assert.equal(report.presets.length, 3);
  assert.equal(report.skippedCount, 0);
  const importedFormant = report.presets.find((p) => p.id === 'eff_formant_test');
  assert.ok(importedFormant && importedFormant.category === 'effect');
  assert.equal(importedFormant.enabled, false);
  assert.ok(report.warnings.some((w) => /formantes/i.test(w)));
});

test('presetSchema rejects malformed JSON, wrong format, and incompatible major version', () => {
  assert.equal(validatePresetBundleJson('{not valid json').valid, false);
  assert.equal(
    validatePresetBundleJson(
      JSON.stringify({
        format: 'otra-app',
        schemaVersion: '1.0.0',
        presets: [],
      }),
    ).valid,
    false,
  );
  assert.equal(
    validatePresetBundleJson(
      JSON.stringify({
        format: PRESET_BUNDLE_FORMAT,
        schemaVersion: '2.0.0',
        presets: [],
      }),
    ).valid,
    false,
  );
});

test('migrateProjectDocument upgrades v0 legacy project cleanly to v2 and strips Base64 payloads', () => {
  const legacyV0 = {
    projectName: 'Crónica Heredada',
    savedAt: 1700000000000,
    activeProviderId: 'local-backend',
    segments: [
      {
        id: 'seg_old_1',
        title: 'Intro',
        text: 'En un tiempo lejano.',
        presetId: 'preset_narracion_epica',
        emotion: 'sereno',
        pauseAfterMs: 400,
        voiceId: 'local-backend::es_voice_1',
      },
    ],
    audioAssets: [
      {
        assetId: 'asset_legacy_1',
        name: 'intro.wav',
        origin: 'imported',
        sampleRate: 24000,
        numberOfChannels: 1,
        length: 24000,
        durationSec: 1.0,
        byteLength: 48044,
        mimeType: 'audio/wav',
        // Built dynamically so source avoids a literal inline audio URI while testing v0 stripping.
        base64: ['data:', 'audio/wav;base64,UklGRg=='].join(''),
      },
    ],
  };

  const report = migrateProjectDocument(legacyV0);
  assert.equal(report.migratedFromVersion, 0);
  assert.equal(report.document.schemaVersion, PROJECT_SCHEMA_VERSION);
  assert.equal(report.document.name, 'Crónica Heredada');
  assert.equal(report.document.script.blocks.length, 1);
  assert.equal(report.document.script.blocks[0].providerId, 'local-backend');
  assert.equal(report.document.script.blocks[0].voiceId, 'es_voice_1');
  assert.equal(report.document.ttsProviderRefs.length, 1);
  assert.equal(report.document.ttsProviderRefs[0].providerId, 'local-backend');
  assert.equal(report.document.ttsProviderRefs[0].wasNeural, true);
  assert.equal(containsBase64AudioPayload(JSON.stringify(report.document)), false);
  assert.ok(report.warnings.some((w) => /Base64/i.test(w)));
});

test('migrateProjectDocument rejects unsupported future schema versions (> 2)', () => {
  assert.throws(
    () =>
      migrateProjectDocument({
        schemaVersion: 99,
        name: 'Futuro',
      }),
    /superior a la versión soportada/i,
  );
});
