package com.nuanci.live

import com.nuanci.TestcontainersConfiguration
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// 답과 마감이 엇갈려도 "마감하는 순간 접수됨으로 보이던 마지막 답이 그대로 결과에 들어간다"를 지키는지 본다.
// 두 트랜잭션을 실제로 겹치게 해야 해서 테스트 전체를 트랜잭션으로 묶지 않는다
@SpringBootTest
@Import(TestcontainersConfiguration::class)
class LiveStoreTest {
	@Autowired lateinit var store: LiveStore
	@Autowired lateinit var transactions: PlatformTransactionManager
	@Autowired lateinit var jdbc: JdbcClient
	@Autowired lateinit var dataSource: DataSource

	// 연결 풀 기본 10개 안에서 돈다: 답 보내는 스레드 6개 + 마감(닫는 중 표시를 따로 커밋해서 연결 2개)
	private val pool = Executors.newFixedThreadPool(WORKERS + 1)

	@BeforeEach
	fun topic() = store.saveTopic(
		"test-topic",
		LiveTopic("Sam", "You could've told me.", "회의 시간이 바뀌었다", choices = listOf(LiveChoice("a", "좀 서운해하네", "서운함", ""), LiveChoice("b", "나한테 따지네", "따짐", ""))),
		active = true,
	)

	@AfterEach
	fun stop() {
		pool.shutdownNow()
	}

	private fun openRoom(): String = store.create("hash").also(store::start)

	private fun joined(code: String) = UUID.randomUUID().also { store.join(code, it) }

	@Test
	fun `제출이 커밋되기 전에 마감하면 마감이 기다리고 결과에 그 답이 있다`() {
		val code = openRoom()
		val me = joined(code)
		val saved = CountDownLatch(1)
		val commit = CountDownLatch(1)
		val submitting = pool.submit {
			TransactionTemplate(transactions).executeWithoutResult {
				store.submit(code, me, "a", 1)
				saved.countDown()
				commit.await()
			}
		}
		saved.await(5, TimeUnit.SECONDS)
		val closing = pool.submit<LiveResult?> { store.close(code) }
		Thread.sleep(300)
		assertFalse(closing.isDone, "제출이 커밋되기 전에 마감이 끝났다")
		commit.countDown()
		submitting.get(5, TimeUnit.SECONDS)
		assertEquals(mapOf("a" to 1, "b" to 0), closing.get(5, TimeUnit.SECONDS)?.counts)
	}

	@Test
	fun `2번 답을 저장한 뒤 1번이 도착하면 2번이 남는다`() {
		val code = openRoom()
		val me = joined(code)
		store.submit(code, me, "b", 2)
		val late = store.submit(code, me, "a", 1)
		assertEquals(LiveAnswer("b", 2), late?.answer)
		assertEquals(mapOf("a" to 0, "b" to 1), store.close(code)?.counts)
	}

	@Test
	fun `마감 뒤에 접수된 답을 다시 보내면 원래 저장된 답을 돌려주고 결과는 그대로다`() {
		val code = openRoom()
		val me = joined(code)
		store.submit(code, me, "a", 1)
		val result = store.close(code)
		val again = store.submit(code, me, "a", 1)
		val changed = store.submit(code, me, "b", 2)
		assertEquals(LiveSubmitted(LiveAnswer("a", 1), LiveState.CLOSED), again)
		assertEquals(LiveSubmitted(LiveAnswer("a", 1), LiveState.CLOSED), changed)
		assertEquals(result, store.room(code)?.result)
		assertEquals(1, result?.total)
	}

	@Test
	fun `마감을 동시에 두 번 눌러도 결과는 하나다`() {
		val code = openRoom()
		store.submit(code, joined(code), "a", 1)
		store.submit(code, joined(code), "b", 1)
		val go = CountDownLatch(1)
		val closes = List(2) { pool.submit<LiveResult?> { go.await(); store.close(code) } }
		go.countDown()
		val (first, second) = closes.map { it.get(5, TimeUnit.SECONDS) }
		assertEquals(LiveResult(mapOf("a" to 1, "b" to 1), 2), first)
		assertEquals(first, second)
		assertEquals(first, store.room(code)?.result)
	}

	@Test
	fun `닫는 중 표시가 있으면 방이 아직 열려 있어도 답을 저장하지 않고 마감 뒤 답과 같이 돌려준다`() {
		val code = openRoom()
		val me = joined(code)
		store.submit(code, me, "a", 1)
		jdbc.sql("insert into live_room_gate (room_code) values (:code)").param("code", code).update()
		assertEquals(LiveSubmitted(LiveAnswer("a", 1), LiveState.CLOSED), store.submit(code, me, "b", 2))
		assertEquals(LiveAnswer("a", 1), store.answer(code, me))
	}

	// 참가자마다 한 스레드가 seq를 올리며 a, b를 번갈아 보낸다. 번갈아 보내므로 마감 뒤에 한 번이라도 저장되면 저장된 답이 마지막 접수 답과 달라진다
	@Test
	fun `답이 계속 들어오는 중에 마감해도 접수됨을 받은 마지막 답이 그대로 결과가 된다`() {
		val code = openRoom()
		val people = List(WORKERS * PER_WORKER) { joined(code) }
		val acked = ConcurrentHashMap<UUID, LiveAnswer>()
		val closedReplies = AtomicInteger()
		val go = CountDownLatch(1)
		val workers = people.chunked(PER_WORKER).map { mine ->
			pool.submit<Unit> {
				go.await()
				val seq = mine.associateWith { 0 }.toMutableMap()
				val open = mine.toMutableSet()
				val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
				while (open.isNotEmpty() && System.nanoTime() < deadline) {
					for (p in open.toList()) {
						val next = seq.getValue(p) + 1
						seq[p] = next
						val sent = LiveAnswer(if (next % 2 == 0) "a" else "b", next)
						val reply = store.submit(code, p, sent.choiceId!!, next)!!
						if (reply.state == LiveState.OPEN) {
							assertEquals(sent, reply.answer, "OPEN으로 돌려받았는데 보낸 답이 아니다")
							acked[p] = sent
						} else {
							closedReplies.incrementAndGet()
							open.remove(p)
						}
					}
				}
			}
		}
		go.countDown()
		Thread.sleep(200)
		val result = store.close(code)
		workers.forEach { it.get(15, TimeUnit.SECONDS) }

		assertTrue(acked.isNotEmpty(), "마감 전에 접수된 답이 없어 겹침을 보지 못했다")
		assertEquals(people.size, closedReplies.get(), "마감 뒤에도 OPEN으로 답을 받은 참가자가 있다")
		for (p in people) assertEquals(acked[p] ?: LiveAnswer(null, 0), store.answer(code, p), "저장된 답이 마지막으로 접수됨을 받은 답과 다르다")
		val expected = listOf("a", "b").associateWith { c -> acked.values.count { it.choiceId == c } }
		assertEquals(expected, result?.counts)
		assertEquals(result, store.room(code)?.result)
	}

	// 닫는 중 표시는 새 잠금만 막고 순서는 방 행 잠금이 지킨다. 표시를 보기 전에 지나간 답이 표시가 커밋된 뒤에야 방 행을 잡아도,
	// 마감의 상태 변경보다 먼저 줄을 섰으면 마감이 기다리고 결과에 들어가야 한다. 다른 세션이 방 행을 쥐어 두 문장을 그 순서로 세운다
	@Test
	fun `닫는 중 표시를 못 보고 지나간 답이 표시 뒤에 방 행을 잡아도 마감이 기다리고 결과에 들어간다`() {
		val code = openRoom()
		val me = joined(code)
		val holder = dataSource.connection.apply { autoCommit = false }
		holder.prepareStatement("select 1 from live_room where code = ? for no key update").apply { setString(1, code) }.executeQuery().close()
		val saved = CountDownLatch(1)
		val commit = CountDownLatch(1)
		val submitting = pool.submit<LiveSubmitted?> {
			TransactionTemplate(transactions).execute { store.submit(code, me, "a", 1).also { saved.countDown(); commit.await() } }
		}
		waitUntilBlocked("select state from live_room where code = % for share")
		val closing = pool.submit<LiveResult?> { store.close(code) }
		waitUntilBlocked("update live_room set state = 'CLOSED'%")
		assertTrue(jdbc.sql("select exists (select 1 from live_room_gate where room_code = :code)").param("code", code).query(Boolean::class.java).single(), "닫는 중 표시가 커밋되지 않았다")

		holder.commit()
		holder.close()
		assertTrue(saved.await(5, TimeUnit.SECONDS), "표시 전에 지나간 답이 방 행을 잡지 못했다")
		Thread.sleep(300)
		assertFalse(closing.isDone, "답이 커밋되기 전에 마감이 끝났다")
		commit.countDown()
		assertEquals(LiveSubmitted(LiveAnswer("a", 1), LiveState.OPEN), submitting.get(5, TimeUnit.SECONDS))
		assertEquals(mapOf("a" to 1, "b" to 0), closing.get(5, TimeUnit.SECONDS)?.counts)
	}

	// 순서 보장이 방 행 잠금에 있어서, 저장소의 close를 거치지 않는 마감(관리 화면, 손으로 친 SQL, 자동 마감 작업)도 DB가 세운다
	@Test
	fun `저장소를 거치지 않는 SQL로 방을 닫아도 커밋 전인 답을 기다려 결과에 넣는다`() {
		val code = openRoom()
		val me = joined(code)
		val saved = CountDownLatch(1)
		val commit = CountDownLatch(1)
		val submitting = pool.submit<LiveSubmitted?> {
			TransactionTemplate(transactions).execute { store.submit(code, me, "a", 1).also { saved.countDown(); commit.await() } }
		}
		assertTrue(saved.await(5, TimeUnit.SECONDS))
		val outsider = pool.submit<Map<String, Int>> { TransactionTemplate(transactions).execute { closeWithPlainSql(code) }!! }
		Thread.sleep(300)
		assertFalse(outsider.isDone, "다른 경로의 마감이 커밋 전인 답을 기다리지 않았다")
		commit.countDown()
		assertEquals(LiveSubmitted(LiveAnswer("a", 1), LiveState.OPEN), submitting.get(5, TimeUnit.SECONDS))
		assertEquals(1, outsider.get(5, TimeUnit.SECONDS)["a"])
	}

	private fun closeWithPlainSql(code: String): Map<String, Int> {
		jdbc.sql("update live_room set state = 'CLOSED', closed_at = now() where code = :code and state = 'OPEN'").param("code", code).update()
		return jdbc.sql("select choice_id, count(*) from live_participant where room_code = :code and choice_id is not null group by choice_id")
			.param("code", code).query { rs, _ -> rs.getString(1) to rs.getInt(2) }.list().toMap()
	}

	private fun waitUntilBlocked(sqlLike: String) {
		val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
		while (jdbc.sql("select count(*) from pg_stat_activity where query like :q and wait_event_type = 'Lock'").param("q", sqlLike).query(Long::class.java).single() == 0L) {
			check(System.nanoTime() < deadline) { "'$sqlLike'가 잠금을 기다리는 상태가 되지 않았다" }
			Thread.sleep(10)
		}
	}

	companion object {
		const val WORKERS = 6
		const val PER_WORKER = 5
	}
}
