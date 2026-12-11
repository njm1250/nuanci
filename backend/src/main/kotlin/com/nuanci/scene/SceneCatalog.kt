package com.nuanci.scene

import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.security.MessageDigest
import java.time.Instant
import java.util.concurrent.atomic.AtomicReference

data class CatalogEntry(
	val id: String,
	val number: Int,
	val title: String,
	val version: Int,
	val relation: String,
	val place: String,
	val category: String?,
	// 이 장면이 가르치는 말. en은 한국어 화면으로 영어를, ko는 영어 화면으로 한국어를 배우는 외국인용 판이다. 목록은 판마다 따로 만든다
	val learn: String,
	val stage: JsonNode?,
	// 고르기 직전 상대가 하는 말. 홈 대표 카드의 장면 그림 위 말풍선에 쓴다
	val partnerLine: String,
	val partnerName: String,
	// 장면이 처음 저장된 때(첫 버전). 목록의 NEW 표시를 "공개 후 14일 이내"로 정하는 데 쓴다
	val createdAt: String?,
	val hash: String,
)

// 공개 장면 묶음 하나. 목차(manifest)와 장면 본문(objects)을 모두 내용 해시로 부른다
class Catalog(val hash: String, val manifest: String, val objects: Map<String, String>, val views: Map<String, String>, val entries: List<CatalogEntry> = emptyList())

// 공개 장면을 해시 주소로 내보낸다. 내용이 같으면 주소도 같아서, 받는 쪽은 받은 목차와 장면을 무효화 없이 캐시해도 된다.
// 무엇이 지금 목차인지는 current 하나만 짧게 묻는다. 목차는 공개 장면의 (id, 버전, 번호) 목록이 바뀔 때만 다시 만든다.
// 한 번 내보낸 목차와 본문은 DB에 남겨서, 예전 목차를 들고 있는 쪽도 그 주소를 계속 읽을 수 있다
@Service
class SceneCatalog(
	private val scenes: SceneRepository,
	private val versions: SceneVersionRepository,
	private val store: SceneStore,
	private val mapper: JsonMapper,
	private val jdbc: JdbcClient,
) {
	private val cached = AtomicReference<Pair<String, Catalog>?>(null)

	fun current(): Catalog {
		val published = scenes.findAllByStatusOrderBySortOrder(SceneStatus.PUBLISHED)
		val fingerprint = published.joinToString(",") { "${it.id}:${it.currentVersion}:${it.number}" }
		cached.get()?.let { (key, catalog) -> if (key == fingerprint) return catalog }
		val built = build(published)
		remember(fingerprint, built)
		return built
	}

	// 목차를 만들며 남긴 주소 행이 트랜잭션과 함께 되돌아가면 메모리의 목차도 버려야 한다.
	// 그래서 트랜잭션 안이면 커밋된 뒤에만 기억한다. 안 그러면 다음 발행이 메모리의 목차를 믿고 올릴 파일이 없다고 판단해, 저장소에 없는 목차를 포인터에 적는다
	private fun remember(fingerprint: String, catalog: Catalog) {
		if (!TransactionSynchronizationManager.isSynchronizationActive()) return cached.set(fingerprint to catalog)
		TransactionSynchronizationManager.registerSynchronization(object : TransactionSynchronization {
			override fun afterCommit() = cached.set(fingerprint to catalog)
		})
	}

	// 메모리의 목차를 버린다. 운영에서는 버전 번호가 계속 올라가 지문이 겹치지 않지만, 테스트는 트랜잭션을 되돌려 같은 지문이 다시 나온다
	fun forget() = cached.set(null)

	fun manifest(hash: String): String? = current().takeIf { it.hash == hash }?.manifest ?: stored(hash, "manifest")

	fun scene(hash: String): String? = current().objects[hash] ?: stored(hash, "scene")

	fun view(hash: String): String? = current().views[hash] ?: stored(hash, "view")

	private fun stored(hash: String, kind: String): String? =
		jdbc.sql("select content from published_content where hash = :hash and kind = :kind").param("hash", hash).param("kind", kind).query(String::class.java).optional().orElse(null)

	// 새로 생긴 주소만 한 번의 쿼리로 남긴다. 이미 있는 주소는 내용이 같으므로 건너뛴다
	private fun keep(catalog: Catalog) {
		val rows = catalog.objects.map { (hash, json) -> Triple(hash, "scene", json) } +
			catalog.views.map { (hash, json) -> Triple(hash, "view", json) } +
			Triple(catalog.hash, "manifest", catalog.manifest)
		jdbc.sql(
			"""
			insert into published_content (hash, kind, content)
			select * from unnest(:hashes::text[], :kinds::text[], :contents::text[])
			on conflict (hash) do nothing
			""",
		).param("hashes", rows.map { it.first }.toTypedArray()).param("kinds", rows.map { it.second }.toTypedArray()).param("contents", rows.map { it.third }.toTypedArray()).update()
	}

	private fun build(published: List<Scene>): Catalog {
		val byId = versions.findCurrentByStatus(SceneStatus.PUBLISHED).associateBy { it.sceneId }
		val objects = linkedMapOf<String, String>()
		val contents = published.map { store.read(byId.getValue(it.id)) }
		val created = firstSaved()
		val entries = published.zip(contents) { scene, content ->
			// 저장할 때의 해시가 아니라 내보내는 그대로의 해시를 쓴다. 읽을 때 형식을 바꿔 주는 코드가 달라져도 주소와 내용이 어긋나지 않는다
			// 버전은 목차에만 둔다. 본문에 넣으면 같은 내용으로 되돌려도 주소가 새로 생긴다
			val json = mapper.writeValueAsString(content.deepCopy().apply { remove("version") })
			val hash = sha256(json)
			objects[hash] = json
			CatalogEntry(
				id = scene.id,
				number = scene.number,
				title = scene.title,
				version = scene.currentVersion,
				relation = content.path("relation").asString(""),
				place = content.path("place").asString(""),
				category = content.path("category").asString(null),
				learn = learnOf(content),
				stage = content.path("base").path("stage").takeUnless { it.isMissingNode },
				partnerLine = content.path("base").path("partnerLine").asString(""),
				partnerName = content.path("partnerName").asString(""),
				createdAt = created[scene.id]?.toString(),
				hash = hash,
			)
		}
		// 화면별 데이터도 내용 해시로 부른다. 장면 하나를 고쳐도 그 화면의 결과가 그대로면 주소도 그대로다.
		// 표현 모음과 홈 데모는 원래 판(한국어 화면) 화면이라 한국어판 장면을 넣지 않는다
		val english = contents.filter { learnOf(it) == "en" }
		val views = mapOf("book" to SceneViews.book(mapper, english), "reel" to SceneViews.reel(mapper, english)).mapValues { mapper.writeValueAsString(it.value) }
		val viewHashes = views.mapValues { sha256(it.value) }
		val manifest = mapper.writeValueAsString(mapOf("scenes" to entries, "views" to viewHashes))
		return Catalog(sha256(manifest), manifest, objects, views.entries.associate { (name, json) -> viewHashes.getValue(name) to json }, entries).also(::keep)
	}

	private fun firstSaved(): Map<String, Instant> =
		jdbc.sql("select scene_id, min(created_at) as at from scene_version group by scene_id")
			.query { rs, _ -> rs.getString("scene_id") to rs.getTimestamp("at").toInstant() }
			.list()
			.toMap()

	private fun learnOf(content: JsonNode) = content.path("learn").asString("en")

	private fun sha256(text: String): String =
		MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
}
