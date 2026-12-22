-- 라이브 마감의 "닫는 중" 표시. 마감이 방 행을 바꾸기 전에 여기에 먼저 커밋하고, 답은 이 표를 잠그지 않고 읽기만 한다.
-- 표시가 있으면 새 답은 방 행을 공유 잠금으로 잡지 않으므로, 답이 끊이지 않아도 마감의 방 행 변경은 표시 전에 들어온 답만 기다린다.
-- 순서 보장은 여전히 방 행 잠금이 한다. 이 표시는 마감 앞에 새 잠금이 끼어드는 것만 막는다
create table live_room_gate (
    room_code  varchar(6)  primary key references live_room (code) on delete cascade,
    closing_at timestamptz not null default now()
);
