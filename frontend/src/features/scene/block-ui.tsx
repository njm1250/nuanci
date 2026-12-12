"use client";

import Link from "next/link";
import { markEntry } from "./track";

// 같은 줄에 놓이는 보기와 직접 입력 버튼. 긴 휴대폰에서만 여유 공간을 터치 영역에 더한다
export const ANSWER_FACE = "flex min-h-12 items-center gap-3 max-md:[@media(min-height:48rem)]:min-h-14 md:min-h-16 md:gap-4 md:px-4";

// 핑크 주 버튼(bg-cta)은 이 파일의 BlockButton·BlockLink로만 만든다(린트 nuanci/cta-in-block-ui)
export function BlockButton({
  children,
  onClick,
  primary = false,
  className = "",
  faceClassName = "",
  reading = false,
  label = false,
  type = "button",
  disabled,
  ...aria
}: {
  children: React.ReactNode;
  onClick?: () => void;
  primary?: boolean;
  className?: string;
  faceClassName?: string;
  // 둘을 나란히 두는 짧은 답 버튼처럼 포스터 글꼴이 과할 때 본문 글꼴로 쓴다
  reading?: boolean;
  // 대화 상자 안 '닫기'·'보내기'처럼 짧은 라벨 버튼. 라벨 글꼴 15px로 가운데 맞춤
  label?: boolean;
  type?: "button" | "submit";
  disabled?: boolean;
} & Pick<React.AriaAttributes, "aria-pressed" | "aria-expanded" | "aria-label">) {
  const font = label ? "text-center font-label text-ui" : primary && !reading ? "font-poster text-say" : "";
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`blk-btn ${primary ? "blk-btn-primary" : ""} block ${className}`} {...aria}>
      <span className={`blk block px-3 ${label ? "py-3" : "py-2.5"} ${primary ? "bg-cta text-cta-text" : "bg-card-raised text-ink"} ${font} ${faceClassName}`}>{children}</span>
    </button>
  );
}

export function EntryLink({ entry, onClick, ...props }: React.ComponentProps<typeof Link> & { entry?: "home" | "next" }) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        if (entry) markEntry(entry);
        onClick?.(e);
      }}
    />
  );
}

export function BlockLink({
  href,
  children,
  primary = false,
  className = "",
  entry,
  onClick,
  reading = false,
  pair = false,
}: {
  href: string;
  children: React.ReactNode;
  primary?: boolean;
  className?: string;
  // 문장처럼 읽어야 하는 긴 라벨이면 포스터 글꼴 대신 본문 글꼴을 쓴다
  reading?: boolean;
  // 주 버튼 바로 아래 짝으로 놓는 보조 버튼. 같은 포스터 글꼴을 한 단계 작게 써서 둘이 한 묶음으로 보이게 한다
  pair?: boolean;
  entry?: "home" | "next";
  onClick?: (e: React.MouseEvent) => void;
}) {
  return (
    <EntryLink href={href} entry={entry} onClick={onClick} className={`blk-btn ${primary ? "blk-btn-primary" : ""} block ${className}`}>
      <span className={`blk block px-3 py-3.5 text-center ${primary ? `bg-cta text-cta-text ${reading ? "text-body font-bold" : "font-poster text-say"}` : `bg-card-raised text-ink ${pair ? "font-poster text-title" : "font-label text-ui"}`}`}>{children}</span>
    </EntryLink>
  );
}

export function Panel({ children, className = "", dark = false }: { children: React.ReactNode; className?: string; dark?: boolean }) {
  return (
    <div className={`blk-frame ${className}`}>
      <div className={`blk h-full ${dark ? "bg-surface-strong text-fg" : "bg-card text-ink"}`}>{children}</div>
    </div>
  );
}

// 대화에서 누가 말했는지 붙이는 이름표. 딥 블루와 핑크는 화면에서 가장 강한 색이라 라벨에는 쓰지 않는다
export function SpeakerTag({ me = false, children }: { me?: boolean; children: React.ReactNode }) {
  return (
    <span className={`shrink-0 justify-self-start px-1.5 py-1 font-label text-ui leading-none ${me ? "bg-surface text-fg" : "bg-surface text-fg-muted"}`}>{children}</span>
  );
}

// 켜고 끄는 스위치의 몸통. 누르면 손잡이가 세 칸에 끊어 옆으로 옮겨 간다(도트 화면이라 미끄러지지 않고 칸칸이 움직인다).
// 버튼(role="switch", aria-checked)은 쓰는 곳이 감싸고, 이 칸은 모양만 맡는다. knob="white"는 머리줄처럼 어두운 면 위에서 쓴다
export function SwitchTrack({ on, knob = "ink" }: { on: boolean; knob?: "ink" | "white" }) {
  return (
    <span aria-hidden className={`flex h-6 w-11 shrink-0 items-center p-0.5 transition-colors duration-fast ${on ? "bg-pink" : "bg-fg/20"}`}>
      <span className={`switch-knob size-5 ${on ? "translate-x-5" : ""} ${knob === "white" ? "bg-white" : on ? "bg-ink" : "bg-fg"}`} />
    </span>
  );
}

// 눌러서 펼치는 칸. 높이를 0에서 내용만큼 짧게 열고 닫아, 아래 내용이 한 번에 툭 밀리지 않게 한다.
// 닫혀 있는 동안에는 inert로 초점과 화면 읽기에서 뺀다. as="span"은 문단(span 묶음) 안에서 쓸 때
export function Expand({ open, children, className = "", as: Tag = "div" }: { open: boolean; children: React.ReactNode; className?: string; as?: "div" | "span" }) {
  return (
    <Tag className={`grid transition-[grid-template-rows] duration-base ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"} ${className}`} inert={!open}>
      <Tag className="block min-h-0 overflow-hidden">{children}</Tag>
    </Tag>
  );
}
