# 레포 루트에서 빌드한다: docker build -f backend/Dockerfile .
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY backend/ .
RUN ./gradlew bootJar --no-daemon

# JAR 안에 든 의존성 JAR를 lib/로 풀어 둔다. 중첩 JAR에서 클래스를 읽는 비용이 빠지고, 아래 클래스 아카이브도 이 구조에서만 쓸 수 있다
FROM eclipse-temurin:21-jre AS extract
COPY --from=build /src/build/libs/*.jar /tmp/app.jar
# 풀어 낸 파일의 시각을 고정한다. 아카이브는 JAR의 수정 시각까지 견주는데 Docker 빌드 캐시는 내용만 견줘서,
# 시각을 그대로 두면 내용이 같은 재빌드에서 옛 아카이브가 캐시로 남아 새 JAR와 어긋난다
RUN java -Djarmode=tools -jar /tmp/app.jar extract --destination /app && find /app -exec touch -d 2000-01-01T00:00:00Z {} +

FROM eclipse-temurin:21-jre AS app
WORKDIR /app
COPY --from=extract /app /app

# 서버를 한 번 띄워 읽은 클래스를 아카이브(app.jsa)에 담는다. 빈 등록을 빌드할 때 굳혀 두어(Spring AOT) Flyway를 설정으로 끌 수 없으므로, 이 단계 안에서만 쓰는 빈 Postgres를 띄운다.
# 아카이브는 만든 때와 같은 JVM, 같은 클래스 경로에서만 읽힌다. 그래서 JRE와 /app을 실행 이미지와 같은 자리에 그대로 가져온다
FROM postgres:17 AS archive
COPY --from=app /opt/java/openjdk /opt/java/openjdk
COPY --from=app /app /app
WORKDIR /app
RUN su postgres -c "initdb -D /tmp/pg >/dev/null && pg_ctl -D /tmp/pg -o '-c listen_addresses=localhost' -w start >/dev/null" \
	&& su postgres -c "psql -qc \"create role nuanci login superuser password 'nuanci'\" -c 'create role nuanci_query_reader' -c 'create database nuanci owner nuanci'" \
	&& /opt/java/openjdk/bin/java -XX:ArchiveClassesAtExit=app.jsa -Xmx384m -XX:+UseSerialGC \
		-Dspring.aot.enabled=true -Dspring.context.exit=onRefresh \
		-Dspring.datasource.url=jdbc:postgresql://localhost/nuanci -Dspring.datasource.username=nuanci -Dspring.datasource.password=nuanci \
		-jar app.jar \
	&& su postgres -c "pg_ctl -D /tmp/pg -m fast -w stop >/dev/null"

FROM app
COPY --from=archive /app/app.jsa app.jsa
EXPOSE 8080
# 아카이브가 안 맞으면 JVM은 경고만 남기고 아카이브 없이 뜬다
ENTRYPOINT ["java", "-XX:SharedArchiveFile=app.jsa", "-Dspring.aot.enabled=true", "-jar", "app.jar"]
