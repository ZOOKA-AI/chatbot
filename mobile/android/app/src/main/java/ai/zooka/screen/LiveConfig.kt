package ai.zooka.screen

import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * Reads the LiveKit address from zooka-ai.com. The address is public (every browser in a live
 * session receives it); fetching it here rather than trusting the link is what pins the stream to
 * ZOOKA's own media server.
 */
object LiveConfig {
    class Unavailable(message: String) : Exception(message)

    fun fetchLiveKitUrl(origin: String = BuildConfig.ZOOKA_ORIGIN): String {
        val connection = URL("$origin/api/live/mobile-screen/config").openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            connection.readTimeout = 10_000
            connection.setRequestProperty("accept", "application/json")
            val code = connection.responseCode
            val body = (if (code in 200..299) connection.inputStream else connection.errorStream)
                ?.bufferedReader()?.use { it.readText() }.orEmpty()
            val json = runCatching { JSONObject(body) }.getOrNull()
            if (code != 200 || json == null || !json.optBoolean("configured")) {
                throw Unavailable("live_not_configured")
            }
            val url = json.optString("url")
            if (!url.startsWith("wss://")) throw Unavailable("live_url_invalid")
            return url
        } finally {
            connection.disconnect()
        }
    }
}
