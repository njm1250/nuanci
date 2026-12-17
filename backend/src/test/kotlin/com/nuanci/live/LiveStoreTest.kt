package com.nuanci.live

import com.nuanci.TestcontainersConfiguration
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.annotation.Import
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFalse

// 답과 마감이 엇갈려도 "마감하는 순간 접수됨으로 보이던 마지막 답이 그대로 결과에 들어간다"를 지키는지 본다.
// 두 트랜잭션을 실제로 겹치게 해야 해서 테스트 전체를 트랜잭션으로 묶지 않는다
@SpringBootTest
@Import(TestcontainersConfiguration::class)
class LiveStoreTest {
	@Autowired lateinit var store: LiveStore
	@Autowired lateinit var transactions: PlatformTransactionManager

	private val pool = Executors.newFixedThreadPool(2)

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
}
