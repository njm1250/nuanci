"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { sfx } from "@/features/scene/sfx";
import { advance, getRoom, type LiveRoom } from "./api";

// 방 상태를 1~1.5초마다 묻는다. 간격을 무작위로 둬서 한 방의 휴대폰들이 한꺼번에 묻지 않게 하고, 마감된 방은 더 묻지 않는다.
// 받은 상태는 앞선 것만 받아들인다(advance). accept는 시작·마감 응답처럼 다른 길로 받은 방 상태를 넣을 때 쓴다
export function useLiveRoom(code: string) {
  const [room, setRoom] = useState<LiveRoom | null>(null);
  const [missing, setMissing] = useState(false);
  const accept = useCallback((next: LiveRoom) => setRoom((prev) => advance(prev, next)), []);
  const closed = room?.state === "CLOSED";

  useEffect(() => {
    if (closed) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const got = await getRoom(code);
      if (!on) return;
      if (got === "missing") return setMissing(true);
      if (got) accept(got);
      if (got?.state !== "CLOSED") timer = setTimeout(tick, 1000 + Math.random() * 500);
    };
    void tick();
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [code, closed, accept]);

  return { room, missing, accept };
}

const noSubscribe = () => () => {};

// 브라우저에만 있는 값(localStorage, 주소)을 읽는다. 서버에서 그릴 때는 undefined라, 그 사이에는 틀만 보여 준다
export function useBrowserValue<T>(read: () => T): T | undefined {
  return useSyncExternalStore(noSubscribe, read, () => undefined);
}

// 결과가 열리는 순간 도장 소리를 한 번 낸다. 어느 보기든 같은 소리라 채점처럼 들리지 않는다. 처음부터 닫힌 방을 열면 내지 않는다
export function useResultSound(state: LiveRoom["state"] | undefined) {
  const seenOpen = useRef(false);
  useEffect(() => {
    if (state === "WAITING" || state === "OPEN") seenOpen.current = true;
    else if (state === "CLOSED" && seenOpen.current) {
      seenOpen.current = false;
      sfx.stamp();
    }
  }, [state]);
}
