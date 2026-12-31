package com.nuanci.account

import jakarta.servlet.http.HttpServletResponse
import com.nuanci.reward.RewardCatalog
import com.nuanci.review.ReviewStore
import com.nuanci.reward.RewardStore
import com.nuanci.streak.StreakStore
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.http.ResponseCookie
import org.springframework.web.bind.annotation.CookieValue
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import java.util.UUID

// placed는 아지트에 둔 물건이다. 예전 화면은 placed 없이 보내므로, 그때는 저장된 값을 그대로 둔다.
// accessory는 아이템을 하나만 쓰던 예전 화면이 보내는 값이다. wear가 비어 있으면 이것을 쓴다
// badge는 이름 옆에 다는 연속 기록 뱃지(며칠짜리). 0이면 떼고, 없으면 저장된 값을 그대로 둔다
// hairColor는 주인공 머리색 id. "natural"이면 그림의 기본 머리색으로 돌리고, 없으면(예전 화면) 저장된 값을 그대로 둔다
data class Avatar(val hero: String = "girl", val wear: List<String> = emptyList(), val placed: List<String>? = null, val badge: Int? = null, val accessory: String? = null, val hairColor: String? = null)

data class MeResponse(val name: String?, val email: String?, val picture: String?, val cleared: List<String>, val avatar: Avatar?)

data class SyncRequest(val visitorId: UUID? = null, val cleared: List<String> = emptyList())

data class ClearedRequest(val sceneId: String = "")

// 로그인한 사용자의 정보와 끝낸 장면. 로그인하면 이 기기의 기록을 합쳐 계정에 남긴다
@RestController
@RequestMapping("/api/me")
class MeController(private val accounts: AccountStore, private val rewards: RewardStore, private val streaks: StreakStore, private val reviews: ReviewStore) {
	// 로그인하지 않은 방문자는 오류가 아니라 "정보 없음"이라 204로 답한다. 401이면 모든 화면에서 브라우저 콘솔 오류로 남는다
	@GetMapping
	fun me(@CookieValue(SESSION_COOKIE, required = false) token: String?): ResponseEntity<MeResponse> {
		val account = accounts.account(token) ?: return ResponseEntity.noContent().build()
		return ResponseEntity.ok(response(account))
	}

	// 이 기기에서 끝낸 장면을 계정에 합치고, 합친 결과를 돌려준다
	@PostMapping("/sync")
	fun sync(@CookieValue(SESSION_COOKIE, required = false) token: String?, @RequestBody req: SyncRequest): MeResponse {
		val account = require(token)
		accounts.addCleared(account.id, req.cleared)
		req.visitorId?.let { accounts.linkVisitor(account.id, it) }
		return response(account)
	}

	// 아지트에서 꾸민 모습과 치워 둔 물건을 저장한다. 쓰는 아이템은 계정이 가진 것이어야 한다
	@PutMapping("/avatar")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	fun avatar(@CookieValue(SESSION_COOKIE, required = false) token: String?, @RequestBody req: Avatar) {
		val account = require(token)
		val wear = req.wear.ifEmpty { listOfNotNull(req.accessory) }.distinct()
		val placed = (req.placed ?: account.roomPlaced).distinct()
		val valid = req.hero in HEROES && placed.size <= MAX_PLACED && placed.all(ITEM_ID::matches) && wear.size <= MAX_WEAR
		if (!valid) throw ResponseStatusException(HttpStatus.BAD_REQUEST)
		val defs = wear.map { RewardCatalog.find(it)?.takeIf { def -> def.kind == "wear" } ?: throw ResponseStatusException(HttpStatus.FORBIDDEN) }
		if (defs.map { it.slot }.distinct().size != defs.size) throw ResponseStatusException(HttpStatus.BAD_REQUEST, "one item per slot")
		if (placed.any { RewardCatalog.find(it)?.kind != "room" }) throw ResponseStatusException(HttpStatus.FORBIDDEN)
		for (item in wear + placed) {
			if (!rewards.owns(account.id, item)) throw ResponseStatusException(HttpStatus.FORBIDDEN)
		}
		val badge = when (req.badge) {
			null -> account.badge
			0 -> null
			else -> {
				if (!streaks.hasBadge(account.id, req.badge)) throw ResponseStatusException(HttpStatus.FORBIDDEN)
				req.badge
			}
		}
		val hairColor = when (req.hairColor) {
			null -> account.hairColor
			NATURAL_HAIR -> null
			else -> req.hairColor.takeIf { it in HAIR_COLORS } ?: throw ResponseStatusException(HttpStatus.BAD_REQUEST)
		}
		accounts.saveAvatar(account.id, req.hero, wear, placed, badge, hairColor)
	}

	@PostMapping("/cleared")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	fun cleared(@CookieValue(SESSION_COOKIE, required = false) token: String?, @RequestBody req: ClearedRequest) {
		val account = require(token)
		accounts.addCleared(account.id, listOf(req.sceneId))
	}

	@DeleteMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	fun delete(@CookieValue(SESSION_COOKIE, required = false) token: String?, response: HttpServletResponse) {
		val account = require(token)
		rewards.deleteOwner(account.id)
		streaks.deleteOwner(account.id)
		reviews.deleteOwner(account.id)
		accounts.delete(account.id)
		response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(SESSION_COOKIE, "").path("/").maxAge(0).build().toString())
	}

	private fun require(token: String?) = accounts.account(token) ?: throw ResponseStatusException(HttpStatus.UNAUTHORIZED)

	private fun response(account: Account): MeResponse {
		val cleared = accounts.cleared(account.id)
		val avatar = account.hero?.let {
			Avatar(it, account.wear, account.roomPlaced, account.badge, hairColor = account.hairColor ?: NATURAL_HAIR)
		}
		return MeResponse(account.name, account.email, account.picture, cleared, avatar)
	}

	companion object {
		private val HEROES = setOf("boy", "girl")
		// 화면의 머리색 목록(frontend stage/hair.ts의 HAIR_COLORS)과 같은 id
		private val HAIR_COLORS = setOf("black", "milk", "blonde", "pink", "blue", "wine")
		private const val NATURAL_HAIR = "natural"
		private val ITEM_ID = Regex("^[a-z][a-z-]{0,39}$")
		private const val MAX_PLACED = 40
		private const val MAX_WEAR = 4
	}
}
