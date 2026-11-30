package com.nuanci.ai.llm

import java.util.concurrent.ConcurrentLinkedQueue

data class CallRecord(
	val feature: String,
	val version: String,
	val model: String,
	val outcome: String,
	val startMs: Int,
	val endMs: Int,
	val inputTokens: Int,
	val outputTokens: Int,
	val thoughtTokens: Int,
	val attempts: Int,
)

// 입력 하나를 처리하는 동안 일어난 LLM 호출들을 시작 시각 기준으로 모은다. 평가에서 호출별 시간·토큰을 보려고 쓴다
class CallTrace(private val startedNanos: Long = System.nanoTime()) {
	val calls = ConcurrentLinkedQueue<CallRecord>()
	fun now() = ((System.nanoTime() - startedNanos) / 1_000_000).toInt()
}
