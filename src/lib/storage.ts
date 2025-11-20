import { BaseDirectory, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { createId } from "@/lib/id";
import type {
  GenerationRecord,
  Project,
  ProjectMode,
  PromptSettings,
  SoundProjectConfig,
  ThemeMode,
  VoiceProjectConfig,
} from "@/lib/types";

const STORAGE_FILE = "elevenlabs-dashboard.json";

const DEFAULT_SFX_MODEL = "eleven_text_to_sound_v2";
const DEFAULT_OUTPUT_FORMAT = "mp3_44100_128";

const isBrowser = typeof window !== "undefined";

const ensureSoundConfig = (config?: SoundProjectConfig): SoundProjectConfig => ({
  maxDurationSeconds: config?.maxDurationSeconds ?? 12,
  modelId: config?.modelId ?? DEFAULT_SFX_MODEL,
  outputFormat: config?.outputFormat ?? DEFAULT_OUTPUT_FORMAT,
});

const ensureVoiceConfig = (config?: VoiceProjectConfig): VoiceProjectConfig => ({
  languageCode: config?.languageCode ?? "en",
  outputFormat: config?.outputFormat ?? "mp3_44100_128",
  enableTimestamps: config?.enableTimestamps ?? true,
  applyNormalization: config?.applyNormalization ?? "auto",
});

const upgradePreset = (
  preset: Partial<PromptSettings>,
  fallbackMode: ProjectMode,
): PromptSettings => ({
  id: preset.id ?? createId(),
  title: preset.title ?? "Untitled preset",
  mode: preset.mode === "voice" ? "voice" : fallbackMode,
  text: preset.text ?? "",
  promptInfluence: preset.promptInfluence ?? 0.65,
  durationSeconds: preset.durationSeconds ?? 8,
  loop: preset.loop ?? false,
  volumePercent: preset.volumePercent ?? 100,
  voiceId: preset.voiceId,
  modelId: preset.modelId,
  languageCode: preset.languageCode,
  outputFormat: preset.outputFormat,
  enableTimestamps: preset.enableTimestamps,
  applyNormalization: preset.applyNormalization,
});

const upgradeHistory = (
  record: Partial<GenerationRecord>,
  fallbackMode: ProjectMode,
): GenerationRecord => ({
  id: record.id ?? createId(),
  promptText: record.promptText ?? "",
  createdAt: record.createdAt ?? new Date().toISOString(),
  status: record.status ?? (record.audioDataUrl ? "ready" : "pending"),
  mode: record.mode === "voice" ? "voice" : fallbackMode,
  audioDataUrl: record.audioDataUrl,
  promptInfluence: record.promptInfluence ?? 0.65,
  durationSeconds: record.durationSeconds ?? 8,
  loop: record.loop ?? false,
  volumePercent: record.volumePercent ?? 100,
  outputFormat: record.outputFormat,
  languageCode: record.languageCode,
  enableTimestamps: record.enableTimestamps,
  alignment: record.alignment ?? null,
  normalizedAlignment: record.normalizedAlignment ?? null,
  errorMessage: record.errorMessage,
  presetTitle: record.presetTitle,
});

const upgradeProject = (project: Partial<Project>): Project => {
  const mode: ProjectMode = project.mode === "voice" ? "voice" : "sfx";
  return {
    id: project.id ?? createId(),
    name: project.name ?? "Untitled project",
    createdAt: project.createdAt ?? new Date().toISOString(),
    updatedAt: project.updatedAt ?? new Date().toISOString(),
    mode,
    promptPresets: (project.promptPresets ?? []).map((preset) => upgradePreset(preset, mode)),
    history: (project.history ?? []).map((entry) => upgradeHistory(entry, mode)),
    soundConfig:
      mode === "sfx"
        ? ensureSoundConfig(project.soundConfig as SoundProjectConfig | undefined)
        : undefined,
    voiceConfig:
      mode === "voice"
        ? ensureVoiceConfig(project.voiceConfig as VoiceProjectConfig | undefined)
        : undefined,
  };
};

type PersistedStatePayload = {
  projects?: Partial<Project>[];
  apiKey?: string;
  theme?: ThemeMode | null;
  activeProjectId?: string | null;
};

type StorageState = {
  projects: Project[];
  apiKey: string;
  theme: ThemeMode;
  activeProjectId: string | null;
};

let cachedState: StorageState | null = null;
let pendingStatePromise: Promise<StorageState> | null = null;

const readFilePayload = async (): Promise<PersistedStatePayload | null> => {
  if (!isBrowser) return null;
  try {
    const raw = await readTextFile(STORAGE_FILE, { baseDir: BaseDirectory.AppLocalData });
    return JSON.parse(raw) as PersistedStatePayload;
  } catch {
    return null;
  }
};

const writeFilePayload = async (payload: PersistedStatePayload) => {
  if (!isBrowser) return false;
  try {
    await writeTextFile(STORAGE_FILE, JSON.stringify(payload, null, 2), {
      baseDir: BaseDirectory.AppLocalData,
    });
    return true;
  } catch (error) {
    console.warn("Failed to persist dashboard state", error);
    return false;
  }
};

const getPreferredSystemTheme = (): ThemeMode => {
  if (isBrowser && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "dark";
};

const normalizeState = (payload: PersistedStatePayload | null): StorageState => {
  const projects = (payload?.projects ?? []).map(upgradeProject);
  const themeCandidate = payload?.theme;
  const theme: ThemeMode = themeCandidate === "light" || themeCandidate === "dark"
    ? themeCandidate
    : getPreferredSystemTheme();
  return {
    projects,
    apiKey: payload?.apiKey ?? "",
    theme,
    activeProjectId: payload?.activeProjectId ?? null,
  };
};

const serializeState = (state: StorageState): PersistedStatePayload => ({
  projects: state.projects,
  apiKey: state.apiKey,
  theme: state.theme,
  activeProjectId: state.activeProjectId,
});

const ensureState = async (): Promise<StorageState> => {
  if (cachedState) return cachedState;
  if (!pendingStatePromise) {
    pendingStatePromise = (async () => {
      const filePayload = await readFilePayload();
      const state = normalizeState(filePayload);
      cachedState = state;
      await writeFilePayload(serializeState(state));
      return state;
    })().finally(() => {
      pendingStatePromise = null;
    });
  }
  return pendingStatePromise;
};

const persistState = async () => {
  if (!cachedState) return;
  const payload = serializeState(cachedState);
  await writeFilePayload(payload);
};

export const loadProjects = async (): Promise<Project[]> => {
  const state = await ensureState();
  return state.projects;
};

export const persistProjects = async (projects: Project[]) => {
  const state = await ensureState();
  state.projects = projects;
  await persistState();
};

export const loadApiKey = async (): Promise<string> => {
  const state = await ensureState();
  return state.apiKey;
};

export const persistApiKey = async (value: string) => {
  const state = await ensureState();
  state.apiKey = value;
  await persistState();
};

export const loadThemePreference = async (): Promise<ThemeMode> => {
  const state = await ensureState();
  return state.theme;
};

export const persistThemePreference = async (theme: ThemeMode) => {
  const state = await ensureState();
  state.theme = theme;
  await persistState();
};

export const loadActiveProjectId = async (): Promise<string | null> => {
  const state = await ensureState();
  return state.activeProjectId;
};

export const persistActiveProjectId = async (projectId: string | null) => {
  const state = await ensureState();
  state.activeProjectId = projectId;
  await persistState();
};
