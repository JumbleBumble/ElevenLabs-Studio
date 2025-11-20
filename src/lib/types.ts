export type ThemeMode = "light" | "dark";
export type ProjectMode = "sfx" | "voice";
export type GenerationStatus = "pending" | "ready" | "error";
export type NormalizationMode = "auto" | "on" | "off";

export interface SoundProjectConfig {
  maxDurationSeconds: number;
  modelId: string;
  outputFormat: string;
}

export interface VoiceProjectConfig {
  languageCode: string;
  outputFormat: string;
  enableTimestamps: boolean;
  applyNormalization: NormalizationMode;
}

export interface PromptSettings {
  id: string;
  title: string;
  mode: ProjectMode;
  text: string;
  promptInfluence: number;
  durationSeconds: number;
  loop: boolean;
  volumePercent: number;
  voiceId?: string;
  modelId?: string;
  languageCode?: string;
  outputFormat?: string;
  enableTimestamps?: boolean;
  applyNormalization?: NormalizationMode;
}

export interface AlignmentTrack {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

export interface VoiceLineResult {
  audioDataUrl: string;
  alignment?: AlignmentTrack | null;
  normalizedAlignment?: AlignmentTrack | null;
}

export interface GenerationRecord {
  id: string;
  promptText: string;
  createdAt: string;
  status: GenerationStatus;
  mode: ProjectMode;
  audioDataUrl?: string;
  promptInfluence: number;
  durationSeconds: number;
  loop: boolean;
  volumePercent: number;
  outputFormat?: string;
  languageCode?: string;
  enableTimestamps?: boolean;
  alignment?: AlignmentTrack | null;
  normalizedAlignment?: AlignmentTrack | null;
  errorMessage?: string;
  presetTitle?: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  mode: ProjectMode;
  promptPresets: PromptSettings[];
  history: GenerationRecord[];
  soundConfig?: SoundProjectConfig;
  voiceConfig?: VoiceProjectConfig;
}

export interface ElevenLabsVoiceSummary {
  voice_id: string;
  name: string;
  description?: string;
  preview_url?: string;
}

export interface VoiceSettings {
  stability?: number;
  similarity_boost?: number;
  style?: number;
  use_speaker_boost?: boolean;
}

export interface SoundEffectPayload {
  modelId: string;
  text: string;
  promptInfluence: number;
  durationSeconds: number;
  loop: boolean;
  outputFormat: string;
}

export interface VoiceLinePayload {
  voiceId: string;
  modelId: string;
  text: string;
  languageCode?: string;
  outputFormat: string;
  promptInfluence: number;
  applyNormalization: NormalizationMode;
  seed?: number;
  previousText?: string;
  nextText?: string;
  enableTimestamps: boolean;
}
