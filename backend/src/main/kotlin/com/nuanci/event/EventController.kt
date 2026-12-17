package com.nuanci.event

import com.nuanci.account.AccountStore
import com.nuanci.account.SESSION_COOKIE
import org.springframework.web.bind.annotation.CookieValue
import com.nuanci.review.ReviewStore
import com.nuanci.scene.SceneRepository
import jakarta.validation.Valid
import jakarta.validation.constraints.Pattern
import jakarta.validation.constraints.Positive
import jakarta.validation.constraints.Size
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import java.util.UUID

// 영어 사고 유형 테스트 이벤트. 장면 없이 받고, 결과 유형은 choiceId에 담는다. 문제에 답할 때만 그 문제의 장면·상황을 같이 보낸다
// AI가 화면을 확인하러 들어올 때 붙이는 utm_source 값
const val AI_SOURCE = "ai"

const val TEST_EVENTS = "test_viewed|test_started|test_answered|test_completed|test_shared|test_result_viewed"

// 장면 없이 받는 이벤트. page_engaged는 화면을 처음 누르거나 스크롤한 순간이라 홈에서도 장면에서도 온다. push_opened는 알림을 눌러 들어온 순간.
// page_left는 페이지를 떠나는 순간이고, 열어 둔 시간(초)이 choiceId에 온다. tab_resumed는 30분 넘게 가려져 있던 탭이 다시 살아난 순간이고, 가려져 있던 분이 choiceId에 온다
// live_로 시작하는 라이브 이벤트(방 만들기, 입장, 답, 마감)는 방 코드가 choiceId에 온다
private val SCENELESS = setOf("home_viewed", "page_engaged", "page_left", "push_opened", "tab_resumed", "live_room_created", "live_joined", "live_answered", "live_closed")

data class EventRequest(
	@field:Pattern(regexp = "home_viewed|page_engaged|page_left|tab_resumed|scene_viewed|lead_finished|choice_selected|alternative_viewed|scene_completed|wrap_viewed|next_clicked|share_link_copied|reply_link_copied|reply_viewed|push_offer_shown|push_subscribed|push_opened|free_line_opened|free_line_pick|reward_shown|reward_equipped|hero_shown|hero_picked|live_room_created|live_joined|live_answered|live_closed|$TEST_EVENTS")
	val type: String,
	@field:Size(min = 1, max = 100)
	val sceneId: String? = null,
	@field:Positive
	val sceneVersion: Int? = null,
	val attemptId: UUID? = null,
	val visitorId: UUID,
	@field:Pattern(regexp = "base|followUp")
	val step: String? = null,
	@field:Size(max = 100)
	val choiceId: String? = null,
	@field:Pattern(regexp = "home|next|share|direct")
	val entry: String? = null,
	@field:Size(max = 100)
	val utmSource: String? = null,
	@field:Size(max = 100)
	val utmMedium: String? = null,
	@field:Size(max = 100)
	val utmCampaign: String? = null,
	@field:Size(max = 255)
	val referrer: String? = null,
	// 브라우저가 자동화 도구로 움직이고 있는지(navigator.webdriver)
	val automated: Boolean? = null,
	// 어느 판에서 온 이벤트인지. 외국인용 한국어판만 ko를 보내고, 원래 판은 보내지 않는다
	@field:Pattern(regexp = "en|ko")
	val learn: String? = null,
)

@RestController
@RequestMapping("/api/events")
class EventController(
	private val events: SceneEventRepository,
	private val scenes: SceneRepository,
	private val accounts: AccountStore,
	private val jdbc: JdbcClient,
	private val reviews: ReviewStore,
) {
	@PostMapping
	@ResponseStatus(HttpStatus.ACCEPTED)
	fun record(
		@Valid @RequestBody req: EventRequest,
		@CookieValue(SESSION_COOKIE, required = false) token: String?,
		@RequestHeader(HttpHeaders.USER_AGENT, required = false) userAgent: String?,
	) {
		val account = accounts.account(token)
		// 홈 방문, 화면 반응, 테스트 이벤트는 장면 없이 받는다. 나머지는 장면·버전·시도가 모두 있어야 한다
		val test = req.type.startsWith("test_")
		if (req.type !in SCENELESS && !test) {
			if (req.sceneId == null || req.sceneVersion == null || req.attemptId == null) throw ResponseStatusException(HttpStatus.BAD_REQUEST, "scene required")
		}
		if (req.sceneId != null && !scenes.existsById(req.sceneId)) throw ResponseStatusException(HttpStatus.BAD_REQUEST, "unknown scene")
		events.save(
			SceneEvent(req.type, req.sceneId, req.sceneVersion, req.attemptId, req.visitorId, req.step, req.choiceId, req.entry, userId = account?.id, authState = if (account == null) "guest" else "member", learn = req.learn.takeIf { it == "ko" }),
		)
		// 그 질문의 첫 선택이 O가 아니면 다음에 다시 물을 복습 카드를 만든다. 복습 화면은 원래 판에만 있어서 한국어판 답은 카드로 만들지 않는다
		if (req.type == "choice_selected" && req.learn != "ko" && req.sceneId != null && req.sceneVersion != null && req.step != null && req.choiceId != null) {
			reviews.recordPick(account?.id ?: req.visitorId, req.visitorId, account?.id, req.sceneId, req.sceneVersion, req.step, req.choiceId)
		}
		// 처음 들어온 경로만 남긴다. 나중에 다른 링크로 다시 와도 덮어쓰지 않는다
		if (req.utmSource != null || req.referrer != null) {
			jdbc.sql("insert into visitor_source (visitor_id, source, medium, campaign, referrer) values (:v, :s, :m, :c, :r) on conflict do nothing")
				.param("v", req.visitorId)
				.param("s", req.utmSource?.lowercase())
				.param("m", req.utmMedium?.lowercase())
				.param("c", req.utmCampaign?.lowercase())
				.param("r", req.referrer?.lowercase())
				.update()
		}
		// 처음 본 기기 종류를 남긴다. 나중에라도 봇 신호가 오면 봇으로 바꾼다
		jdbc.sql(
			"""
			insert into visitor_client (visitor_id, client, user_agent) values (:v, :c, :ua)
			on conflict (visitor_id) do update set client = excluded.client, user_agent = excluded.user_agent
			where excluded.client = '${ClientKind.BOT}' and visitor_client.client <> '${ClientKind.BOT}'
			""",
		).param("v", req.visitorId).param("c", ClientKind.of(userAgent, req.automated == true, req.utmSource, req.referrer)).param("ua", userAgent?.take(300)).update()
		// 알림을 눌러 들어오면 안 연 알림 수를 0으로 돌린다. 연달아 안 연 알림이 쌓여야만 보내기를 멈춘다
		if (req.type == "push_opened") {
			jdbc.sql("update push_subscription set unopened = 0 where visitor_id = :v").param("v", req.visitorId).update()
		}
		// utm_source=ai로 들어온 방문은 AI가 화면을 확인한 것이라 내부 방문자로 돌려 이용 지표에서 뺀다
		if (req.utmSource?.lowercase() == AI_SOURCE) {
			jdbc.sql("insert into internal_visitor (visitor_id) values (:v) on conflict do nothing").param("v", req.visitorId).update()
		}
	}
}
