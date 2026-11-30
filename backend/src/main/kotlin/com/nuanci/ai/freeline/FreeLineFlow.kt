package com.nuanci.ai.freeline

import com.nuanci.ai.llm.CallTrace
import com.nuanci.ai.llm.LlmOutcome
import com.nuanci.ai.llm.PromptSpec
import org.springframework.stereotype.Component
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

// 입력 하나를 어떤 순서로 처리할지. parallel이면 매칭과 반응 쓰기를 같이 시작하고 매칭 결과에 따라 반응을 쓰거나 버린다.
// stream이면 반응을 조각으로 받아 칸마다 끝난 시각을 남긴다
data class FlowPlan(
	val name: String,
	val parallel: Boolean = false,
	val stream: Boolean = false,
	val match: PromptSpec = IntentMatcher.PROMPT,
	val react: PromptSpec = ReactionWriter.PROMPT,
)

// 한 번 돈 결과와 시간. 시각은 모두 시작부터의 ms. marks는 match(매칭 끝), react(반응 끝), 스트리밍이면 반응 칸 이름별로 끝난 시각.
// discarded는 매칭되어 기다리지 않은 반응 호출. 서비스는 기다리지 않고, 평가는 비용을 세려고 끝날 때까지 기다린다
class FlowRun(val result: FreeLineResult, val totalMs: Int, val marks: Map<String, Int>, val trace: CallTrace, val discarded: CompletableFuture<*>?)

// "내 말로 해 보기"의 처리 순서. 서비스와 평가가 같은 코드를 지나게 해서, 평가에서 잰 시간이 곧 서비스의 시간이 되게 한다.
// 매칭(같은 표현이면 검증된 보기에 붙임)과 반응 쓰기는 늘 다른 호출이다. 한 호출로 합치면 같은 표현을 알아보는 비율이 떨어졌다(0026, 0030)
@Component
class FreeLineFlow(private val matcher: IntentMatcher, private val writer: ReactionWriter) {
	private val pool = Executors.newVirtualThreadPerTaskExecutor()

	fun run(s: Situation, text: String, visitorId: UUID?, sceneId: String, plan: FlowPlan): FlowRun {
		val trace = CallTrace()
		val marks = ConcurrentHashMap<String, Int>()
		val onField: ((String) -> Unit)? = if (plan.stream) { f -> marks.putIfAbsent(f, trace.now()) } else null
		val react = {
			writer.write(s, text, visitorId, sceneId, plan.react, trace, onField).also { marks["react"] = trace.now() }
		}
		val pending = if (plan.parallel) CompletableFuture.supplyAsync({ react() }, pool) else null
		val m = matcher.match(s, text, visitorId, sceneId, spec = plan.match, trace = trace)
		marks["match"] = trace.now()
		val result = when (m) {
			is MatchResult.Matched -> FreeLineResult("matched", matchedChoiceId = m.choiceId)
			// 매칭 호출이 안전 기준에 걸린 말은 반응을 쓰지 않고 바로 "너무 심함"으로 돌려준다(못 들은 척이 아니라 거른 것)
			is MatchResult.Failed -> FreeLineResult(if (m.outcome == LlmOutcome.BLOCKED) "too_far" else "unavailable")
			MatchResult.NoMatch -> when (val r = pending?.join() ?: react()) {
				is ReactionResult.Reacted -> FreeLineResult("reacted", verdict = r.verdict, heard = r.heard, expression = r.expression, thought = r.thought)
				ReactionResult.OffTopic -> FreeLineResult("off_topic")
				ReactionResult.TooFar -> FreeLineResult("too_far")
				is ReactionResult.Failed -> FreeLineResult("unmatched")
			}
		}
		val total = trace.now()
		return FlowRun(result, total, marks, trace, pending?.takeIf { m !is MatchResult.NoMatch })
	}

	companion object {
		// 서비스가 쓰는 순서: 매칭이 끝난 뒤, 붙지 않았을 때만 반응을 쓴다
		val SERVICE = FlowPlan("sequential")
	}
}
