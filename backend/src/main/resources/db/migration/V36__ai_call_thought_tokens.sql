-- 모델이 답을 쓰기 전에 생각하는 데 쓴 토큰. 출력 단가로 청구되는데 output_tokens에는 들어가지 않아 비용을 적게 셌다
alter table ai_call add column thought_tokens int not null default 0;
