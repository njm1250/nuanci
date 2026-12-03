-- 지표 보드를 탭으로 나눈다: main(기본 지표), experiment(A/B 실험), segment(유입 경로·기기별).
-- 지금까지 저장한 차트는 모두 main에 둔다. 콘솔에서 새로 저장하는 차트도 main에 들어간다
alter table admin_chart add column board varchar(20) not null default 'main' check (board in ('main', 'experiment', 'segment'));

-- 다음 버튼 예고 실험. 방문자 id 첫 글자(16진수)가 짝수면 A(예고 보임), 홀수면 B("다음 장면"만).
-- 두 버튼 글꼴을 맞추고 클릭 위치(choice_id: button_teaser·button_plain·card)와 버튼 노출(wrap_viewed의 next)을 남기기 시작한 2026-12-03부터 센다.
-- 버튼 효과는 하단 다음 버튼까지 간 사람 중 버튼을 누른 사람으로 본다. 두 묶음이 똑같이 보는 다음 장면 카드 클릭은 따로 센다
insert into admin_chart (title, description, sql, kind, x_col, y_col, split_col, width, board, sort_order) values
('예고 실험: 작은 묶음의 사람 수', '하단 다음 버튼까지 간 사람 · 묶음마다 약 170명이면 15%p 차이를 가를 수 있다(이어 간 비율 40% 가정)',
 $q$select least(count(distinct visitor_id) filter (where strpos('13579bdf', lower(left(visitor_id::text, 1))) = 0),
             count(distinct visitor_id) filter (where strpos('13579bdf', lower(left(visitor_id::text, 1))) > 0)) as "작은 묶음",
  '목표 묶음마다 170명' as "기준"
from metrics.event where "day" >= greatest({{since}}, date '2026-12-03') and type = 'wrap_viewed' and choice_id = 'next'$q$,
 'number', null, '작은 묶음', null, 1, 'experiment', 10),
('예고 실험: 진행 일수', '2026-12-03 시작 · 한국 날짜',
 $q$select ((now() at time zone 'Asia/Seoul')::date - date '2026-12-03' + 1) as "진행 일수", '12/03부터' as "기준"$q$,
 'number', null, '진행 일수', null, 1, 'experiment', 20),
('예고 실험: 버튼 클릭률 차이와 판정', '사람 수 · 두 비율 차이의 z 검정. |z| 1.96 이상이면 95% 기준으로 차이가 있다. 묶음마다 30명 전에는 판정하지 않는다',
 $q$with p as (
  select visitor_id, strpos('13579bdf', lower(left(visitor_id::text, 1))) = 0 as is_a,
    bool_or(type = 'wrap_viewed' and choice_id = 'next') reached,
    bool_or(type = 'next_clicked' and choice_id like 'button%') button
  from metrics.event where "day" >= greatest({{since}}, date '2026-12-03') and type in ('wrap_viewed', 'next_clicked')
  group by 1, 2
), g as (
  select count(*) filter (where is_a and reached)::numeric na, count(*) filter (where is_a and reached and button)::numeric ka,
    count(*) filter (where not is_a and reached)::numeric nb, count(*) filter (where not is_a and reached and button)::numeric kb
  from p
), z as (
  select *, (ka / nullif(na, 0) - kb / nullif(nb, 0))
    / nullif(sqrt(((ka + kb) / nullif(na + nb, 0)) * (1 - (ka + kb) / nullif(na + nb, 0)) * (1 / nullif(na, 0) + 1 / nullif(nb, 0))), 0) z
  from g
)
select na::int as "A 사람", nb::int as "B 사람",
  round(100 * ka / nullif(na, 0), 1) as "A 클릭률(%)", round(100 * kb / nullif(nb, 0), 1) as "B 클릭률(%)",
  round(100 * (ka / nullif(na, 0) - kb / nullif(nb, 0)), 1) as "차이(%p)", round(z, 2) as "z",
  case when least(na, nb) < 30 then '표본 부족: 묶음마다 30명까지 기다림'
       when abs(z) >= 1.96 then case when z > 0 then 'A(예고)가 높다 (95% 기준)' else 'B(예고 없음)가 높다 (95% 기준)' end
       else '아직 차이를 가를 수 없음' end as "판정"
from z$q$,
 'table', null, null, null, 4, 'experiment', 30),
('예고 실험: 묶음별 결과', '사람 수 · 하단 다음 버튼까지 간 사람 기준. 이어 간 비율은 버튼과 카드 클릭을 합친 것',
 $q$with p as (
  select visitor_id, case when strpos('13579bdf', lower(left(visitor_id::text, 1))) > 0 then 'B 예고 없음' else 'A 예고 보임' end grp,
    bool_or(type = 'wrap_viewed' and choice_id = 'next') reached,
    bool_or(type = 'next_clicked' and choice_id like 'button%') button,
    bool_or(type = 'next_clicked' and choice_id = 'card') card,
    bool_or(type = 'next_clicked' and choice_id is not null) went
  from metrics.event where "day" >= greatest({{since}}, date '2026-12-03') and type in ('wrap_viewed', 'next_clicked')
  group by 1, 2
)
select grp as "묶음", count(*) filter (where reached) as "버튼까지 간 사람",
  count(*) filter (where reached and button) as "버튼 누른 사람",
  round(100.0 * count(*) filter (where reached and button) / nullif(count(*) filter (where reached), 0), 1) as "버튼 클릭률(%)",
  count(*) filter (where reached and card) as "카드 누른 사람",
  count(*) filter (where reached and went) as "다음 장면으로 간 사람",
  round(100.0 * count(*) filter (where reached and went) / nullif(count(*) filter (where reached), 0), 1) as "이어 간 비율(%)"
from p group by 1 order by 1$q$,
 'table', null, null, null, 4, 'experiment', 40),
('예고 실험: 날짜별 버튼까지 간 사람', '사람 수 · 묶음마다 비슷하게 쌓이는지 본다',
 $q$with d as (select generate_series(greatest({{since}}, date '2026-12-03'), (now() at time zone 'Asia/Seoul')::date, interval '1 day')::date as day),
r as (
  select "day", visitor_id, case when strpos('13579bdf', lower(left(visitor_id::text, 1))) > 0 then 'B 예고 없음' else 'A 예고 보임' end grp
  from metrics.event where type = 'wrap_viewed' and choice_id = 'next' group by 1, 2, 3
)
select to_char(d.day, 'YYYY-MM-DD') as "날짜", g.grp as "묶음", count(r.visitor_id) as "사람"
from d cross join (values ('A 예고 보임'), ('B 예고 없음')) g(grp)
left join r on r.day = d.day and r.grp = g.grp
group by 1, 2 order by 1, 2$q$,
 'bar', '날짜', '사람', '묶음', 4, 'experiment', 50);

-- 유입 경로·기기별 주요 지표. 사람 한 명을 한 줄로 묶어(기간 안의 날들을 합쳐) 비율을 낸다
insert into admin_chart (title, description, sql, kind, x_col, y_col, split_col, width, board, sort_order) values
('유입 경로별 주요 지표', '사람 수 기준 비율 · 다른 날 다시 옴은 기간 안에 이틀 이상 온 사람',
 $q$with p as (
  select visitor_id, max(channel) ch, bool_or(touched) touched, bool_or(picked) picked, bool_or(picked_q2) picked_q2,
    bool_or(completed) completed, bool_or(clicked_next) nxt, count(*) days
  from metrics.visitor_day where "day" >= {{since}} group by 1
)
select ch as "경로", count(*) as "방문자",
  round(100.0 * count(*) filter (where touched) / count(*), 1) as "화면을 건드림(%)",
  round(100.0 * count(*) filter (where picked) / count(*), 1) as "질문 1 답(%)",
  round(100.0 * count(*) filter (where completed) / count(*), 1) as "장면 끝냄(%)",
  round(100.0 * count(*) filter (where nxt) / count(*), 1) as "다음 장면 누름(%)",
  round(100.0 * count(*) filter (where days >= 2) / count(*), 1) as "다른 날 다시 옴(%)"
from p group by 1 order by 2 desc$q$,
 'table', null, null, null, 4, 'segment', 10),
('유입 경로별 장면을 끝낸 비율', '방문자 중 장면을 하나라도 끝낸 사람의 비율 · 방문자 5명 이상인 경로만',
 $q$with p as (select visitor_id, max(channel) ch, bool_or(completed) completed from metrics.visitor_day where "day" >= {{since}} group by 1)
select ch || ' (' || count(*) || '명)' as "경로", round(100.0 * count(*) filter (where completed) / count(*), 1) as "장면 끝냄 %"
from p group by ch having count(*) >= 5 order by 2 desc$q$,
 'hbar', '경로', '장면 끝냄 %', null, 2, 'segment', 20),
('유입 경로별 질문 1에 답한 비율', '방문자 중 보기를 하나라도 고른 사람의 비율 · 방문자 5명 이상인 경로만',
 $q$with p as (select visitor_id, max(channel) ch, bool_or(picked) picked from metrics.visitor_day where "day" >= {{since}} group by 1)
select ch || ' (' || count(*) || '명)' as "경로", round(100.0 * count(*) filter (where picked) / count(*), 1) as "질문 1 답 %"
from p group by ch having count(*) >= 5 order by 2 desc$q$,
 'hbar', '경로', '질문 1 답 %', null, 2, 'segment', 30),
('기기별 주요 지표', '사람 수 기준 비율',
 $q$with p as (
  select visitor_id, max(device) dev, max(os) os, bool_or(picked) picked, bool_or(completed) completed, bool_or(clicked_next) nxt, count(*) days
  from metrics.visitor_day where "day" >= {{since}} group by 1
)
select dev as "기기", os as "OS", count(*) as "방문자",
  round(100.0 * count(*) filter (where picked) / count(*), 1) as "질문 1 답(%)",
  round(100.0 * count(*) filter (where completed) / count(*), 1) as "장면 끝냄(%)",
  round(100.0 * count(*) filter (where nxt) / count(*), 1) as "다음 장면 누름(%)",
  round(100.0 * count(*) filter (where days >= 2) / count(*), 1) as "다른 날 다시 옴(%)"
from p group by 1, 2 order by 3 desc$q$,
 'table', null, null, null, 4, 'segment', 40),
('첫 방문과 다시 온 날', '하루 단위 · 그날이 그 사람의 첫날인지로 나눈다',
 $q$select case when is_new then '첫 방문' else '다시 온 날' end as "구분", count(*) as "방문",
  round(100.0 * count(*) filter (where picked) / count(*), 1) as "질문 1 답(%)",
  round(100.0 * count(*) filter (where completed) / count(*), 1) as "장면 끝냄(%)",
  round(avg(scenes_completed), 2) as "끝낸 장면 수(평균)"
from metrics.visitor_day where "day" >= {{since}} group by 1 order by 1 desc$q$,
 'table', null, null, null, 4, 'segment', 50);
