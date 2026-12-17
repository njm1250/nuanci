-- 뉘앙시 라이브: QR로 같은 방에 들어와 한마디가 어떻게 들렸는지 각자 고르고, 진행자가 마감하면 다 같이 결과를 본다.
-- 주제 글은 공개 저장소에 두지 않고 이 표에만 둔다. 방을 만들 때 켜 둔 주제를 방에 복사해서, 진행 중에 주제를 고쳐도 열린 방은 그대로다
create table live_topic (
    id         varchar(40) primary key,
    content    json        not null,
    active     boolean     not null default false,
    updated_at timestamptz not null default now()
);

-- 방 상태는 WAITING → OPEN → CLOSED 순서로만 바뀐다. 결과는 마감할 때 한 번 써 두고 바꾸지 않는다.
-- 참가자 수는 여기에 세지 않는다. 세면 들어올 때마다 방 행을 고쳐야 해서 모두가 이 행 앞에 줄을 선다
create table live_room (
    code          varchar(6)  primary key,
    host_key_hash varchar(64) not null,
    topic_id      varchar(40) not null,
    topic         json        not null,
    state         varchar(10) not null check (state in ('WAITING', 'OPEN', 'CLOSED')),
    result        json,
    created_at    timestamptz not null default now(),
    opened_at     timestamptz,
    closed_at     timestamptz
);

-- 한 사람의 답은 이 행 하나다. 기본 키가 "두 번 세지 않는다"를 지키고, seq가 "늦게 온 옛 답이 새 답을 덮지 않는다"를 지킨다
create table live_participant (
    room_code       varchar(6)  not null references live_room (code) on delete cascade,
    participant_key uuid        not null,
    choice_id       varchar(40),
    seq             int         not null default 0,
    joined_at       timestamptz not null default now(),
    answered_at     timestamptz,
    primary key (room_code, participant_key)
);

create index live_room_created_at on live_room (created_at);
