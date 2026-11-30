package com.nuanci.ai.llm

import com.nuanci.config.NuanciProperties
import org.springframework.stereotype.Component
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.security.MessageDigest
import java.time.Duration

// Gemini 어댑터. 응답 형식은 프롬프트로 부탁하지 않고 responseSchema로 강제하고, temperature 0으로 같은 입력에 같은 답을 받는다.
// 실패는 갈라서 다룬다: 일시 오류(5xx·시간 초과·연결 실패)는 잠깐 쉬고 다시, 호출량 제한(429)과 요청 거부(4xx)는 바로 포기,
// 출력이 잘리면 한도를 두 배로 한 번만 다시, 안전 기준에 걸리면 BLOCKED. 어떤 결말이든 예외 대신 ProviderReply로 돌려준다.
// onText를 주면 streamGenerateContent(SSE)로 받아, 생각이 아닌 글자가 올 때마다 지금까지의 글자 전체를 넘긴다
@Component
class GeminiProvider(private val props: NuanciProperties, private val mapper: JsonMapper) : LlmProvider {
	private val http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build()

	override val enabled get() = props.gemini.apiKey.isNotBlank()

	override val keyFingerprint: String by lazy {
		if (props.gemini.apiKey.isBlank()) "" else MessageDigest.getInstance("SHA-256").digest(props.gemini.apiKey.toByteArray()).joinToString("") { "%02x".format(it) }.take(8)
	}

	private fun modelOf(tier: ModelTier) = if (tier == ModelTier.LITE) props.gemini.model else props.gemini.reactModel

	// 한 번 시도한 결과. Lost는 연결이 끊기거나 시간이 넘은 것
	private sealed interface Attempt {
		data object Lost : Attempt
		data class Status(val code: Int) : Attempt
		data class Done(val inTok: Int, val outTok: Int, val thoughtTok: Int, val promptBlocked: Boolean, val finish: String, val text: String) : Attempt
	}

	override fun generate(spec: PromptSpec, user: String, schema: Map<String, Any>, onText: ((String) -> Unit)?): ProviderReply {
		val model = modelOf(spec.tier)
		if (!enabled) return ProviderReply(LlmOutcome.OFF, model = model)
		var tokens = spec.maxTokens
		var truncatedOnce = false
		var attempts = 0
		var transient = 0
		while (true) {
			attempts++
			val a = try {
				if (onText == null) once(model, spec, user, schema, tokens) else streamed(model, spec, user, schema, tokens, onText)
			} catch (e: IOException) {
				Attempt.Lost
			}
			if (a == Attempt.Lost || (a is Attempt.Status && a.code >= 500)) {
				if (++transient > props.gemini.maxRetries) return ProviderReply(LlmOutcome.UNAVAILABLE, model = model, attempts = attempts)
				Thread.sleep(BACKOFF_MS shl (transient - 1))
				continue
			}
			if (a is Attempt.Status) return ProviderReply(if (a.code == 429) LlmOutcome.RATE_LIMITED else LlmOutcome.REJECTED, model = model, attempts = attempts)
			val d = a as Attempt.Done
			fun reply(outcome: LlmOutcome, json: JsonNode? = null) = ProviderReply(outcome, json, model, d.inTok, d.outTok, attempts, d.thoughtTok)
			if (d.promptBlocked || d.finish in BLOCK_REASONS) return reply(LlmOutcome.BLOCKED)
			if (d.finish == "MAX_TOKENS") {
				if (truncatedOnce) return reply(LlmOutcome.TRUNCATED)
				truncatedOnce = true
				tokens *= 2
				continue
			}
			val json: JsonNode? = runCatching { mapper.readTree(d.text) }.getOrNull()?.takeIf { it.isObject }
			return reply(if (json == null) LlmOutcome.INVALID else LlmOutcome.OK, json)
		}
	}

	private fun once(model: String, spec: PromptSpec, user: String, schema: Map<String, Any>, maxTokens: Int): Attempt {
		val res = http.send(request("$model:generateContent", spec, user, schema, maxTokens), HttpResponse.BodyHandlers.ofString())
		if (res.statusCode() >= 400) return Attempt.Status(res.statusCode())
		val body = mapper.readTree(res.body())
		val candidate = body.path("candidates").path(0)
		return done(body, candidate.path("finishReason").asString(""), textOf(candidate))
	}

	// SSE 한 줄이 응답 조각 하나다. 글자는 조각마다 이어 붙이고, 토큰 수와 끝난 이유는 마지막 조각 것을 쓴다
	private fun streamed(model: String, spec: PromptSpec, user: String, schema: Map<String, Any>, maxTokens: Int, onText: (String) -> Unit): Attempt {
		val res = http.send(request("$model:streamGenerateContent?alt=sse", spec, user, schema, maxTokens), HttpResponse.BodyHandlers.ofLines())
		if (res.statusCode() >= 400) return Attempt.Status(res.statusCode()).also { res.body().close() }
		val text = StringBuilder()
		var last: JsonNode? = null
		var finish = ""
		res.body().use { lines ->
			for (line in lines) {
				if (!line.startsWith("data:")) continue
				val chunk = mapper.readTree(line.removePrefix("data:").trim())
				last = chunk
				val candidate = chunk.path("candidates").path(0)
				candidate.path("finishReason").asString("").ifBlank { null }?.let { finish = it }
				val part = textOf(candidate)
				if (part.isNotEmpty()) {
					text.append(part)
					onText(text.toString())
				}
			}
		}
		return done(last ?: return Attempt.Lost, finish, text.toString())
	}

	private fun textOf(candidate: JsonNode) =
		candidate.path("content").path("parts").filter { it.has("text") && !it.path("thought").asBoolean(false) }.joinToString("") { it.path("text").asString("") }

	private fun done(body: JsonNode, finish: String, text: String): Attempt.Done {
		val usage = body.path("usageMetadata")
		return Attempt.Done(
			usage.path("promptTokenCount").asInt(0),
			usage.path("candidatesTokenCount").asInt(0),
			usage.path("thoughtsTokenCount").asInt(0),
			!body.path("promptFeedback").path("blockReason").isMissingNode,
			finish,
			text,
		)
	}

	private fun request(path: String, spec: PromptSpec, user: String, schema: Map<String, Any>, maxTokens: Int): HttpRequest {
		val generation = buildMap {
			put("responseMimeType", "application/json")
			put("responseSchema", schema)
			put("temperature", 0)
			put("maxOutputTokens", maxTokens)
			spec.thinkingLevel?.let { put("thinkingConfig", mapOf("thinkingLevel" to it)) }
		}
		val body = mapOf(
			"systemInstruction" to mapOf("parts" to listOf(mapOf("text" to spec.system))),
			"contents" to listOf(mapOf("role" to "user", "parts" to listOf(mapOf("text" to user)))),
			"safetySettings" to spec.safety.map { (c, t) -> mapOf("category" to c.api, "threshold" to t.api) },
			"generationConfig" to generation,
		)
		return HttpRequest.newBuilder(URI.create("$BASE/$path"))
			.timeout(Duration.ofMillis(props.gemini.timeoutMs))
			.header("Content-Type", "application/json")
			.header("x-goog-api-key", props.gemini.apiKey)
			.POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
			.build()
	}

	companion object {
		const val BASE = "https://generativelanguage.googleapis.com/v1beta/models"
		const val BACKOFF_MS = 300L
		val BLOCK_REASONS = setOf("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII")
	}
}
