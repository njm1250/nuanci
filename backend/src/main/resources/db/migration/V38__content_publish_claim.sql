-- 발행 작업을 잡은 서버가 이 시각까지 끝낸다. 잡은 채 서버가 죽으면 시각이 지난 뒤 다른 서버가 이어서 한다
alter table content_publish_job add column claimed_until timestamptz;
