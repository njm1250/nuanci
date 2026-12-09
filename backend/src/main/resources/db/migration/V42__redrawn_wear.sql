-- 도트 주인공에 맞게 꾸미기 아이템을 다시 그리면서 옛 아이템을 같은 보상 자리(같은 장면 수·같은 묶음)의 새 아이템으로 옮긴다.
-- 새 아이템은 색을 고르지 않아 색을 지운다. 비니·꽃 핀은 옮길 자리가 없어 쓰던 목록에서만 뺀다(받은 기록은 남는다)
update reward_grant set color = null, reward_id = case reward_id
	when 'cap' then 'ribbon'
	when 'glasses' then 'heart-glasses'
	when 'headphones' then 'earmuffs'
	when 'scarf' then 'chick-nest'
	when 'cat-ears' then 'bear-beanie'
	when 'crown' then 'reindeer'
	when 'sunglasses' then 'sheep-towel'
	when 'bowtie' then 'pearl-pins'
	when 'badge' then 'cup-noodle'
end
where reward_id in ('cap', 'glasses', 'headphones', 'scarf', 'cat-ears', 'crown', 'sunglasses', 'bowtie', 'badge');

update app_user set wear = (
	select string_agg(case w
		when 'cap' then 'ribbon'
		when 'glasses' then 'heart-glasses'
		when 'headphones' then 'earmuffs'
		when 'scarf' then 'chick-nest'
		when 'cat-ears' then 'bear-beanie'
		when 'crown' then 'reindeer'
		when 'sunglasses' then 'sheep-towel'
		when 'bowtie' then 'pearl-pins'
		when 'badge' then 'cup-noodle'
		else w end, ',' order by n)
	from unnest(string_to_array(wear, ',')) with ordinality as t(w, n)
	where w not in ('beanie', 'flower')
)
where wear is not null and wear <> '';
