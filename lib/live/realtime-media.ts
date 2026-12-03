export type RealtimeMediaSession = {
  close: () => void;
};

type RealtimeMediaOptions = {
  speaker: HTMLAudioElement;
  exchangeOffer: (offer: string, signal: AbortSignal) => Promise<string>;
  signal: AbortSignal;
  onSpeechStarted?: () => void;
};

/** Establish direct audio in both directions. The caller owns authenticated signaling. */
export async function connectRealtimeMedia({
  speaker,
  exchangeOffer,
  signal,
  onSpeechStarted,
}: RealtimeMediaOptions): Promise<RealtimeMediaSession> {
  signal.throwIfAborted();
  const peer = new RTCPeerConnection();
  let microphone: MediaStream | undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    microphone?.getTracks().forEach((track) => track.stop());
    peer.close();
    speaker.srcObject = null;
  };
  signal.addEventListener("abort", close, { once: true });

  try {
    microphone = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    if (closed) {
      microphone.getTracks().forEach((track) => track.stop());
      signal.throwIfAborted();
    }
    for (const track of microphone.getAudioTracks()) {
      peer.addTrack(track, microphone);
    }
    peer.ontrack = ({ track, streams }) => {
      if (!closed && track.kind === "audio") {
        speaker.srcObject = streams[0] ?? new MediaStream([track]);
      }
    };
    const events = peer.createDataChannel("oai-events");
    events.onmessage = ({ data }) => {
      if (closed || typeof data !== "string") return;
      let event: unknown;
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      if (event && typeof event === "object" && "type" in event &&
          event.type === "input_audio_buffer.speech_started") {
        onSpeechStarted?.();
      }
    };

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    if (!offer.sdp) throw new Error("Realtime audio offer is missing SDP.");
    const answer = await exchangeOffer(offer.sdp, signal);
    signal.throwIfAborted();
    await peer.setRemoteDescription({ type: "answer", sdp: answer });
    signal.throwIfAborted();
    return { close };
  } catch (error) {
    close();
    throw error;
  }
}
