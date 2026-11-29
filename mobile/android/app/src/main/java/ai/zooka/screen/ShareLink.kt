package ai.zooka.screen

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Base64

/**
 * The link the ZOOKA live session opens: `zooka-screen://share?v=1&t=<token>&n=<label>`.
 *
 * The link carries a short-lived LiveKit token and a label, and nothing else. In particular it
 * carries no server address: the media server is read from zooka-ai.com over HTTPS, so a hostile
 * page that opens this app with its own link cannot send someone's screen anywhere but ZOOKA's
 * own LiveKit project, and a token not signed by that project is refused there.
 *
 * Pure Kotlin on purpose, so the rules run as plain JVM unit tests.
 */
data class ShareLink(
    val token: String,
    val label: String,
    val expiresAt: Long?,
)

enum class LinkProblem { NOT_A_SHARE_LINK, UNSUPPORTED_VERSION, MISSING_TOKEN, MALFORMED_TOKEN, NOT_A_SCREEN_TOKEN, EXPIRED }

sealed class ParsedLink {
    data class Ok(val link: ShareLink) : ParsedLink()
    data class Invalid(val problem: LinkProblem) : ParsedLink()
}

object ShareLinks {
    const val SCHEME = "zooka-screen"
    const val HOST = "share"
    const val VERSION = "1"
    private const val MAX_LABEL = 80
    private val JWT_PART = Regex("^[A-Za-z0-9_-]+$")
    private val EXP = Regex("\"exp\"\\s*:\\s*(\\d+)")
    private val SUB = Regex("\"sub\"\\s*:\\s*\"([^\"]+)\"")

    fun parse(raw: String?, nowSeconds: Long): ParsedLink {
        if (raw.isNullOrBlank()) return ParsedLink.Invalid(LinkProblem.NOT_A_SHARE_LINK)
        val uri = runCatching { URI(raw.trim()) }.getOrNull()
            ?: return ParsedLink.Invalid(LinkProblem.NOT_A_SHARE_LINK)
        if (!SCHEME.equals(uri.scheme, ignoreCase = true) || !HOST.equals(uri.host, ignoreCase = true)) {
            return ParsedLink.Invalid(LinkProblem.NOT_A_SHARE_LINK)
        }
        val query = parseQuery(uri.rawQuery)
        if (query["v"] != VERSION) return ParsedLink.Invalid(LinkProblem.UNSUPPORTED_VERSION)

        val token = query["t"]?.trim().orEmpty()
        if (token.isEmpty()) return ParsedLink.Invalid(LinkProblem.MISSING_TOKEN)
        val parts = token.split(".")
        if (parts.size != 3 || parts.any { it.isEmpty() || !JWT_PART.matches(it) }) {
            return ParsedLink.Invalid(LinkProblem.MALFORMED_TOKEN)
        }
        val payload = runCatching {
            String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8)
        }.getOrNull() ?: return ParsedLink.Invalid(LinkProblem.MALFORMED_TOKEN)

        // ZOOKA mints these for one purpose only; a regular member token is not accepted here.
        val subject = SUB.find(payload)?.groupValues?.get(1).orEmpty()
        if (!subject.contains(":mobile-screen:")) return ParsedLink.Invalid(LinkProblem.NOT_A_SCREEN_TOKEN)

        val exp = EXP.find(payload)?.groupValues?.get(1)?.toLongOrNull()
        if (exp != null && exp <= nowSeconds) return ParsedLink.Invalid(LinkProblem.EXPIRED)

        return ParsedLink.Ok(ShareLink(token = token, label = cleanLabel(query["n"]), expiresAt = exp))
    }

    fun cleanLabel(raw: String?): String {
        val cleaned = raw.orEmpty().filterNot { it.isISOControl() }.trim()
        return if (cleaned.length > MAX_LABEL) cleaned.take(MAX_LABEL).trimEnd() + "…" else cleaned
    }

    private fun parseQuery(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrEmpty()) return emptyMap()
        val out = LinkedHashMap<String, String>()
        for (pair in rawQuery.split("&")) {
            if (pair.isEmpty()) continue
            val index = pair.indexOf('=')
            val key = decode(if (index < 0) pair else pair.substring(0, index))
            val value = if (index < 0) "" else decode(pair.substring(index + 1))
            // First value wins, so a link cannot smuggle a second token after the real one.
            if (key.isNotEmpty() && !out.containsKey(key)) out[key] = value
        }
        return out
    }

    private fun decode(value: String): String =
        runCatching { URLDecoder.decode(value, StandardCharsets.UTF_8.name()) }.getOrDefault("")
}
