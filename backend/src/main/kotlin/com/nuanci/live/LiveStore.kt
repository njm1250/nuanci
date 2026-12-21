package com.nuanci.live

import org.springframework.dao.DuplicateKeyException
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Repository
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.TransactionDefinition
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.json.JsonMapper
import java.security.SecureRandom
import java.util.UUID

enum class LiveState { WAITING, OPEN, CLOSED }

// 보기 하나. short는 결과 막대 옆에 붙는 짧은 이름, heard는 "이럴 때 그렇게 들린다"는 설명이다. 맞고 틀림은 없다
data class LiveChoice(val id: String, val label: String, val short: String, val heard: String)
data class LiveStage(val set: String, val time: String = "day", val partner: String)
data class LiveTopic(val partnerName: String, val line: String, val situation: String, val talk: String? = null, val stage: LiveStage? = null, val choices: List<LiveChoice>)

// 보기마다 고른 사람 수. 아무도 안 고른 보기도 0으로 들어간다
data class LiveResult(val counts: Map<String, Int>, val total: Int)

data class LiveRoom(val code: String, val state: LiveState, val topic: LiveTopic, val result: LiveResult?)

data class LiveAnswer(val choiceId: String?, val seq: Int)

// 답을 보낸 뒤 서버에 지금 남아 있는 답과 방 상태. 방이 OPEN이 아니면 보낸 답은 저장되지 않고 원래 답이 돌아간다
data class LiveSubmitted(val answer: LiveAnswer, val state: LiveState)

data class LiveProgress(val joined: Int, val answered: Int)

class NoActiveTopic : RuntimeException("켜 둔 라이브 주제가 없다")
class RoomFull : RuntimeException("방이 가득 찼다")
class RoomNotOpen : RuntimeException("방이 아직 열리지 않았다")

// 라이브 방 저장소. 답과 마감이 엇갈려도 "마감하는 순간 접수됨으로 보이던 마지막 답이 결과에 들어간다"를 DB 잠금과 seq로 지킨다.
// 답끼리는 방 행을 공유 잠금(FOR SHARE)으로 잡아 함께 진행하고, 마감만 방 행을 바꾸며 먼저 잡힌 답이 커밋되기를 기다린다.
// 마감은 방 행을 바꾸기 전에 "닫는 중" 표시(live_room_gate)를 먼저 커밋한다. 표시를 본 답은 방 행을 잡지 않으므로,
// 답이 끊이지 않아도 새 공유 잠금이 마감 앞에 계속 끼어들지 못하고 마감은 표시 전에 들어온 답만 기다린다
@Repository
class LiveStore(private val jdbc: JdbcClient, private val mapper: JsonMapper, transactions: PlatformTransactionManager) {
	private val random = SecureRandom()

	// 닫는 중 표시는 마감의 트랜잭션과 따로 먼저 커밋해야 답에게 보인다
	private val separately = TransactionTemplate(transactions).apply { propagationBehavior = TransactionDefinition.PROPAGATION_REQUIRES_NEW }

	// 켜 둔 주제를 복사해 새 방을 만든다. 코드가 겹치면 다시 뽑는다
	@Transactional
	fun create(hostKeyHash: String): String {
		val (topicId, content) = jdbc.sql("select id, content::text from live_topic where active order by updated_at desc limit 1")
			.query { rs, _ -> rs.getString(1) to rs.getString(2) }.optional().orElseThrow { NoActiveTopic() }
		repeat(5) {
			val code = newCode()
			try {
				jdbc.sql("insert into live_room (code, host_key_hash, topic_id, topic, state) values (:code, :hash, :topic, cast(:content as json), 'WAITING')")
					.param("code", code).param("hash", hostKeyHash).param("topic", topicId).param("content", content).update()
				return code
			} catch (_: DuplicateKeyException) {
			}
		}
		error("방 코드를 다섯 번 뽑았는데 모두 겹쳤다")
	}

	fun room(code: String): LiveRoom? =
		jdbc.sql("select state, topic::text, result::text from live_room where code = :code").param("code", code)
			.query { rs, _ -> LiveRoom(code, LiveState.valueOf(rs.getString(1)), topic(rs.getString(2)), rs.getString(3)?.let { mapper.readValue(it, LiveResult::class.java) }) }
			.optional().orElse(null)

	fun hostKeyHash(code: String): String? =
		jdbc.sql("select host_key_hash from live_room where code = :code").param("code", code).query(String::class.java).optional().orElse(null)

	// 참가자를 등록한다. 같은 번호로 다시 와도 한 사람이다. 마감된 방에는 등록하지 않고 결과만 보게 한다
	fun join(code: String, participant: UUID): LiveState? {
		val state = jdbc.sql("select state from live_room where code = :code").param("code", code).query(String::class.java).optional().orElse(null)
			?.let(LiveState::valueOf) ?: return null
		if (state == LiveState.CLOSED) return state
		val added = jdbc.sql(
			"""
			insert into live_participant (room_code, participant_key)
			select :code, :key where (select count(*) from live_participant where room_code = :code) < :limit
			on conflict do nothing
			""",
		).param("code", code).param("key", participant).param("limit", MAX_PARTICIPANTS).update()
		if (added == 0 && answer(code, participant) == null) throw RoomFull()
		return state
	}

	// 진행자가 시작하면 답을 받기 시작한다. 이미 시작했거나 닫혔으면 그대로 둔다
	fun start(code: String) {
		jdbc.sql("update live_room set state = 'OPEN', opened_at = now() where code = :code and state = 'WAITING'").param("code", code).update()
	}

	// 답을 저장하거나 바꾸고 지금 저장된 답을 돌려준다. 응답은 커밋한 뒤에 나가므로, 응답을 받았으면 그 답은 마감 집계에 들어간다.
	// 방 행을 공유 잠금으로 잡아 그사이 마감이 끼어들지 못하게 하고, 마감이 먼저 잡았으면 기다렸다가 바뀐 상태(CLOSED)를 읽고 저장하지 않는다.
	// 잡기 전에 닫는 중 표시를 잠금 없이 보고, 있으면 방 행을 잡지 않고 마감 뒤 답처럼 저장된 답과 CLOSED를 돌려준다.
	// 이때 표시 전에 지나간 같은 참가자의 다른 답이 아직 저장 중이면 돌려주는 답이 마지막이 아닐 수 있다. 그 답은 따로 OPEN을 받고, 화면은 seq가 큰 답을 남긴다.
	// 더 큰 seq만 저장해서, 늦게 도착한 옛 답이 새 답을 덮지 않고 같은 답을 다시 보내도 한 번만 들어간다
	@Transactional
	fun submit(code: String, participant: UUID, choiceId: String, seq: Int): LiveSubmitted? {
		if (closing(code)) return answer(code, participant)?.let { LiveSubmitted(it, LiveState.CLOSED) }
		val state = jdbc.sql("select state from live_room where code = :code for share").param("code", code).query(String::class.java).optional().orElse(null)
			?.let(LiveState::valueOf) ?: return null
		if (state == LiveState.OPEN) {
			jdbc.sql(
				"""
				update live_participant set choice_id = :choice, seq = :seq, answered_at = now()
				where room_code = :code and participant_key = :key and seq < :seq
				""",
			).param("choice", choiceId).param("seq", seq).param("code", code).param("key", participant).update()
		}
		return answer(code, participant)?.let { LiveSubmitted(it, state) }
	}

	fun answer(code: String, participant: UUID): LiveAnswer? =
		jdbc.sql("select choice_id, seq from live_participant where room_code = :code and participant_key = :key")
			.param("code", code).param("key", participant).query { rs, _ -> LiveAnswer(rs.getString(1), rs.getInt(2)) }.optional().orElse(null)

	fun progress(code: String): LiveProgress =
		jdbc.sql("select count(*), count(choice_id) from live_participant where room_code = :code").param("code", code)
			.query { rs, _ -> LiveProgress(rs.getInt(1), rs.getInt(2)) }.single()

	// 마감하고 결과를 한 번만 써 둔다. 방 행을 바꾸므로 공유 잠금을 잡은 답들이 커밋될 때까지 기다리고, 그 뒤에 센다(Read Committed라 기다린 뒤의 집계에 그 답이 보인다).
	// 방 행을 바꾸기 전에 닫는 중 표시를 따로 커밋해, 그 뒤에 오는 답이 방 행을 잡지 않게 한다. 열린 방에만 표시해서 시작 전 방에 남지 않게 한다.
	// 이미 닫혔으면 아무것도 바꾸지 않고 저장된 결과를 돌려준다. 두 번 눌러도 결과는 하나다
	@Transactional
	fun close(code: String): LiveResult? {
		separately.executeWithoutResult {
			jdbc.sql("insert into live_room_gate (room_code) select code from live_room where code = :code and state = 'OPEN' on conflict do nothing")
				.param("code", code).update()
		}
		val topic = jdbc.sql("update live_room set state = 'CLOSED', closed_at = now() where code = :code and state = 'OPEN' returning topic::text")
			.param("code", code).query(String::class.java).optional().orElse(null)
		if (topic == null) {
			val room = room(code) ?: return null
			return room.result ?: throw RoomNotOpen()
		}
		val counted = jdbc.sql("select choice_id, count(*) from live_participant where room_code = :code and choice_id is not null group by choice_id")
			.param("code", code).query { rs, _ -> rs.getString(1) to rs.getInt(2) }.list().toMap()
		val result = LiveResult(topic(topic).choices.associate { it.id to (counted[it.id] ?: 0) }, counted.values.sum())
		jdbc.sql("update live_room set result = cast(:result as json) where code = :code").param("result", mapper.writeValueAsString(result)).param("code", code).update()
		return result
	}

	fun topics(): List<Map<String, Any>> =
		jdbc.sql("select id, content::text, active from live_topic order by id")
			.query { rs, _ -> mapOf("id" to rs.getString(1), "content" to topic(rs.getString(2)), "active" to rs.getBoolean(3)) }.list()

	// 주제를 저장한다. 켜면 다른 주제는 끈다(첫 버전은 주제 한 개). 이미 열린 방은 복사해 둔 주제를 쓰므로 바뀌지 않는다
	@Transactional
	fun saveTopic(id: String, content: LiveTopic, active: Boolean) {
		require(id.matches(Regex("[a-z0-9-]{1,40}"))) { "id는 영어 소문자·숫자·하이픈 40자까지" }
		require(content.choices.size in 2..4) { "보기는 2~4개" }
		require(content.choices.map { it.id }.toSet().size == content.choices.size) { "보기 id가 겹친다" }
		require(content.choices.all { it.id.isNotBlank() && it.id.length <= 40 && it.label.isNotBlank() && it.short.isNotBlank() }) { "보기 id·label·short는 비울 수 없다" }
		require(content.line.isNotBlank() && content.partnerName.isNotBlank()) { "line·partnerName은 비울 수 없다" }
		if (active) jdbc.sql("update live_topic set active = false where id <> :id").param("id", id).update()
		jdbc.sql(
			"""
			insert into live_topic (id, content, active, updated_at) values (:id, cast(:content as json), :active, now())
			on conflict (id) do update set content = excluded.content, active = excluded.active, updated_at = now()
			""",
		).param("id", id).param("content", mapper.writeValueAsString(content)).param("active", active).update()
	}

	// 참가자 행(누가 무엇을 골랐는지)은 7일 뒤에 지운다. 방과 결과는 남긴다
	@Scheduled(cron = "0 30 4 * * *", zone = "Asia/Seoul")
	fun forgetParticipants() {
		jdbc.sql("delete from live_participant where room_code in (select code from live_room where created_at < now() - interval '7 days')").update()
	}

	private fun closing(code: String): Boolean =
		jdbc.sql("select exists (select 1 from live_room_gate where room_code = :code)").param("code", code).query(Boolean::class.java).single()

	private fun topic(json: String): LiveTopic = mapper.readValue(json, LiveTopic::class.java)

	private fun newCode() = String(CharArray(CODE_LENGTH) { CODE_CHARS[random.nextInt(CODE_CHARS.length)] })

	companion object {
		// 헷갈리는 글자(i, l, o, 0, 1)를 뺀 31자로 여섯 자리. 약 8억 8천만 가지다
		const val CODE_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"
		const val CODE_LENGTH = 6
		const val MAX_PARTICIPANTS = 300
	}
}
