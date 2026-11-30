package com.nuanci.ai.freeline

import com.nuanci.ai.llm.LlmGateway
import com.nuanci.ai.llm.LlmOutcome
import com.nuanci.ai.llm.LlmProvider
import com.nuanci.ai.llm.ModelTier
import com.nuanci.ai.llm.PromptSpec
import com.nuanci.ai.llm.ProviderReply
import com.nuanci.config.GeminiProperties
import com.nuanci.config.NuanciProperties
import org.junit.jupiter.api.Test
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.jdbc.datasource.DriverManagerDataSource
import tools.jackson.databind.json.JsonMapper
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertTrue

// 처리 순서가 기다리는 시간을 정한다: 두 호출을 같이 시작하면 긴 쪽만 기다리고, 매칭이 붙으면 반응을 기다리지 않고, 상한을 넘기면 끝낸다
class FreeLineFlowTest {
	private val mapper = JsonMapper()

	// 매칭(LITE)과 반응(STANDARD)에 정해 둔 답을 정해 둔 시간 뒤에 돌려주는 가짜 모델
	private class FakeProvider(val match: String, val matchMs: Long, val reactMs: Long, val mapper: JsonMapper) : LlmProvider {
		val calls = AtomicInteger()
		override val enabled = true
		override fun generate(spec: PromptSpec, user: String, schema: Map<String, Any>): ProviderReply {
			calls.incrementAndGet()
			val lite = spec.tier == ModelTier.LITE
			Thread.sleep(if (lite) matchMs else reactMs)
			val json = if (lite) """{"match":"$match","confidence":"high"}""" else """{"kind":"react","verdict":"meh","heard_as":"딱딱하게 들림","expression":"puzzled","thought":"응? 갑자기 왜 그래?"}"""
			return ProviderReply(LlmOutcome.OK, mapper.readTree(json), "fake")
		}
	}

	private val situation = Situation("ctx", "의도", "Jordan", "친구", "Hey", listOf(SituationChoice("c1", "Cheer up!", "happy", "고마워", "meh", "위로로 들림")))

	private fun flow(provider: FakeProvider): FreeLineFlow {
		// 호출 기록(ai_call)은 연결이 없어도 무시되고 흐름은 그대로 돈다
		val jdbc = JdbcClient.create(DriverManagerDataSource("jdbc:postgresql://127.0.0.1:1/none"))
		val gateway = LlmGateway(provider, NuanciProperties(gemini = GeminiProperties(apiKey = "k")), jdbc)
		return FreeLineFlow(IntentMatcher(gateway, mapper), ReactionWriter(gateway, mapper))
	}

	private fun timed(block: () -> FreeLineResult): Pair<FreeLineResult, Long> {
		val t0 = System.nanoTime()
		return block() to (System.nanoTime() - t0) / 1_000_000
	}

	@Test
	fun `두 호출을 같이 시작해 기다리는 시간이 합이 아니라 긴 쪽이다`() {
		val (r, ms) = timed { flow(FakeProvider("none", 300, 600, mapper)).run(situation, "cheer up bro lol", null, "s") }
		assertEquals("reacted", r.outcome)
		assertTrue(ms < 850, "합(900ms)보다 짧아야 한다: $ms")
	}

	@Test
	fun `매칭이 붙으면 반응을 기다리지 않는다`() {
		val (r, ms) = timed { flow(FakeProvider("c1", 200, 2_000, mapper)).run(situation, "cheer up man", null, "s") }
		assertEquals("matched", r.outcome)
		assertTrue(ms < 1_000, "반응(2초)을 기다리지 않아야 한다: $ms")
	}

	@Test
	fun `보기를 그대로 친 말은 모델을 부르지 않는다`() {
		val provider = FakeProvider("none", 200, 200, mapper)
		val r = flow(provider).run(situation, "cheer up", null, "s")
		assertEquals("matched", r.outcome)
		assertEquals(0, provider.calls.get())
	}

	@Test
	fun `상한을 넘기면 더 기다리지 않고 timeout으로 끝낸다`() {
		val (r, ms) = timed { flow(FakeProvider("none", 100, 3_000, mapper)).run(situation, "whatever dude", null, "s", deadlineMs = 500) }
		assertEquals("timeout", r.outcome)
		assertTrue(ms < 1_000, "상한 근처에서 끝나야 한다: $ms")
	}
}
