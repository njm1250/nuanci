package com.nuanci.api

import com.nuanci.TestcontainersConfiguration
import com.nuanci.loadFixtures
import com.nuanci.scene.ContentPublisher
import com.nuanci.scene.ContentStore
import com.nuanci.scene.Pointer
import com.nuanci.scene.SceneCatalog
import com.nuanci.scene.SceneStore
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionSynchronizationManager
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

// 업로드가 실패하거나 다른 서버가 작업을 잡고 있을 때를 흉내 내는 저장소. 올리는 동안 트랜잭션이 열려 있었는지도 기록한다
class UnreliableContentStore : ContentStore {
	val files = linkedMapOf<String, String>()
	var pointer: Pointer? = null
	var failUploads = false
	var uploadsInTransaction = 0
	private var tag = 0

	override fun putImmutable(key: String, json: String) {
		if (TransactionSynchronizationManager.isActualTransactionActive()) uploadsInTransaction++
		if (failUploads) error("저장소 오류")
		files[key] = json
	}

	override fun readPointer() = pointer

	override fun putPointer(json: String, expected: String?): Boolean {
		if (pointer?.etag != expected) return false
		pointer = Pointer("e${++tag}", json)
		return true
	}
}

// 발행이 실패하고 다시 시도하는 흐름은 실제 커밋과 롤백이 일어나야 보이므로, 테스트 트랜잭션 없이 돌리고 끝나면 표를 비운다
@SpringBootTest
@Import(TestcontainersConfiguration::class, ContentPublishFailureTest.Store::class)
class ContentPublishFailureTest {
	@TestConfiguration
	class Store {
		@Bean
		@Primary
		fun contentStore() = UnreliableContentStore()
	}

	@Autowired lateinit var publisher: ContentPublisher
	@Autowired lateinit var fake: UnreliableContentStore
	@Autowired lateinit var store: SceneStore
	@Autowired lateinit var catalog: SceneCatalog
	@Autowired lateinit var mapper: JsonMapper
	@Autowired lateinit var jdbc: JdbcClient
	@Autowired lateinit var transactions: PlatformTransactionManager

	@BeforeEach
	fun seed() {
		catalog.forget()
		store.loadFixtures(mapper)
	}

	@AfterEach
	fun clean() {
		jdbc.sql("truncate scene, scene_version, published_content, content_publish_job cascade").update()
		catalog.forget()
		fake.files.clear()
		fake.pointer = null
		fake.failUploads = false
		fake.uploadsInTransaction = 0
	}

	private fun pointedManifest() = mapper.readTree(fake.pointer!!.body).path("manifest").asString()

	@Test
	fun `업로드가 실패한 뒤 다시 발행하면 포인터가 가리키는 목차와 장면이 모두 저장소에 있다`() {
		fake.failUploads = true
		assertFailsWith<IllegalStateException> { publisher.publishPending() }

		fake.failUploads = false
		assertTrue(publisher.publishPending())

		val manifest = pointedManifest()
		assertTrue("manifests/$manifest.json" in fake.files, "포인터가 저장소에 없는 목차를 가리킨다")
		for (scene in mapper.readTree(fake.files.getValue("manifests/$manifest.json")).path("scenes")) {
			assertTrue("scenes/${scene.path("hash").asString()}.json" in fake.files)
		}
	}

	@Test
	fun `저장소에 올리는 동안에는 DB 트랜잭션을 열어 두지 않는다`() {
		assertTrue(publisher.publishPending())
		assertTrue(fake.files.isNotEmpty())
		assertEquals(0, fake.uploadsInTransaction)
	}

	@Test
	fun `다른 서버가 잡은 작업은 건너뛰고, 잡은 서버가 기한 안에 끝내지 못하면 다른 서버가 이어서 한다`() {
		jdbc.sql("update content_publish_job set claimed_until = now() + interval '1 minute' where done_at is null").update()
		assertFalse(publisher.publishPending())
		assertTrue(fake.files.isEmpty())

		jdbc.sql("update content_publish_job set claimed_until = now() - interval '1 second' where done_at is null").update()
		assertTrue(publisher.publishPending())
		assertEquals(catalog.current().hash, pointedManifest())
	}

	@Test
	fun `업로드가 실패하면 잡은 작업을 바로 놓아 다음 주기에 다시 시도한다`() {
		fake.failUploads = true
		assertFailsWith<IllegalStateException> { publisher.publishPending() }
		val claimed = jdbc.sql("select count(*) from content_publish_job where claimed_until is not null").query(Int::class.java).single()
		assertEquals(0, claimed)
	}

	@Test
	fun `목차를 만든 트랜잭션이 되돌아가면 메모리에도 그 목차를 기억하지 않는다`() {
		TransactionTemplate(transactions).executeWithoutResult { status ->
			catalog.current()
			status.setRollbackOnly()
		}
		val hash = catalog.current().hash
		val kept = jdbc.sql("select count(*) from published_content where hash = :hash").param("hash", hash).query(Int::class.java).single()
		assertEquals(1, kept)
	}
}
