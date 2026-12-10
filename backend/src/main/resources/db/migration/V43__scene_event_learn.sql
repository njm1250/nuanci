-- 이벤트가 어느 판에서 왔는지. ko는 영어 화면으로 한국어를 배우는 외국인용 판이다.
-- 비어 있으면 한국어 화면으로 영어를 배우는 원래 판이라, 지금까지의 기록은 그대로 원래 판으로 읽힌다
alter table scene_event add column learn text check (learn in ('en', 'ko'));
