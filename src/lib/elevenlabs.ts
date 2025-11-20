import type {
  AlignmentTrack,
  ElevenLabsVoiceSummary,
  SoundEffectPayload,
  VoiceLinePayload,
  VoiceLineResult,
} from "@/lib/types";

const API_BASE = "https://api.elevenlabs.io/v1";

const buildHeaders = (apiKey: string, extra?: Record<string, string>) => {
  if (!apiKey) throw new Error("Missing ElevenLabs API key");
  return {
    "Content-Type": "application/json",
    "xi-api-key": apiKey,
    ...extra,
  };
};

const handleResponse = async <T>(res: Response): Promise<T> => {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "ElevenLabs request failed");
  }
  return (await res.json()) as T;
};

export const verifyApiKey = async (apiKey: string) => {
  const res = await fetch(`${API_BASE}/user`, {
    headers: buildHeaders(apiKey),
  });
  return handleResponse(res);
};

export const fetchVoices = async (
  apiKey: string,
): Promise<ElevenLabsVoiceSummary[]> => {
  const res = await fetch(`${API_BASE}/voices`, {
    headers: buildHeaders(apiKey),
  });
  const payload = await handleResponse<{ voices: ElevenLabsVoiceSummary[] }>(res);
  return payload.voices;
};

const arrayBufferToDataUrl = (buffer: ArrayBuffer, mime: string) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  const base64 = btoa(binary);
  return `data:${mime};base64,${base64}`;
};

const formatToMime = (format: string) => {
  if (format.startsWith("mp3")) return "audio/mpeg";
  if (format.startsWith("pcm")) return "audio/wav";
  if (format.startsWith("ulaw")) return "audio/basic";
  return "audio/mpeg";
};

export const generateSoundEffect = async (
  apiKey: string,
  payload: SoundEffectPayload,
): Promise<string> => {
  const params = new URLSearchParams({ output_format: payload.outputFormat });
  const res = await fetch(`${API_BASE}/sound-generation?${params.toString()}`, {
    method: "POST",
    headers: buildHeaders(apiKey, {
      Accept: formatToMime(payload.outputFormat),
    }),
    body: JSON.stringify({
      text: payload.text,
      model_id: payload.modelId,
      prompt_influence: payload.promptInfluence,
      duration_seconds: payload.durationSeconds,
      loop: payload.loop,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "Failed to generate sound effect");
  }

  const buffer = await res.arrayBuffer();
  return arrayBufferToDataUrl(buffer, formatToMime(payload.outputFormat));
};

const buildVoiceLineBody = (payload: VoiceLinePayload) => ({
  model_id: payload.modelId,
  text: payload.text,
  language_code: payload.languageCode,
  voice_settings: {
    stability: payload.promptInfluence,
    similarity_boost: Math.min(1, payload.promptInfluence + 0.2),
    style: 0.5,
    use_speaker_boost: true,
  },
  apply_text_normalization: payload.applyNormalization,
  seed: payload.seed,
  previous_text: payload.previousText,
  next_text: payload.nextText,
});

interface TimestampResponse {
  audio_base64: string;
  alignment?: AlignmentTrack | null;
  normalized_alignment?: AlignmentTrack | null;
}

export const convertVoiceLines = async (
  apiKey: string,
  payload: VoiceLinePayload,
): Promise<VoiceLineResult> => {
  return payload.enableTimestamps
    ? convertWithTimestamps(apiKey, payload)
    : convertWithoutTimestamps(apiKey, payload);
};

const convertWithoutTimestamps = async (
  apiKey: string,
  payload: VoiceLinePayload,
): Promise<VoiceLineResult> => {
  const mime = formatToMime(payload.outputFormat);
  const params = new URLSearchParams({ output_format: payload.outputFormat });
  const res = await fetch(`${API_BASE}/text-to-speech/${payload.voiceId}?${params.toString()}`, {
    method: "POST",
    headers: buildHeaders(apiKey, {
      Accept: mime,
    }),
    body: JSON.stringify(buildVoiceLineBody(payload)),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "Failed to convert voice line");
  }

  const buffer = await res.arrayBuffer();
  return { audioDataUrl: arrayBufferToDataUrl(buffer, mime) };
};

const convertWithTimestamps = async (
  apiKey: string,
  payload: VoiceLinePayload,
): Promise<VoiceLineResult> => {
  const params = new URLSearchParams({ output_format: payload.outputFormat });
  const res = await fetch(
    `${API_BASE}/text-to-speech/${payload.voiceId}/with-timestamps?${params.toString()}`,
    {
      method: "POST",
      headers: buildHeaders(apiKey),
      body: JSON.stringify(buildVoiceLineBody(payload)),
    },
  );

  const json = await handleResponse<TimestampResponse>(res);
  const mime = formatToMime(payload.outputFormat);
  return {
    audioDataUrl: `data:${mime};base64,${json.audio_base64}`,
    alignment: json.alignment ?? null,
    normalizedAlignment: json.normalized_alignment ?? null,
  };
};
