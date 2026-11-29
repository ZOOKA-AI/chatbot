package ai.zooka.screen

import io.livekit.android.room.track.CustomVideoPreset
import io.livekit.android.room.track.VideoCaptureParameter
import io.livekit.android.room.track.VideoEncoding
import io.livekit.android.room.track.VideoPreset

/** The three stream modes. Width is the long side; LiveKit flips it for a portrait screen. */
enum class ShareQuality(val preset: VideoPreset) {
    SAVER(CustomVideoPreset(VideoCaptureParameter(854, 480, 30), VideoEncoding(1_000_000, 30))),
    BALANCED(CustomVideoPreset(VideoCaptureParameter(1280, 720, 30), VideoEncoding(2_200_000, 30))),
    HIGH(CustomVideoPreset(VideoCaptureParameter(1920, 1080, 60), VideoEncoding(6_000_000, 60))),
}

data class ShareOptions(
    val quality: ShareQuality,
    val appAudio: Boolean,
    val microphone: Boolean,
) {
    val needsAudio: Boolean get() = appAudio || microphone
}
