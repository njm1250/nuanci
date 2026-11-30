package com.nuanci.ai.freeline

import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import java.util.UUID

// 화면이 받는 결과. outcome에 따라 화면이 Mochi의 말과 무대 반응을 고른다
data class FreeLineResult(
	val outcome: String,
	val matchedChoiceId: String? = null,
	val verdict: String? = null,
	val heard: String? = null,
	val expression: String? = null,
	val thought: String? = null,
)

// "내 말로 해 보기" 흐름. 처리 순서는 FreeLineFlow.SERVICE를 따르고(매칭 → 붙지 않으면 반응 쓰기),
// 결과는 모두 missing_intent에 남겨, 대지 못한 새 말과 상상한 반응이 다음 보기 후보가 된다
@Service
class FreeLineService(
	private val situations: SceneSituations,
	private val flow: FreeLineFlow,
	private val jdbc: JdbcClient,
) {
	fun handle(visitorId: UUID, sceneId: String, sceneVersion: Int, step: String, text: String): FreeLineResult {
		val result = situations.find(sceneId, step)?.let { flow.run(it, text, visitorId, sceneId, FreeLineFlow.SERVICE).result } ?: FreeLineResult("unavailable")
		jdbc.sql(
			"""
			insert into missing_intent (visitor_id, scene_id, scene_version, step, text, matched_choice_id, outcome, reaction_verdict, reaction_heard, reaction_expression, reaction_thought)
			values (:v, :s, :ver, :step, :t, :m, :o, :vd, :h, :e, :th)
			""",
		).param("v", visitorId).param("s", sceneId).param("ver", sceneVersion).param("step", step).param("t", text)
			.param("m", result.matchedChoiceId).param("o", result.outcome).param("vd", result.verdict).param("h", result.heard).param("e", result.expression).param("th", result.thought).update()
		return result
	}
}
