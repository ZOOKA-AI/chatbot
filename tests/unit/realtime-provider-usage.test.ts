import { expect, test } from "vitest";
import { parseRealtimeProviderUsage } from "@/lib/live/realtime-provider-usage";
import { REALTIME_PREFERRED_MODEL, realtimeTokenCostMicros } from "@/lib/live/realtime-pricing";

const event = {
  type: "response.done",
  response: { id: "resp_fixture", status: "cancelled", usage: {
    input_tokens: 1000,
    output_tokens: 500,
    input_token_details: {
      audio_tokens: 1000, cached_tokens: 100, cached_tokens_details: { audio_tokens: 100 },
    },
    output_token_details: { audio_tokens: 500 },
  } },
};

test("prices a cancelled response with cached tokens billed only once", () => {
  const result = parseRealtimeProviderUsage(event);
  expect(result.responseId).toBe("resp_fixture");
  expect(result.usage).toMatchObject({ audioInput: 900, cachedAudioInput: 100, audioOutput: 500 });
  expect(realtimeTokenCostMicros(REALTIME_PREFERRED_MODEL, result.usage)).toBe(19_030);
});

test("rejects incomplete billing telemetry", () => {
  const usage = { ...event.response.usage, input_tokens: 1001 };
  expect(() => parseRealtimeProviderUsage({
    ...event, response: { ...event.response, usage },
  })).toThrow("totals do not reconcile");
});
