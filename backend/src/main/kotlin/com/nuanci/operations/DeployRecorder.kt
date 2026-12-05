package com.nuanci.operations

import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.context.event.EventListener
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component

// 서버가 뜰 때마다 배포로 남긴다. 운영에서는 배포할 때만 다시 뜨므로, 지표 보드가 이 시각을 배포로 표시한다
@Component
class DeployRecorder(private val jdbc: JdbcClient) {
	@EventListener(ApplicationReadyEvent::class)
	fun record() {
		jdbc.sql("insert into ops_event (kind) values ('deploy')").update()
	}
}
