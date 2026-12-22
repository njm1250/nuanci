package com.nuanci.live

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

data class SaveLiveTopic(val content: LiveTopic, val active: Boolean = false)

// 라이브 주제 관리. 주제 글은 공개 저장소에 두지 않고 이 API로 DB에만 넣는다. 로그인은 /api/admin 입구(AdminAuthInterceptor)가 확인한다
@RestController
@RequestMapping("/api/admin/live/topics")
class LiveTopicController(private val store: LiveStore) {
	@GetMapping
	fun list() = store.topics()

	@PutMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	fun save(@PathVariable id: String, @RequestBody req: SaveLiveTopic) = store.saveTopic(id, req.content, req.active)

	@ExceptionHandler(IllegalArgumentException::class)
	@ResponseStatus(HttpStatus.BAD_REQUEST)
	fun invalid(e: IllegalArgumentException) = mapOf("message" to e.message)
}
