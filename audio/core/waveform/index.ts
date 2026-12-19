export {
  PYRAMID_BUCKET_SIZES,
  WaveformPeakPyramid,
} from './WaveformPeakPyramid';
export type {
  PeakSampleSummary,
  WaveformPyramidLevel,
} from './WaveformPeakPyramid';
export {
  addMarker,
  buildFadeCurveArray,
  cloneEditDocument,
  createDefaultEditDocument,
  deleteRangeFromDocument,
  detectSilencesInDocument,
  evaluateFadeGain,
  evaluateRegionGainAtLocalSec,
  findRegionAtTime,
  getDocumentDurationSec,
  getPlacedRegions,
  isDocumentEdited,
  mapTimelineSecToSourceSample,
  moveMarker,
  removeMarker,
  removeSilencesFromDocument,
  resetDocumentToOriginal,
  setRegionFades,
  splitDocumentAtTime,
  trimDocumentToRange,
  updateMarker,
} from './WaveformEditModel';
export type {
  DetectedSilenceInterval,
  FadeCurveType,
  PlacedWaveformRegion,
  SetRegionFadesPatch,
  SilenceDetectionOptions,
  WaveformEditDocument,
  WaveformMarker,
  WaveformMarkerKind,
  WaveformRegion,
} from './WaveformEditModel';
