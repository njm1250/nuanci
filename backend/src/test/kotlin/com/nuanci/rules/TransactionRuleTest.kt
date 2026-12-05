package com.nuanci.rules

import com.nuanci.ai.llm.LlmGateway
import com.nuanci.ai.llm.LlmProvider
import com.nuanci.scene.ContentStore
import com.tngtech.archunit.core.domain.JavaMethod
import com.tngtech.archunit.core.importer.ClassFileImporter
import com.tngtech.archunit.core.importer.ImportOption
import com.tngtech.archunit.lang.ArchCondition
import com.tngtech.archunit.lang.ConditionEvents
import com.tngtech.archunit.lang.SimpleConditionEvent
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods
import org.junit.jupiter.api.Test
import org.springframework.transaction.annotation.Transactional

// 트랜잭션 안에서 바깥 서비스(S3 저장소, LLM)를 부르지 않는다. 부르는 동안 DB 커넥션과 잡은 행 잠금이 같이 묶이고,
// 바깥 호출이 실패해 롤백되면 메모리에 남긴 상태와 DB가 어긋난다. 장면 발행(ContentPublisher)에서 실제로 둘 다 겪었다
class TransactionRuleTest {
	private val classes = ClassFileImporter().withImportOption(ImportOption.DoNotIncludeTests()).importPackages("com.nuanci")
	private val outside = listOf(ContentStore::class.java, LlmGateway::class.java, LlmProvider::class.java)

	private val noOutsideCall = object : ArchCondition<JavaMethod>("S3 저장소나 LLM을 직접 부르지 않는다") {
		override fun check(method: JavaMethod, events: ConditionEvents) {
			method.methodCallsFromSelf.filter { call -> outside.any { call.targetOwner.isAssignableTo(it) } }.forEach { call ->
				events.add(SimpleConditionEvent.violated(method, "${method.fullName}가 트랜잭션 안에서 ${call.target.fullName}를 부른다 ${call.sourceCodeLocation}"))
			}
		}
	}

	@Test
	fun `트랜잭션 메서드는 S3 저장소와 LLM을 부르지 않는다`() {
		methods().that().areAnnotatedWith(Transactional::class.java)
			.or().areDeclaredInClassesThat().areAnnotatedWith(Transactional::class.java)
			.should(noOutsideCall)
			.because(
				"바깥 호출은 트랜잭션 밖으로 빼고, DB 작업은 그 앞뒤의 짧은 트랜잭션(TransactionTemplate)으로 나눈다. " +
					"예: ContentPublisher는 작업 선점 → 목차 준비(짧은 트랜잭션) → 업로드(트랜잭션 밖) → 완료 기록으로 나눴다",
			)
			.allowEmptyShould(true)
			.check(classes)
	}
}
