package com.nuanci.live

import jakarta.validation.Valid
import jakarta.validation.constraints.Positive
import jakarta.validation.constraints.Size
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Duration
import java.time.Instant
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

const val HOST_KEY_HEADER = "X-Live-Host-Key"

data class CreatedRoom(val code: String, val hostKey: String)
data class JoinRequest(val participantKey: UUID)
data class JoinResponse(val state: LiveState)
data class AnswerRequest(
	val participantKey: UUID,
	@field:Size(min = 1, max = 40)
	val choiceId: String,
	// 브라우저가 누를 때마다 하나씩 올리는 번호. 서버는 더 큰 번호만 저장한다
	@field:Positive
	val seq: Int,
)
data class AnswerResponse(val choiceId: String?, val seq: Int, val state: LiveState)

// 뉘앙시 라이브 API. 참가자는 브라우저가 만든 번호(UUID)로, 진행자는 방을 만들 때 받은 열쇠(헤더)로 구분한다. 로그인은 없다
@RestController
@RequestMapping("/api/live/rooms")
class LiveController(private val store: LiveStore) {
	private val random = SecureRandom()
	private val cache = ConcurrentHashMap<String, Pair<Instant, LiveRoom>>()

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	fun create(): CreatedRoom {
		val key = ByteArray(24).also(random::nextBytes).let { Base64.getUrlEncoder().withoutPadding().encodeToString(it) }
		return CreatedRoom(store.create(hash(key)), key)
	}

	@PostMapping("/{code}/join")
	fun join(@PathVariable code: String, @RequestBody req: JoinRequest): JoinResponse =
		JoinResponse(store.join(code, req.participantKey) ?: notFound())

	// 참가자가 1~1.5초마다 묻는 방 상태. 방마다 DB를 초당 한 번만 읽도록 1초 동안 들고 답한다.
	// 그사이 바뀐 상태가 조금 늦게 보일 수 있지만, 브라우저는 앞선 상태만 받아들여서 뒤로 돌아가지 않는다
	@GetMapping("/{code}")
	fun room(@PathVariable code: String): LiveRoom {
		val now = Instant.now()
		cache[code]?.takeIf { Duration.between(it.first, now) < CACHE_FOR }?.let { return it.second }
		val room = store.room(code) ?: notFound()
		if (cache.size > CACHE_LIMIT) cache.entries.removeIf { Duration.between(it.value.first, now) >= CACHE_FOR }
		cache[code] = now to room
		return room
	}

	@PostMapping("/{code}/start")
	fun start(@PathVariable code: String, @RequestHeader(HOST_KEY_HEADER, required = false) key: String?): LiveRoom {
		requireHost(code, key)
		store.start(code)
		return fresh(code)
	}

	@PutMapping("/{code}/answer")
	fun answer(@PathVariable code: String, @Valid @RequestBody req: AnswerRequest): AnswerResponse {
		val room = room(code)
		if (room.topic.choices.none { it.id == req.choiceId }) throw ResponseStatusException(HttpStatus.BAD_REQUEST, "unknown choice")
		// 들어온 적 없는 번호면 404. 브라우저는 다시 입장한 뒤 같은 번호로 보낸다
		val saved = store.submit(code, req.participantKey, req.choiceId, req.seq) ?: notFound()
		return AnswerResponse(saved.answer.choiceId, saved.answer.seq, saved.state)
	}

	@GetMapping("/{code}/me")
	fun me(@PathVariable code: String, @RequestParam participant: UUID): LiveAnswer =
		store.answer(code, participant) ?: LiveAnswer(null, 0)

	@GetMapping("/{code}/progress")
	fun progress(@PathVariable code: String, @RequestHeader(HOST_KEY_HEADER, required = false) key: String?): LiveProgress {
		requireHost(code, key)
		return store.progress(code)
	}

	@PostMapping("/{code}/close")
	fun close(@PathVariable code: String, @RequestHeader(HOST_KEY_HEADER, required = false) key: String?): LiveRoom {
		requireHost(code, key)
		store.close(code)
		return fresh(code)
	}

	@ExceptionHandler(NoActiveTopic::class)
	@ResponseStatus(HttpStatus.SERVICE_UNAVAILABLE)
	fun noTopic(e: NoActiveTopic) = mapOf("message" to e.message)

	@ExceptionHandler(RoomFull::class, RoomNotOpen::class)
	@ResponseStatus(HttpStatus.CONFLICT)
	fun conflict(e: RuntimeException) = mapOf("message" to e.message)

	private fun fresh(code: String): LiveRoom {
		cache.remove(code)
		return store.room(code) ?: notFound()
	}

	// 열쇠는 해시만 저장한다. 비교는 걸린 시간으로 열쇠를 짐작할 수 없게 한다
	private fun requireHost(code: String, key: String?) {
		val saved = store.hostKeyHash(code) ?: notFound()
		if (key == null || !MessageDigest.isEqual(saved.toByteArray(), hash(key).toByteArray())) throw ResponseStatusException(HttpStatus.FORBIDDEN)
	}

	private fun hash(key: String) = MessageDigest.getInstance("SHA-256").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }

	private fun notFound(): Nothing = throw ResponseStatusException(HttpStatus.NOT_FOUND)

	companion object {
		val CACHE_FOR: Duration = Duration.ofSeconds(1)
		const val CACHE_LIMIT = 2000
	}
}
