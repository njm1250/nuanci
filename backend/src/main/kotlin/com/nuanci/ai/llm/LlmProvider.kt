package com.nuanci.ai.llm

import tools.jackson.databind.JsonNode

// 호출 한 번의 결말. 기록과 지표에서 이 값으로 가른다
enum class LlmOutcome { OK, BLOCKED, RATE_LIMITED, REJECTED, UNAVAILABLE, TRUNCATED, INVALID, OVER_BUDGET, OFF }

// thoughtTokens는 모델이 답을 쓰기 전에 생각하는 데 쓴 토큰. 화면에는 안 나오지만 출력 단가로 청구되고 시간 대부분을 차지한다
data class ProviderReply(
	val outcome: LlmOutcome,
	val json: JsonNode? = null,
	val model: String,
	val inputTokens: Int = 0,
	val outputTokens: Int = 0,
	val attempts: Int = 1,
	val thoughtTokens: Int = 0,
)

// 모델 회사 하나와 말하는 어댑터. 재시도·안전 설정·응답 형식 강제처럼 회사마다 다른 것은 여기 안에서 끝낸다.
// onText를 주면 응답을 조각으로 받으며, 지금까지 받은 글자 전체를 조각마다 넘긴다
interface LlmProvider {
	val enabled: Boolean
	// 평가 도구가 어느 키로 부르는지 확인하는 지문(키 해시 앞 8자). 키 자체는 밖으로 내보내지 않는다
	val keyFingerprint: String get() = ""
	fun generate(spec: PromptSpec, user: String, schema: Map<String, Any>, onText: ((String) -> Unit)? = null): ProviderReply
}
