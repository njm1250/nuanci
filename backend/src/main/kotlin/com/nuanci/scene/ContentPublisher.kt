package com.nuanci.scene

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.boot.autoconfigure.condition.ConditionalOnBean
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.json.JsonMapper
import java.time.Duration

// 쌓인 발행 작업을 저장소에 올린다. 새로 생긴 해시 주소 파일을 먼저 올리고 목차를 올린 뒤, 마지막에 포인터를 바꾼다.
// 포인터에는 작업 번호를 릴리스 번호로 적고, 저장소의 포인터가 이미 더 새 릴리스면 덮지 않는다. 늦게 끝난 옛 발행이 새 발행을 되돌리지 못하게 하려는 것이다.
// 저장소 호출은 DB 트랜잭션 밖에서 한다. 작업은 기한을 적어 잡고(선점), 목차 준비와 완료 기록만 짧은 트랜잭션으로 한다.
// 기한이 지난 작업은 다른 서버가 다시 잡을 수 있어 같은 발행이 두 번 돌 수 있지만, 해시 주소 파일은 내용이 같고 포인터는 릴리스 번호로 지켜져 안전하다
@Service
class ContentPublisher(
	private val catalog: SceneCatalog,
	private val jdbc: JdbcClient,
	private val mapper: JsonMapper,
	private val stores: ObjectProvider<ContentStore>,
	transactions: PlatformTransactionManager,
) {
	private val tx = TransactionTemplate(transactions)

	fun publishPending(): Boolean {
		val store = stores.ifAvailable ?: return false
		val job = claim() ?: return false
		try {
			// 목차를 만들며 새 주소 행을 남기는 일과 올릴 목록 읽기를 한 트랜잭션에서 끝낸다. 커밋된 뒤에야 목차를 메모리에 둔다
			val (manifest, pending) = tx.execute {
				val current = catalog.current()
				current.hash to jdbc.sql("select hash, kind, content from published_content where uploaded_at is null")
					.query { rs, _ -> Triple(rs.getString("hash"), rs.getString("kind"), rs.getString("content")) }.list()
					.sortedBy { KIND_ORDER.indexOf(it.second) }
			}!!
			for ((hash, kind, content) in pending) store.putImmutable("${FOLDERS.getValue(kind)}/$hash.json", content)
			if (pending.isNotEmpty()) {
				jdbc.sql("update published_content set uploaded_at = now() where hash in (:hashes)").param("hashes", pending.map { it.first }).update()
			}
			movePointer(store, job, manifest)
			jdbc.sql("update content_publish_job set done_at = now(), claimed_until = null where id <= :job and done_at is null").param("job", job).update()
			return true
		} catch (e: Exception) {
			// 실패하면 잡은 작업을 바로 놓아 다음 주기에 다시 시도한다. 놓기 전에 서버가 죽으면 기한이 지난 뒤 풀린다
			jdbc.sql("update content_publish_job set claimed_until = null where id = :job").param("job", job).update()
			throw e
		}
	}

	// 가장 최근 작업 하나만 하면 된다. 그 작업을 다른 서버가 기한 안에 잡고 있으면 건너뛴다.
	// 두 서버가 동시에 잡으려 하면 한쪽이 행 잠금을 기다린 뒤 바뀐 기한을 보고 빠진다
	private fun claim(): Long? =
		jdbc.sql(
			"""
			update content_publish_job set claimed_until = now() + make_interval(secs => :lease)
			where id = (select max(id) from content_publish_job where done_at is null)
			  and done_at is null and (claimed_until is null or claimed_until < now())
			returning id
			""",
		).param("lease", CLAIM_LEASE.seconds).query(Long::class.java).optional().orElse(null)

	private fun movePointer(store: ContentStore, job: Long, manifest: String) {
		val pointer = mapper.writeValueAsString(mapOf("release" to job, "manifest" to manifest))
		repeat(POINTER_TRIES) {
			val existing = store.readPointer()
			val release = existing?.let { mapper.readTree(it.body).path("release").asLong(0) } ?: 0
			if (release >= job || store.putPointer(pointer, existing?.etag)) return
		}
		error("포인터를 ${POINTER_TRIES}번 시도했지만 바꾸지 못했어요")
	}

	companion object {
		private const val POINTER_TRIES = 3
		// 파일 수십 개를 올리는 데 충분한 시간. 잡은 서버가 죽었을 때 발행이 이만큼 늦어진다
		private val CLAIM_LEASE = Duration.ofMinutes(2)
		// 목차가 가리키는 파일이 먼저 올라가 있어야 하므로 장면과 화면 데이터를 먼저 올린다
		private val KIND_ORDER = listOf("scene", "view", "manifest")
		private val FOLDERS = mapOf("scene" to "scenes", "view" to "views", "manifest" to "manifests")
	}
}

// 저장소가 설정된 서버에서만 5초마다 발행 작업을 확인한다. 실패한 작업은 남아 있다가 다음에 다시 시도한다
@Component
@EnableScheduling
@ConditionalOnBean(ContentStore::class)
class ContentPublishSchedule(private val publisher: ContentPublisher) {
	private val log = LoggerFactory.getLogger(javaClass)

	@Scheduled(fixedDelay = 5000, initialDelay = 5000)
	fun run() {
		try {
			publisher.publishPending()
		} catch (e: Exception) {
			log.warn("장면 발행에 실패했어요. 다음에 다시 시도해요", e)
		}
	}
}
