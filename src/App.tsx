import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import type {
  ElevenLabsVoiceSummary,
  GenerationRecord,
  GenerationStatus,
  NormalizationMode,
  Project,
  ProjectMode,
  PromptSettings,
  ThemeMode,
  VoiceLinePayload,
} from "@/lib/types";
import {
  loadProjects,
  persistProjects,
  loadApiKey,
  persistApiKey,
  loadThemePreference,
  persistThemePreference,
  loadActiveProjectId,
  persistActiveProjectId,
} from "@/lib/storage";
import { createId } from "@/lib/id";
import { fetchVoices, generateSoundEffect, convertVoiceLines } from "@/lib/elevenlabs";
import { remasterAudioDataUrl } from "@/lib/audio";

const DEFAULT_VOICE_MODEL = "eleven_multilingual_v2";
const DEFAULT_SFX_MODEL = "eleven_text_to_sound_v2";
const DEFAULT_OUTPUT_FORMAT = "mp3_44100_128";
const MIN_SFX_DURATION = 0.5;

type SliderStyle = CSSProperties & {
  "--slider-fill"?: string;
};

const sliderFillStyle = (value: number, min: number, max: number): SliderStyle => {
  const fraction = (value - min) / (max - min || 1);
  const clamped = Math.min(1, Math.max(0, fraction));
  return {
    "--slider-fill": `${clamped * 100}%`,
  };
};

const cn = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(" ");

const primaryButtonClasses =
  "inline-flex items-center justify-center rounded-full bg-gradient-to-br from-(--accent) to-(--accent-strong) px-5 py-2 font-semibold text-white shadow-[0_15px_30px_rgba(127,93,255,0.35)] transition-transform transform-gpu disabled:opacity-60 disabled:cursor-not-allowed disabled:shadow-none hover:-translate-y-0.5 disabled:hover:translate-y-0";

const ghostButtonClasses =
  "inline-flex items-center justify-center rounded-full bg-transparent px-3 py-1 font-semibold text-(--text) transition-colors hover:bg-[rgba(255,255,255,0.08)]";

const pillBaseClasses =
  "inline-flex self-start rounded-full px-3 py-1 text-[0.7rem] uppercase tracking-[0.1em]";

const subtlePillClasses = cn(
  pillBaseClasses,
  "border border-(--border) bg-[rgba(255,255,255,0.04)] text-(--text-muted)",
);

const errorPillClasses = cn(pillBaseClasses, "bg-[rgba(255,87,87,0.18)] text-[#ff6b6b]");

const defaultPillClasses = cn(pillBaseClasses, "bg-[rgba(255,255,255,0.08)] text-(--text)");

const baseLabelClasses = "flex flex-col gap-2 text-sm font-medium text-(--text) mb-4";

const baseFieldClasses =
  "w-full rounded-[14px] border border-(--border) bg-(--surface-muted) px-4 py-3 text-base font-medium text-(--text) placeholder:text-(--text-muted) focus:outline-none focus:ring-2 focus:ring-(--accent)";

const baseTextareaClasses = cn(baseFieldClasses, "min-h-[120px] resize-y");

const cardClasses =
  "flex flex-col gap-4 rounded-[24px] border border-(--border) bg-(--surface-strong) p-6 shadow-[0_40px_120px_rgba(0,0,0,0.25)]";

type OutputFormatOption = {
  value: string;
  label: string;
  description?: string;
};

const OUTPUT_FORMAT_OPTIONS: OutputFormatOption[] = [
  { value: "mp3_44100_128", label: "MP3 44.1kHz · 128kbps" },
  { value: "mp3_44100_192", label: "MP3 44.1kHz · 192kbps" },
  { value: "wav_44100", label: "WAV 44.1kHz · 16-bit" },
];

const parseFormatSelection = (value: string) => {
  if (value.startsWith("wav")) {
    return {
      apiFormat: "mp3_44100_192",
      forceWav: true,
    };
  }
  return { apiFormat: value, forceWav: false };
};

const VOICE_MODELS = [
  { id: "eleven_multilingual_v2", label: "Multilingual v2 (HQ)" },
  { id: "eleven_flash_v2_5", label: "Flash v2.5 (fast)" },
  { id: "eleven_turbo_v2_5", label: "Turbo v2.5 (low latency)" },
];

const SOUND_MODELS = [
  { id: "eleven_text_to_sound_v2", label: "Text to Sound v2" },
];

type FormState = {
  promptText: string;
  promptInfluence: number;
  durationSeconds: number;
  loop: boolean;
  volumePercent: number;
  voiceId: string;
  voiceModelId: string;
  soundModelId: string;
  voiceOutputFormat: string;
  soundOutputFormat: string;
  languageCode: string;
  applyNormalization: NormalizationMode;
  enableTimestamps: boolean;
  presetTitle: string;
  previousText: string;
  nextText: string;
};

const createInitialFormState = (): FormState => ({
  promptText: "",
  promptInfluence: 0.65,
  durationSeconds: 6,
  loop: false,
  volumePercent: 100,
  voiceId: "",
  voiceModelId: DEFAULT_VOICE_MODEL,
  soundModelId: DEFAULT_SFX_MODEL,
  voiceOutputFormat: DEFAULT_OUTPUT_FORMAT,
  soundOutputFormat: DEFAULT_OUTPUT_FORMAT,
  languageCode: "en",
  applyNormalization: "auto",
  enableTimestamps: true,
  presetTitle: "",
  previousText: "",
  nextText: "",
});

type ApiStatus =
  | { variant: "idle"; message: string }
  | { variant: "loading"; message: string }
  | { variant: "ready"; message: string }
  | { variant: "error"; message: string };

function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiStatus, setApiStatus] = useState<ApiStatus>({
    variant: "loading",
    message: "Loading saved workspace",
  });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [projectsData, apiKeyValue, themeValue, storedActiveProjectId] = await Promise.all([
          loadProjects(),
          loadApiKey(),
          loadThemePreference(),
          loadActiveProjectId(),
        ]);
        if (cancelled) return;
        setProjects(projectsData);
        setTheme(themeValue);
        setApiKey(apiKeyValue);
        setApiKeyInput(apiKeyValue);
        const resolvedActiveProject = storedActiveProjectId ?? projectsData[0]?.id ?? null;
        setActiveProjectId(resolvedActiveProject);
        if (!storedActiveProjectId && resolvedActiveProject) {
          void persistActiveProjectId(resolvedActiveProject);
        }
        setApiStatus({
          variant: apiKeyValue ? "loading" : "idle",
          message: apiKeyValue ? "Connecting to ElevenLabs" : "Provide your API key",
        });
      } catch (error) {
        console.error("Failed to load persisted state", error);
        if (!cancelled) {
          setApiStatus({
            variant: "error",
            message: "Failed to load saved settings",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const [voices, setVoices] = useState<ElevenLabsVoiceSummary[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>(createInitialFormState);
  const [newProjectMode, setNewProjectMode] = useState<ProjectMode>("sfx");

  const currentProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  const sortedHistory = useMemo(() => {
    if (!currentProject) return [] as GenerationRecord[];
    return [...currentProject.history].sort((a, b) =>
      a.createdAt < b.createdAt ? 1 : -1,
    );
  }, [currentProject]);

  const persistProjectsState = (updater: (prev: Project[]) => Project[]) => {
    setProjects((prev) => {
      const next = updater(prev);
      void persistProjects(next);
      return next;
    });
  };

  const touchProject = (projectId: string, updater: (project: Project) => Project) => {
    persistProjectsState((prev) =>
      prev.map((project) =>
        project.id === projectId
          ? updater({ ...project, updatedAt: new Date().toISOString() })
          : project,
      ),
    );
  };

  const handleThemeToggle = () => {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      void persistThemePreference(next);
      return next;
    });
  };

  const handleSaveApiKey = () => {
    const trimmed = apiKeyInput.trim();
    setApiKey(trimmed);
    void persistApiKey(trimmed);
    setApiStatus({
      variant: trimmed ? "loading" : "idle",
      message: trimmed ? "Connecting to ElevenLabs" : "Provide your API key",
    });
  };

  const createSoundConfig = () => ({
    maxDurationSeconds: 12,
    modelId: DEFAULT_SFX_MODEL,
    outputFormat: DEFAULT_OUTPUT_FORMAT,
  });

  const createVoiceConfig = () => ({
    languageCode: "en",
    outputFormat: DEFAULT_OUTPUT_FORMAT,
    enableTimestamps: true,
    applyNormalization: "auto" as NormalizationMode,
  });

  const handleCreateProject = () => {
    const now = new Date().toISOString();
    const modeLabel = newProjectMode === "sfx" ? "Sound FX" : "Voice";
    const count = projects.filter((project) => project.mode === newProjectMode).length + 1;
    const newProject: Project = {
      id: createId(),
      name: `${modeLabel} Project ${count}`,
      createdAt: now,
      updatedAt: now,
      mode: newProjectMode,
      promptPresets: [],
      history: [],
      soundConfig: newProjectMode === "sfx" ? createSoundConfig() : undefined,
      voiceConfig: newProjectMode === "voice" ? createVoiceConfig() : undefined,
    };
    persistProjectsState((prev) => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    void persistActiveProjectId(newProject.id);
  };

  const handleRenameProject = (projectId: string, name: string) => {
    if (!name.trim()) return;
    touchProject(projectId, (project) => ({ ...project, name: name.trim() }));
  };

  const handleDeleteProject = (projectId: string) => {
    setProjects((prev) => {
      const filtered = prev.filter((project) => project.id !== projectId);
      void persistProjects(filtered);
      if (activeProjectId === projectId) {
        const nextActive = filtered[0]?.id ?? null;
        setActiveProjectId(nextActive);
        void persistActiveProjectId(nextActive);
      }
      return filtered;
    });
  };

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    void persistActiveProjectId(projectId);
  };

  const handleSavePreset = () => {
    if (!currentProject || !formState.presetTitle.trim()) return;
    const preset: PromptSettings = {
      id: createId(),
      title: formState.presetTitle.trim(),
      mode: currentProject.mode,
      text: formState.promptText,
      promptInfluence: formState.promptInfluence,
      durationSeconds: formState.durationSeconds,
      loop: formState.loop,
      volumePercent: formState.volumePercent,
      modelId:
        currentProject.mode === "voice" ? formState.voiceModelId : formState.soundModelId,
      outputFormat:
        currentProject.mode === "voice"
          ? formState.voiceOutputFormat
          : formState.soundOutputFormat,
      voiceId: currentProject.mode === "voice" ? formState.voiceId : undefined,
      languageCode: currentProject.mode === "voice" ? formState.languageCode : undefined,
      enableTimestamps:
        currentProject.mode === "voice" ? formState.enableTimestamps : undefined,
      applyNormalization:
        currentProject.mode === "voice" ? formState.applyNormalization : undefined,
    };
    touchProject(currentProject.id, (project) => ({
      ...project,
      promptPresets: [preset, ...project.promptPresets],
    }));
    setFormState((prev) => ({ ...prev, presetTitle: "" }));
  };

  const handleApplyPreset = (preset: PromptSettings) => {
    setFormState((prev) => ({
      ...prev,
      promptText: preset.text,
      promptInfluence: preset.promptInfluence,
      durationSeconds: preset.durationSeconds,
      loop: preset.loop,
  volumePercent: preset.volumePercent ?? prev.volumePercent,
      voiceId: preset.voiceId ?? prev.voiceId,
      voiceModelId: preset.modelId ?? prev.voiceModelId,
      soundModelId: preset.modelId ?? prev.soundModelId,
      voiceOutputFormat: preset.outputFormat ?? prev.voiceOutputFormat,
      soundOutputFormat: preset.outputFormat ?? prev.soundOutputFormat,
      languageCode: preset.languageCode ?? prev.languageCode,
      enableTimestamps:
        typeof preset.enableTimestamps === "boolean"
          ? preset.enableTimestamps
          : prev.enableTimestamps,
      applyNormalization: preset.applyNormalization ?? prev.applyNormalization,
    }));
  };

  const handleDeletePreset = (presetId: string) => {
    if (!currentProject) return;
    touchProject(currentProject.id, (project) => ({
      ...project,
      promptPresets: project.promptPresets.filter((preset) => preset.id !== presetId),
    }));
  };

  const handleGeneration = async () => {
    if (!currentProject) return;
    if (!apiKey) {
      setGenerationError("Add your ElevenLabs API key first.");
      return;
    }
    if (!formState.promptText.trim()) {
      setGenerationError("Prompt text is required.");
      return;
    }
    if (currentProject.mode === "voice" && !formState.voiceId) {
      setGenerationError("Select a voice to generate audio.");
      return;
    }

    setGenerationError(null);
    setIsGenerating(true);

    const recordId = createId();
    const pendingRecord: GenerationRecord = {
      id: recordId,
      promptText: formState.promptText,
      createdAt: new Date().toISOString(),
      status: "pending",
      mode: currentProject.mode,
      promptInfluence: formState.promptInfluence,
      durationSeconds: formState.durationSeconds,
      loop: currentProject.mode === "sfx" ? formState.loop : false,
      volumePercent: formState.volumePercent,
      presetTitle: formState.presetTitle || undefined,
      outputFormat:
        currentProject.mode === "voice"
          ? formState.voiceOutputFormat
          : formState.soundOutputFormat,
      languageCode: currentProject.mode === "voice" ? formState.languageCode : undefined,
      enableTimestamps:
        currentProject.mode === "voice" ? formState.enableTimestamps : undefined,
    };

    touchProject(currentProject.id, (project) => ({
      ...project,
      history: [pendingRecord, ...project.history],
    }));

    try {
      if (currentProject.mode === "sfx") {
        const soundConfig = currentProject.soundConfig ?? createSoundConfig();
        const cappedDuration = Math.min(
          Math.max(formState.durationSeconds, MIN_SFX_DURATION),
          soundConfig.maxDurationSeconds,
        );
        if (cappedDuration !== formState.durationSeconds) {
          setFormState((prev) => ({ ...prev, durationSeconds: cappedDuration }));
        }
        const soundFormat = parseFormatSelection(formState.soundOutputFormat);
        const audioDataUrl = await generateSoundEffect(apiKey, {
          text: formState.promptText,
          modelId: formState.soundModelId || soundConfig.modelId,
          promptInfluence: Number(formState.promptInfluence.toFixed(2)),
          durationSeconds: cappedDuration,
          loop: formState.loop,
          outputFormat: soundFormat.apiFormat,
        });
        let remastered = audioDataUrl;
        try {
          remastered = await remasterAudioDataUrl(audioDataUrl, {
            volumePercent: formState.volumePercent,
            forceWavOutput: soundFormat.forceWav || formState.volumePercent !== 100,
          });
        } catch (error) {
          console.warn("Volume remaster failed", error);
        }
        touchProject(currentProject.id, (project) => ({
          ...project,
          history: project.history.map((entry) =>
            entry.id === recordId
              ? { ...entry, status: "ready" as GenerationStatus, audioDataUrl: remastered }
              : entry,
          ),
        }));
      } else {
        const voiceFormat = parseFormatSelection(formState.voiceOutputFormat);
        const payload: VoiceLinePayload = {
          voiceId: formState.voiceId,
          modelId: formState.voiceModelId,
          text: formState.promptText,
          languageCode: formState.languageCode,
          outputFormat: voiceFormat.apiFormat,
          promptInfluence: Number(formState.promptInfluence.toFixed(2)),
          applyNormalization: formState.applyNormalization,
          previousText: formState.previousText || undefined,
          nextText: formState.nextText || undefined,
          enableTimestamps: formState.enableTimestamps,
        };
        const result = await convertVoiceLines(apiKey, payload);
        let remastered = result.audioDataUrl;
        try {
          remastered = await remasterAudioDataUrl(result.audioDataUrl, {
            volumePercent: formState.volumePercent,
            forceWavOutput: voiceFormat.forceWav || formState.volumePercent !== 100,
          });
        } catch (error) {
          console.warn("Volume remaster failed", error);
        }
        touchProject(currentProject.id, (project) => ({
          ...project,
          history: project.history.map((entry) =>
            entry.id === recordId
              ? {
                  ...entry,
                  status: "ready" as GenerationStatus,
                  audioDataUrl: remastered,
                  alignment: result.alignment,
                  normalizedAlignment: result.normalizedAlignment,
                }
              : entry,
          ),
        }));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to generate audio";
      setGenerationError(message);
      touchProject(currentProject.id, (project) => ({
        ...project,
        history: project.history.map((entry) =>
          entry.id === recordId
            ? { ...entry, status: "error" as GenerationStatus, errorMessage: message }
            : entry,
        ),
      }));
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!apiKey) {
      setVoices([]);
      setApiStatus({ variant: "idle", message: "Provide your API key" });
      return;
    }
    let cancelled = false;
    (async () => {
      setApiStatus({ variant: "loading", message: "Fetching voices" });
      try {
        const voiceList = await fetchVoices(apiKey);
        if (cancelled) return;
        setVoices(voiceList);
        setApiStatus({
          variant: "ready",
          message: `Connected • ${voiceList.length} voices available`,
        });
        setVoiceError(null);
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Unable to fetch voices";
        setVoiceError(message);
        setApiStatus({ variant: "error", message });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [apiKey]);

  useEffect(() => {
    if (!currentProject || currentProject.mode !== "voice") return;
    if (!voices.length) return;
    setFormState((prev) => {
      if (prev.voiceId && voices.some((voice) => voice.voice_id === prev.voiceId)) {
        return prev;
      }
      return { ...prev, voiceId: voices[0]?.voice_id ?? prev.voiceId };
    });
  }, [voices, currentProject?.id]);

  useEffect(() => {
    if (!currentProject) return;
    setFormState((prev) => {
      const next = { ...prev };
      if (currentProject.mode === "sfx") {
        const cfg = currentProject.soundConfig ?? createSoundConfig();
        next.soundModelId = cfg.modelId;
        next.soundOutputFormat = cfg.outputFormat;
        next.durationSeconds = Math.min(
          Math.max(next.durationSeconds, MIN_SFX_DURATION),
          cfg.maxDurationSeconds,
        );
      } else {
        const cfg = currentProject.voiceConfig ?? createVoiceConfig();
        next.voiceOutputFormat = cfg.outputFormat;
        next.languageCode = cfg.languageCode;
        next.applyNormalization = cfg.applyNormalization;
        next.enableTimestamps = cfg.enableTimestamps;
      }
      return next;
    });
  }, [currentProject?.id]);

  const formatModeLabel = (mode: ProjectMode) => (mode === "sfx" ? "Sound FX" : "Voice lines");

  return (
  <div className="grid min-h-screen grid-cols-1 bg-(--surface) text-(--text) lg:grid-cols-[280px_1fr]">
  <aside className="flex flex-row gap-4 overflow-x-auto border-b border-(--border) bg-(--sidebar) p-6 shadow-[12px_0_40px_var(--shadow-color)] lg:h-full lg:flex-col lg:items-stretch lg:gap-6 lg:overflow-y-auto lg:border-b-0 lg:border-r">
  <div className="flex min-w-60 flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="mb-1 text-[0.75rem] uppercase tracking-[0.16em] text-(--text-muted)">Projects</p>
              <h1 className="m-0 text-lg font-semibold text-(--text)">ElevenLabs Studio</h1>
            </div>
            <button className={ghostButtonClasses} onClick={handleThemeToggle}>
              {theme === "light" ? "🌙" : "☀️"}
            </button>
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex gap-1 rounded-full border border-(--border) bg-(--surface-muted) p-1">
              <button
                type="button"
                className={cn(
                  "flex-1 rounded-full border border-transparent px-3 py-1 text-sm font-semibold text-(--text-muted) transition",
                  newProjectMode === "sfx" &&
                    "border-(--border) bg-(--surface-strong) text-(--text) shadow-inner",
                )}
                onClick={() => setNewProjectMode("sfx")}
              >
                Sound FX
              </button>
              <button
                type="button"
                className={cn(
                  "flex-1 rounded-full border border-transparent px-3 py-1 text-sm font-semibold text-(--text-muted) transition",
                  newProjectMode === "voice" &&
                    "border-(--border) bg-(--surface-strong) text-(--text) shadow-inner",
                )}
                onClick={() => setNewProjectMode("voice")}
              >
                Voice Lines
              </button>
            </div>
            <button className={primaryButtonClasses} onClick={handleCreateProject}>
              + New {newProjectMode === "sfx" ? "Sound FX" : "Voice"} project
            </button>
          </div>
        </div>
        <ul className="flex flex-1 list-none gap-3 overflow-x-auto p-0 lg:flex-col lg:gap-3 lg:overflow-y-auto">
          {projects.map((project) => (
            <li
              key={project.id}
              className={cn(
                "flex min-w-[220px] flex-col gap-2 rounded-2xl border border-(--border) bg-[rgba(255,255,255,0.02)] p-4 transition-shadow",
                project.id === activeProjectId &&
                  "border-(--accent) shadow-[0_10px_30px_rgba(127,93,255,0.25)]",
              )}
            >
              <button
                className="w-full bg-transparent text-left text-base font-semibold text-(--text) focus:outline-none"
                onClick={() => handleSelectProject(project.id)}
              >
                {project.name}
              </button>
              <span className={subtlePillClasses}>{formatModeLabel(project.mode)}</span>
              <div className="mt-1 flex gap-1">
                <button
                  className={ghostButtonClasses}
                  onClick={() => {
                    if (typeof window === "undefined") return;
                    const nextName = window.prompt("Rename project", project.name);
                    if (nextName) handleRenameProject(project.id, nextName);
                  }}
                >
                  ✏️
                </button>
                <button className={ghostButtonClasses} onClick={() => handleDeleteProject(project.id)}>
                  🗑️
                </button>
              </div>
              <span className="text-xs text-(--text-muted)">
                Updated {new Date(project.updatedAt).toLocaleDateString()}
              </span>
            </li>
          ))}
          {projects.length === 0 && (
            <li className="min-w-[220px] text-(--text-muted) italic">Create your first project</li>
          )}
        </ul>
      </aside>

      <section className="flex flex-col gap-6 px-6 py-8 lg:p-10">
        <div className={cn(cardClasses, "gap-4")}>
          <div>
            <p className="mb-1 text-[0.75rem] uppercase tracking-[0.16em] text-(--text-muted)">ElevenLabs connection</p>
            <h2 className="text-2xl font-semibold">API key</h2>
            <p className="text-sm text-(--text-muted)">Stored locally in encrypted storage.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              className={baseFieldClasses}
              type="password"
              placeholder="xi-api-key..."
              value={apiKeyInput}
              onChange={(event) => setApiKeyInput(event.target.value)}
            />
            <button className={primaryButtonClasses} onClick={handleSaveApiKey}>
              Save
            </button>
          </div>
          <p
            className={cn(
              "text-sm",
              apiStatus.variant === "ready"
                ? "text-[#48ffa7]"
                : apiStatus.variant === "error"
                  ? "text-[#ff7f7f]"
                  : "text-(--text-muted)",
            )}
          >
            {apiStatus.message}
          </p>
          {voiceError && <p className="text-sm text-[#ff7f7f]">{voiceError}</p>}
        </div>

        {currentProject ? (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div className={cardClasses}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="mb-1 text-[0.75rem] uppercase tracking-[0.16em] text-(--text-muted)">Prompt</p>
                  <h2 className="text-2xl font-semibold">Generation controls</h2>
                </div>
                <span className={subtlePillClasses}>{formatModeLabel(currentProject.mode)}</span>
              </div>
              <label className={baseLabelClasses}>
                Prompt text
                <textarea
                  className={baseTextareaClasses}
                  value={formState.promptText}
                  rows={4}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, promptText: event.target.value }))
                  }
                />
              </label>
              <label className={baseLabelClasses}>
                Prompt influence ({Math.round(formState.promptInfluence * 100)}%)
                <input
                  className="w-full"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={formState.promptInfluence}
                  style={sliderFillStyle(formState.promptInfluence, 0, 1)}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      promptInfluence: Number(event.target.value),
                    }))
                  }
                />
              </label>
              <label className={baseLabelClasses}>
                Output volume ({formState.volumePercent}%)
                <input
                  className="w-full"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={formState.volumePercent}
                  style={sliderFillStyle(formState.volumePercent, 10, 100)}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      volumePercent: Number(event.target.value),
                    }))
                  }
                />
              </label>
              {currentProject.mode === "voice" ? (
                <>
                  <label className={baseLabelClasses}>
                    Voice
                    <select
                      className={baseFieldClasses}
                      value={formState.voiceId}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, voiceId: event.target.value }))
                      }
                    >
                      <option value="" disabled>
                        {voices.length ? "Select a voice" : "Add API key to load voices"}
                      </option>
                      {voices.map((voice) => (
                        <option key={voice.voice_id} value={voice.voice_id}>
                          {voice.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <label className={baseLabelClasses}>
                      Model
                      <select
                        className={baseFieldClasses}
                        value={formState.voiceModelId}
                        onChange={(event) =>
                          setFormState((prev) => ({ ...prev, voiceModelId: event.target.value }))
                        }
                      >
                        {VOICE_MODELS.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={baseLabelClasses}>
                      Output format
                      <select
                        className={baseFieldClasses}
                        value={formState.voiceOutputFormat}
                        onChange={(event) =>
                          setFormState((prev) => ({ ...prev, voiceOutputFormat: event.target.value }))
                        }
                      >
                        {OUTPUT_FORMAT_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <label className={baseLabelClasses}>
                      Language code
                      <input
                        className={baseFieldClasses}
                        value={formState.languageCode}
                        onChange={(event) =>
                          setFormState((prev) => ({ ...prev, languageCode: event.target.value }))
                        }
                      />
                    </label>
                    <label className={baseLabelClasses}>
                      Text normalization
                      <select
                        className={baseFieldClasses}
                        value={formState.applyNormalization}
                        onChange={(event) =>
                          setFormState((prev) => ({
                            ...prev,
                            applyNormalization: event.target.value as NormalizationMode,
                          }))
                        }
                      >
                        <option value="auto">Auto</option>
                        <option value="on">On</option>
                        <option value="off">Off</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <label className="flex items-center gap-2 text-sm font-medium text-(--text)">
                      <input
                        className="h-4 w-4 rounded border-(--border) bg-(--surface-muted) text-(--accent) focus:ring-(--accent)"
                        type="checkbox"
                        checked={formState.enableTimestamps}
                        onChange={(event) =>
                          setFormState((prev) => ({
                            ...prev,
                            enableTimestamps: event.target.checked,
                          }))
                        }
                      />
                      Include timestamps
                    </label>
                  </div>
                  <label className={baseLabelClasses}>
                    Previous line (optional)
                    <input
                      className={baseFieldClasses}
                      value={formState.previousText}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, previousText: event.target.value }))
                      }
                    />
                  </label>
                  <label className={baseLabelClasses}>
                    Next line (optional)
                    <input
                      className={baseFieldClasses}
                      value={formState.nextText}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, nextText: event.target.value }))
                      }
                    />
                  </label>
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <label className={baseLabelClasses}>
                      Model
                      <select
                        className={baseFieldClasses}
                        value={formState.soundModelId}
                        onChange={(event) =>
                          setFormState((prev) => ({ ...prev, soundModelId: event.target.value }))
                        }
                      >
                        {SOUND_MODELS.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={baseLabelClasses}>
                      Output format
                      <select
                        className={baseFieldClasses}
                        value={formState.soundOutputFormat}
                        onChange={(event) =>
                          setFormState((prev) => ({
                            ...prev,
                            soundOutputFormat: event.target.value,
                          }))
                        }
                      >
                        {OUTPUT_FORMAT_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <label className={baseLabelClasses}>
                      Duration (s)
                      <input
                        className={baseFieldClasses}
                        type="number"
                        min={MIN_SFX_DURATION}
                        max={currentProject.soundConfig?.maxDurationSeconds ?? 30}
                        step={0.5}
                        value={formState.durationSeconds}
                        onChange={(event) =>
                          setFormState((prev) => ({
                            ...prev,
                            durationSeconds: Number(event.target.value),
                          }))
                        }
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm font-medium text-(--text)">
                      <input
                        className="h-4 w-4 rounded border-(--border) bg-(--surface-muted) text-(--accent) focus:ring-(--accent)"
                        type="checkbox"
                        checked={formState.loop}
                        onChange={(event) =>
                          setFormState((prev) => ({ ...prev, loop: event.target.checked }))
                        }
                      />
                      Loop seamlessly
                    </label>
                  </div>
                </>
              )}
              <button className={primaryButtonClasses} disabled={isGenerating} onClick={handleGeneration}>
                {isGenerating ? "Generating..." : "Generate audio"}
              </button>
              {generationError && <p className="text-sm text-[#ff7f7f]">{generationError}</p>}
            </div>

            <div className={cardClasses}>
              <p className="mb-1 text-[0.75rem] uppercase tracking-[0.16em] text-(--text-muted)">Presets</p>
              <h2 className="text-2xl font-semibold">Prompt collections</h2>
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <input
                  className={baseFieldClasses}
                  placeholder="Preset title"
                  value={formState.presetTitle}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, presetTitle: event.target.value }))
                  }
                />
                <button className={ghostButtonClasses} onClick={handleSavePreset}>
                  Save preset
                </button>
              </div>
              <ul className="mt-2 flex list-none flex-col gap-3 p-0">
                {currentProject.promptPresets.map((preset) => (
                  <li
                    key={preset.id}
                    className="flex flex-col gap-2 rounded-2xl border border-(--border) bg-(--surface-muted) p-4"
                  >
                    <div>
                      <strong className="text-base font-semibold text-(--text)">{preset.title}</strong>
                      <p className="text-sm text-(--text-muted)">
                        {formatModeLabel(preset.mode)} • Influence {Math.round(preset.promptInfluence * 100)}% • Volume {preset.volumePercent}%
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button className={ghostButtonClasses} onClick={() => handleApplyPreset(preset)}>
                        Load
                      </button>
                      <button className={ghostButtonClasses} onClick={() => handleDeletePreset(preset.id)}>
                        ✕
                      </button>
                    </div>
                  </li>
                ))}
                {currentProject.promptPresets.length === 0 && (
                  <li className="text-(--text-muted) italic">
                    No presets yet—save your favorite prompts.
                  </li>
                )}
              </ul>
            </div>

            <div className={cn(cardClasses, "xl:col-span-2")}>
              <p className="mb-1 text-[0.75rem] uppercase tracking-[0.16em] text-(--text-muted)">Recent outputs</p>
              <h2 className="text-2xl font-semibold">Audio history</h2>
              <ul className="mt-3 flex list-none flex-col gap-4 p-0">
                {sortedHistory.map((entry) => (
                  <li
                    key={entry.id}
                    className={cn(
                      "flex flex-col gap-3 rounded-2xl border border-(--border) bg-(--surface-muted) p-4",
                      entry.status === "ready" && "border-[rgba(72,255,167,0.35)]",
                      entry.status === "error" && "border-[rgba(255,99,99,0.35)]",
                    )}
                  >
                    <div>
                      <strong className="text-base font-semibold text-(--text)">
                        {entry.presetTitle || entry.promptText.slice(0, 40) || "Untitled"}
                      </strong>
                      <p className="text-sm text-(--text-muted)">
                        {formatModeLabel(entry.mode)} • {new Date(entry.createdAt).toLocaleTimeString()} • Influence {Math.round(entry.promptInfluence * 100)}% • Volume {entry.volumePercent}%
                        {entry.mode === "sfx" ? ` • ${entry.durationSeconds}s` : ""}
                      </p>
                    </div>
                    {entry.status === "ready" && entry.audioDataUrl && (
                      <audio className="w-full" controls src={entry.audioDataUrl} loop={entry.loop} />
                    )}
                    {entry.mode === "voice" && entry.enableTimestamps && entry.alignment && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-(--text)">
                          Alignment ready ({entry.alignment.characters.length} chars)
                        </summary>
                        <p className="text-xs text-(--text-muted)">
                          {(() => {
                            const first = entry.alignment?.character_start_times_seconds?.[0];
                            return first != null
                              ? `Starts at ~${first.toFixed(2)}s`
                              : "First timestamp unavailable";
                          })()}
                        </p>
                      </details>
                    )}
                    {entry.status === "pending" && <span className={defaultPillClasses}>Processing</span>}
                    {entry.status === "error" && (
                      <span className={errorPillClasses}>{entry.errorMessage ?? "error"}</span>
                    )}
                  </li>
                ))}
                {sortedHistory.length === 0 && (
                  <li className="text-(--text-muted) italic">
                    Generate audio to see the history here.
                  </li>
                )}
              </ul>
            </div>
          </div>
        ) : (
          <div className={cn(cardClasses, "items-center gap-2 text-center")}>
            <h2 className="text-2xl font-semibold">No project selected</h2>
            <p className="text-(--text-muted)">Create a project from the sidebar to start generating content.</p>
            <button className={primaryButtonClasses} onClick={handleCreateProject}>
              Create project
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export default App;
