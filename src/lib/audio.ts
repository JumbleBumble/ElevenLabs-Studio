const BASE_VOLUME = 100;

const audioSupported = () => typeof window !== "undefined" && "AudioContext" in window;

const floatTo16BitPCM = (view: DataView, offset: number, input: Float32Array) => {
  for (let i = 0; i < input.length; i++, offset += 2) {
    let s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
};

const writeString = (view: DataView, offset: number, text: string) => {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
};

const interleave = (buffer: AudioBuffer) => {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const length = buffer.length * buffer.numberOfChannels;
  const result = new Float32Array(length);
  let index = 0;
  const channels = [];
  for (let i = 0; i < buffer.numberOfChannels; i++) {
    channels.push(buffer.getChannelData(i));
  }
  for (let i = 0; i < buffer.length; i++) {
    for (let channel = 0; channel < channels.length; channel++) {
      result[index++] = channels[channel][i];
    }
  }
  return result;
};

const audioBufferToWav = (buffer: AudioBuffer) => {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const samples = interleave(buffer);
  const dataLength = samples.length * 2;
  const bufferLength = 44 + dataLength;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataLength, true);
  floatTo16BitPCM(view, 44, samples);

  return arrayBuffer;
};

const arrayBufferToDataUrl = (buffer: ArrayBuffer, mime: string) => {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:${mime};base64,${btoa(binary)}`;
};

export interface AudioTransformOptions {
  volumePercent?: number;
  forceWavOutput?: boolean;
}

export const remasterAudioDataUrl = async (
  dataUrl: string,
  options: AudioTransformOptions,
): Promise<string> => {
  const volumePercent = options.volumePercent ?? BASE_VOLUME;
  const needsTransform = volumePercent !== BASE_VOLUME || options.forceWavOutput;
  if (!needsTransform || !audioSupported()) return dataUrl;

  const context = new AudioContext();
  const response = await fetch(dataUrl);
  const buffer = await response.arrayBuffer();
  const decodedBuffer = await context.decodeAudioData(buffer);
  const offline = new OfflineAudioContext(
    decodedBuffer.numberOfChannels,
    decodedBuffer.length,
    decodedBuffer.sampleRate,
  );
  const source = offline.createBufferSource();
  source.buffer = decodedBuffer;
  const gainNode = offline.createGain();
  gainNode.gain.value = volumePercent / BASE_VOLUME;
  source.connect(gainNode).connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  await context.close();
  const wavBuffer = audioBufferToWav(rendered);
  return arrayBufferToDataUrl(wavBuffer, "audio/wav");
};
