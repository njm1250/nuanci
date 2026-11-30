package com.nuanci.ai.freeline

import com.nuanci.ai.llm.LlmOutcome
import org.springframework.stereotype.Component
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

// "내 말로 해 보기"의 처리 순서. 매칭(같은 표현이면 검증된 보기에 붙임)과 반응 쓰기를 같이 시작하고, 매칭이 붙으면 반응 결과를 버린다.
// 기다리는 시간이 두 호출의 합에서 긴 쪽으로 준다. 대가는 매칭되는 입력에도 반응 호출이 나가는 비용이다(ADR 0048).
// 두 호출을 하나로 합치지는 않는다. 합치면 같은 표현을 알아보는 비율이 90%에서 60%로 떨어졌다(0030).
// 전체 대기가 상한을 넘으면 더 기다리지 않고 timeout으로 끝낸다. 늦은 호출은 끊지 않고 두되(기록은 남는다) 사용자는 다시 말해 볼 수 있다
@Component
class FreeLineFlow(private val matcher: IntentMatcher, private val writer: ReactionWriter) {
	private val pool = Executors.newVirtualThreadPerTaskExecutor()

	fun run(s: Situation, text: String, visitorId: UUID?, sceneId: String, deadlineMs: Long = DEADLINE_MS): FreeLineResult {
		// 보기를 그대로 친 말은 부르지 않고 바로 붙인다. 이때는 반응 호출도 시작하지 않는다
		matcher.exact(s, text)?.let { return FreeLineResult("matched", matchedChoiceId = it) }
		val started = System.nanoTime()
		val left = { (deadlineMs - (System.nanoTime() - started) / 1_000_000).coerceAtLeast(0) }
		val reacting = CompletableFuture.supplyAsync({ writer.write(s, text, visitorId, sceneId) }, pool)
		return try {
			when (val m = CompletableFuture.supplyAsync({ matcher.match(s, text, visitorId, sceneId) }, pool).get(left(), TimeUnit.MILLISECONDS)) {
				is MatchResult.Matched -> FreeLineResult("matched", matchedChoiceId = m.choiceId)
				// 매칭 호출이 안전 기준에 걸린 말은 반응을 쓰지 않고 바로 "너무 심함"으로 돌려준다(못 들은 척이 아니라 거른 것)
				is MatchResult.Failed -> FreeLineResult(if (m.outcome == LlmOutcome.BLOCKED) "too_far" else "unavailable")
				MatchResult.NoMatch -> when (val r = reacting.get(left(), TimeUnit.MILLISECONDS)) {
					is ReactionResult.Reacted -> FreeLineResult("reacted", verdict = r.verdict, heard = r.heard, expression = r.expression, thought = r.thought)
					ReactionResult.OffTopic -> FreeLineResult("off_topic")
					ReactionResult.TooFar -> FreeLineResult("too_far")
					is ReactionResult.Failed -> FreeLineResult("unmatched")
				}
			}
		} catch (e: TimeoutException) {
			FreeLineResult("timeout")
		}
	}

	companion object {
		// 기본 생각 설정의 반응 호출 약 600번(11/30 측정) 중 가장 느린 것이 11초였다. 그보다 느리면 멈춘 것으로 본다.
		// 없으면 재시도가 겹칠 때 두 호출을 합쳐 1분 넘게 기다릴 수 있었다
		const val DEADLINE_MS = 15_000L
	}
}
