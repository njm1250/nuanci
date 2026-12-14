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

// @Transactional 메서드가 S3 저장소나 LLM을 직접 호출하면 빌드를 실패시키는 규칙.
// 트랜잭션 안에서 외부 호출을 기다리면 그동안 DB 커넥션과 행 잠금이 묶이고, 롤백해도 이미 저장소에 쓴 내용은 되돌릴 수 없어 DB·메모리·저장소가 어긋난다.
// 메서드가 직접 부르는 호출만 검사한다. 다른 메서드를 거친 간접 호출은 잡지 않는다
class TransactionRuleTest {
	private val classes = ClassFileImporter().withImportOption(ImportOption.DoNotIncludeTests()).importPackages("com.nuanci")
	private val outside = listOf(ContentStore::class.java, LlmGateway::class.java, LlmProvider::class.java)

	private val noOutsideCall = object : ArchCondition<JavaMethod>("S3 저장소와 LLM을 직접 호출하지 않는다") {
		override fun check(method: JavaMethod, events: ConditionEvents) {
			method.methodCallsFromSelf.filter { call -> outside.any { call.targetOwner.isAssignableTo(it) } }.forEach { call ->
				events.add(SimpleConditionEvent.violated(method, "${call.sourceCodeLocation} 트랜잭션 안에서 ${call.target.fullName} 호출 (${method.fullName})"))
			}
		}
	}

	@Test
	fun `트랜잭션 메서드는 S3 저장소와 LLM을 직접 호출하지 않는다`() {
		methods().that().areAnnotatedWith(Transactional::class.java)
			.or().areDeclaredInClassesThat().areAnnotatedWith(Transactional::class.java)
			.should(noOutsideCall)
			.because(
				"외부 호출은 트랜잭션 밖으로 옮기고, 앞뒤의 DB 작업만 TransactionTemplate으로 짧게 묶는다. " +
					"예: ContentPublisher는 작업 선점, 목차 준비, 저장소 업로드(트랜잭션 밖), 완료 기록 순으로 나뉘어 있다",
			)
			.allowEmptyShould(true)
			.check(classes)
	}
}
