import type { realtimeTokenCostMicros } from "./realtime-pricing";

type Usage = Parameters<typeof realtimeTokenCostMicros>[1];
type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : undefined;
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid provider token count.");
  }
  return value;
}

/** Normalize a trusted sideband response.done event. All totals must reconcile. */
export function parseRealtimeProviderUsage(event: unknown): { responseId: string; usage: Usage } {
  const envelope = record(event);
  const response = record(envelope?.response);
  const stats = record(response?.usage);
  const input = record(stats?.input_token_details);
  const output = record(stats?.output_token_details);
  const cached = record(input?.cached_tokens_details);
  if (envelope?.type !== "response.done" || typeof response?.id !== "string" ||
      !response.id || !stats || !input || !output) {
    throw new Error("Incomplete Realtime provider usage.");
  }

  const audio = count(input.audio_tokens ?? 0);
  const text = count(input.text_tokens ?? 0);
  const image = count(input.image_tokens ?? 0);
  const cachedAudio = count(cached?.audio_tokens ?? 0);
  const cachedText = count(cached?.text_tokens ?? 0);
  const cachedImage = count(cached?.image_tokens ?? 0);
  const audioOutput = count(output.audio_tokens ?? 0);
  const textOutput = count(output.text_tokens ?? 0);
  if (cachedAudio > audio || cachedText > text || cachedImage > image ||
      cachedAudio + cachedText + cachedImage !== count(input.cached_tokens ?? 0) ||
      audio + text + image !== count(stats.input_tokens) ||
      audioOutput + textOutput !== count(stats.output_tokens)) {
    throw new Error("Provider usage totals do not reconcile.");
  }

  return { responseId: response.id, usage: {
    audioInput: audio - cachedAudio, cachedAudioInput: cachedAudio, audioOutput,
    textInput: text - cachedText, cachedTextInput: cachedText, textOutput,
    imageInput: image - cachedImage, cachedImageInput: cachedImage,
  } };
}
