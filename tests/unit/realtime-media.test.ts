import { afterEach, expect, test, vi } from "vitest";
import { connectRealtimeMedia } from "@/lib/live/realtime-media";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const track = { kind: "audio", stop: vi.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const events = { onmessage: undefined as ((event: { data: string }) => void) | undefined };
  const peer = {
    addTrack: vi.fn(),
    ontrack: undefined as ((event: { track: typeof track; streams: typeof stream[] }) => void) | undefined,
    close: vi.fn(),
    createDataChannel: vi.fn(() => events),
    createOffer: vi.fn(async () => ({ type: "offer", sdp: "offer" })),
    setLocalDescription: vi.fn(),
    setRemoteDescription: vi.fn(),
  };
  const getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("RTCPeerConnection", class { constructor() { return peer; } });
  return { track, stream, events, peer, getUserMedia };
}

test("keeps the microphone live during remote audio and receives speech onset", async () => {
  const { track, stream, events, peer } = setup();
  const speaker = { srcObject: null } as HTMLAudioElement;
  const controller = new AbortController();
  const onSpeechStarted = vi.fn();
  const exchangeOffer = vi.fn(async () => "answer");
  await connectRealtimeMedia({ speaker, signal: controller.signal, exchangeOffer, onSpeechStarted });
  expect(peer.addTrack).toHaveBeenCalledWith(track, stream);
  expect(exchangeOffer).toHaveBeenCalledWith("offer", controller.signal, {
    type: "server_vad",
    create_response: true,
    interrupt_response: true,
  });
  peer.ontrack?.({ track, streams: [stream] });
  expect(speaker.srcObject).toBe(stream);
  events.onmessage?.({ data: '{"type":"input_audio_buffer.speech_started"}' });
  expect(onSpeechStarted).toHaveBeenCalledOnce();
  expect(track.stop).not.toHaveBeenCalled();
  controller.abort();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(peer.close).toHaveBeenCalledOnce();
  expect(speaker.srcObject).toBeNull();
});

test("stops capture even if microphone permission arrives after cancellation", async () => {
  const { track, stream, peer, getUserMedia } = setup();
  let allow!: (captured: typeof stream) => void;
  getUserMedia.mockReturnValueOnce(new Promise((resolve) => { allow = resolve; }));
  const controller = new AbortController();
  const exchangeOffer = vi.fn();
  const connection = connectRealtimeMedia({
    speaker: { srcObject: null } as HTMLAudioElement,
    signal: controller.signal,
    exchangeOffer,
  });
  controller.abort();
  allow(stream);
  await expect(connection).rejects.toMatchObject({ name: "AbortError" });
  expect(track.stop).toHaveBeenCalledOnce();
  expect(peer.addTrack).not.toHaveBeenCalled();
  expect(exchangeOffer).not.toHaveBeenCalled();
});
