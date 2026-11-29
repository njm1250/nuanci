#!/usr/bin/env bash
# develop → main 배포 PR 본문에 넣을 작업 목록을 만든다. main에 아직 없는 develop 커밋을 종류별로 묶는다
# 사용법: scripts/release-notes.sh [지금 본문 파일]
#   본문 파일을 주면 표시 줄 사이만 새로 쓰고, 사람이 그 밖에 적은 내용은 그대로 둔다
set -euo pipefail

RANGE=${RANGE:-origin/main..origin/develop}
START='<!-- release-notes:start -->'
END='<!-- release-notes:end -->'

# develop의 첫 부모만 따라가면 작업 하나가 커밋 하나로 보인다. 핫픽스를 합친 머지 커밋은 빼고 본다
subjects=$(git log --first-parent --no-merges --reverse --format='%s' "$RANGE")

group() {
  local heading=$1 pattern=$2 lines
  lines=$(printf '%s\n' "$subjects" | grep -E "^($pattern)(\([^)]*\))?!?: " || true)
  [[ -z $lines ]] && return
  printf '\n### %s\n' "$heading"
  printf '%s\n' "$lines" | sed -E "s/^[a-z]+(\([^)]*\))?!?: /- /"
}

notes() {
  echo "$START"
  if [[ -z $subjects ]]; then
    printf '\n배포할 작업이 없습니다.\n'
  else
    printf '\n작업 %s개\n' "$(printf '%s\n' "$subjects" | wc -l | tr -d ' ')"
    group '새 기능' 'feat'
    group '고침' 'fix'
    group '성능' 'perf'
    group '장면·콘텐츠' 'content'
    group '디자인' 'design'
    group '정리' 'refactor|chore|docs|test|ci|build|style'
    local known='feat|fix|perf|content|design|refactor|chore|docs|test|ci|build|style'
    local rest
    rest=$(printf '%s\n' "$subjects" | grep -Ev "^($known)(\([^)]*\))?!?: " || true)
    [[ -n $rest ]] && printf '\n### 기타\n' && printf '%s\n' "$rest" | sed 's/^/- /'
  fi
  printf '\n<sub>develop에 작업이 머지될 때마다 이 목록을 다시 씁니다. 머지 버튼 대신 `scripts/flow.sh release "<제목>"`으로 배포합니다.</sub>\n'
  echo "$END"
}

current=${1:-}
if [[ -n $current && -s $current ]] && grep -qF "$START" "$current"; then
  generated=$(mktemp)
  notes > "$generated"
  awk -v s="$START" -v e="$END" -v f="$generated" '
    $0 == s { while ((getline line < f) > 0) print line; skip = 1; next }
    $0 == e { skip = 0; next }
    !skip { print }
  ' "$current"
  rm -f "$generated"
elif [[ -n $current && -s $current ]]; then
  cat "$current"
  echo
  notes
else
  notes
fi
