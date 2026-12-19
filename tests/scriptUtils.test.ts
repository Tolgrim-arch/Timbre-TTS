import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPronunciationDictionary } from '../script/pronunciationDictionary';
import {
  extractSpeakerPrefix,
  parseSrtScript,
  parseTxtScript,
} from '../script/scriptImporters';
import {
  countTextMetrics,
  findMatchesInBlocks,
  replaceAllMatchesInBlocks,
  splitTextIntoParagraphs,
  splitTextIntoSentences,
} from '../script/scriptTextUtils';
import {
  estimateBlockDurationSec,
  migrateLegacySegmentToBlock,
} from '../script/scriptTypes';

test('Spanish sentence and paragraph splitting respects abbreviations, decimals, and inverted marks', () => {
  const text =
    'El Sr. Aldric llegó a las 3.14 p.m. ¡Qué sorpresa! ¿Dónde estaba la Sabia Lyra?\n\nSegundo párrafo completo.';
  const paragraphs = splitTextIntoParagraphs(text);
  assert.equal(paragraphs.length, 2);

  const sentences = splitTextIntoSentences(text);
  assert.equal(sentences.length, 4);
  assert.equal(sentences[0], 'El Sr. Aldric llegó a las 3.14 p.m.');
  assert.equal(sentences[1], '¡Qué sorpresa!');
  assert.equal(sentences[2], '¿Dónde estaba la Sabia Lyra?');
  assert.equal(sentences[3], 'Segundo párrafo completo.');
});

test('parseSrtScript parses HH:MM:SS,mmm cues, strips HTML tags, and computes inter-cue pauses', () => {
  const srt = `1
00:00:00,500 --> 00:00:02,000
<i>Aldric:</i> Mantened la línea.

2
00:00:02,600 --> 00:00:04,100
<b>Lyra:</b> Los sellos responden.`;

  const res = parseSrtScript(srt, { detectSpeakerPrefix: true });
  assert.equal(res.format, 'srt');
  assert.equal(res.drafts.length, 2);
  assert.equal(res.drafts[0].title, 'Aldric');
  assert.equal(res.drafts[0].text, 'Mantened la línea.');
  assert.equal(res.drafts[0].pauseBeforeMs, 500);
  assert.equal(res.drafts[0].pauseAfterMs, 600);
  assert.equal(res.drafts[1].title, 'Lyra');
  assert.equal(res.drafts[1].text, 'Los sellos responden.');
  assert.equal(res.totalSrtDurationSec, 4.1);
});

test('parseTxtScript detects speaker prefixes while ignoring URLs and timestamps', () => {
  const raw = `Caballero Aldric: Preparad las antorchas.

[Sabia Lyra] El archivo está abierto.

Visita https://ejemplo.local para más notas.`;

  const res = parseTxtScript(raw, {
    splitMode: 'paragraphs',
    detectSpeakerPrefix: true,
    defaultPauseAfterMs: 350,
  });
  assert.equal(res.drafts.length, 3);
  assert.equal(res.drafts[0].title, 'Caballero Aldric');
  assert.equal(res.drafts[0].text, 'Preparad las antorchas.');
  assert.equal(res.drafts[1].title, 'Sabia Lyra');
  assert.equal(res.drafts[1].text, 'El archivo está abierto.');
  assert.equal(extractSpeakerPrefix('12:30 cambio de guardia').speaker, null);
});

test('find/replace supports case-sensitive, whole-word, and regex modes', () => {
  const block = migrateLegacySegmentToBlock({
    id: 'b1',
    title: 'Escena',
    text: 'Voz y voces. VOZ alta en la torre.',
  });

  const wholeCase = findMatchesInBlocks([block], 'Voz', {
    caseSensitive: true,
    wholeWord: true,
    useRegex: false,
    onlySelected: false,
  });
  assert.equal(wholeCase.error, null);
  assert.equal(wholeCase.matches.length, 1);

  const replaced = replaceAllMatchesInBlocks(
    [block],
    '\\bvoz\\b',
    'eco',
    {
      caseSensitive: false,
      wholeWord: false,
      useRegex: true,
      onlySelected: false,
    },
  );
  assert.equal(replaced.error, null);
  assert.equal(replaced.replacementsCount, 2);
  assert.equal(replaced.blocks[0].text, 'eco y voces. eco alta en la torre.');
});

test('applyPronunciationDictionary transforms TTS text non-destructively', () => {
  const visual = 'El Autómata K-09 reportó error 404 en el K-090.';
  const result = applyPronunciationDictionary(visual, [
    {
      id: 'r1',
      original: 'K-09',
      replacement: 'Ka cero nueve',
      enabled: true,
      caseSensitive: false,
      wholeWord: true,
      isRegex: false,
    },
    {
      id: 'r2',
      original: '404',
      replacement: 'cuatrocientos cuatro',
      enabled: true,
      caseSensitive: false,
      wholeWord: true,
      isRegex: false,
    },
  ]);

  assert.equal(result.appliedCount, 2);
  assert.equal(
    result.resolvedText,
    'El Autómata Ka cero nueve reportó error cuatrocientos cuatro en el K-090.',
  );
  // Source string untouched
  assert.equal(visual, 'El Autómata K-09 reportó error 404 en el K-090.');
});

test('countTextMetrics and estimateBlockDurationSec return deterministic values', () => {
  const metrics = countTextMetrics('Hola mundo desde VoiceForge');
  assert.equal(metrics.words, 4);
  assert.equal(metrics.lines, 1);
  assert.ok(metrics.chars > metrics.charsNoSpaces);

  const durSlow = estimateBlockDurationSec('Hola mundo desde VoiceForge.', 0.8, 100, 200);
  const durFast = estimateBlockDurationSec('Hola mundo desde VoiceForge.', 1.4, 100, 200);
  assert.ok(durSlow > durFast);
});
