package com.nuanci.rules

import com.nuanci.TestcontainersConfiguration
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Qualifier
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping
import kotlin.test.assertEquals

// 관리자 기능은 /api/admin 아래에만 둔다. 그 아래는 입구(AdminAuthInterceptor)가 로그인을 확인하지만, 밖에 두면 확인 없이 열린다(ADR 0039).
// 그래서 /api/admin 밖의 주소는 이 목록에 있는 것만 허용한다. 새 공개 API를 만들면 여기에 더하고, 관리자용이면 /api/admin 아래로 옮긴다
@SpringBootTest
@Import(TestcontainersConfiguration::class)
class RouteRuleTest {
	@Autowired @Qualifier("requestMappingHandlerMapping") lateinit var mapping: RequestMappingHandlerMapping

	@Test
	fun `관리자 밖의 주소는 공개하기로 정한 것뿐이다`() {
		val open = mapping.handlerMethods.keys
			.flatMap { info -> info.methodsCondition.methods.ifEmpty { setOf("ANY") }.flatMap { m -> info.patternValues.map { "$m $it" } } }
			.filterNot { it.substringAfter(' ').startsWith("/api/admin") || it.substringAfter(' ') == "/error" }
			.toSortedSet()
		assertEquals(PUBLIC, open, "/api/admin 밖에 새 주소가 생겼다. 공개 API면 PUBLIC에 더하고, 관리자용이면 /api/admin 아래로 옮긴다")
	}

	companion object {
		val PUBLIC = sortedSetOf(
			"DELETE /api/me",
			"GET /api/auth/google",
			"GET /api/auth/google/callback",
			"GET /api/auth/providers",
			"GET /api/content/current",
			"GET /api/content/manifests/{hash}",
			"GET /api/content/objects/{hash}",
			"GET /api/content/views/{hash}",
			"GET /api/live/rooms/{code}",
			"GET /api/live/rooms/{code}/me",
			"GET /api/live/rooms/{code}/progress",
			"GET /api/me",
			"GET /api/progression/ranks",
			"GET /api/push/key",
			"GET /api/review",
			"GET /api/scenes",
			"GET /api/scenes/{id}",
			"GET /api/scenes/{id}/picks",
			"GET /api/test/types",
			"POST /api/auth/logout",
			"POST /api/errors",
			"POST /api/events",
			"POST /api/inquiries",
			"POST /api/live/rooms",
			"POST /api/live/rooms/{code}/close",
			"POST /api/live/rooms/{code}/join",
			"POST /api/live/rooms/{code}/start",
			"POST /api/me/cleared",
			"POST /api/me/sync",
			"POST /api/missing-intents",
			"POST /api/push/subscribe",
			"POST /api/push/unsubscribe",
			"POST /api/review/{id}",
			"POST /api/rewards/clear",
			"POST /api/rewards/seen",
			"POST /api/rewards/sync",
			"POST /api/streak/play",
			"POST /api/streak/sync",
			"PUT /api/live/rooms/{code}/answer",
			"PUT /api/me/avatar",
			"PUT /api/rewards/{id}/color",
		)
	}
}
