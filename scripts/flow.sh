#!/usr/bin/env bash
# 작업 하나를 브랜치 하나, 워크트리 하나, PR 하나, develop 커밋 하나로 다루는 스크립트
# 사용법:
#   scripts/flow.sh start <종류>/<이름>                 워크트리와 브랜치를 만든다 (hotfix/는 main에서, 나머지는 develop에서)
#   scripts/flow.sh pr --title "<제목>" --body-file <파일>   지금 브랜치를 올리고 PR을 연다 (gh pr create 인자를 그대로 넘긴다)
#   scripts/flow.sh merge [PR번호]                      스쿼시 머지하고 워크트리를 정리한다. hotfix면 main을 develop에 합친다
#   scripts/flow.sh done <브랜치>                       GitHub 화면에서 머지한 브랜치의 워크트리를 정리한다
#   scripts/flow.sh release "<제목>"                    develop을 main으로 빨리 감기해 배포한다
#   scripts/flow.sh sync                                main에만 있는 핫픽스를 develop에 합친다
#   scripts/flow.sh list                                워크트리 목록
set -euo pipefail

TYPES="feat fix perf refactor chore docs content design test ci hotfix"
MAIN_ROOT=$(git worktree list --porcelain | awk 'NR == 1 { print $2 }')
WT_ROOT="$(dirname "$MAIN_ROOT")/$(basename "$MAIN_ROOT")-wt"
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"

# git에 올리지 않는 로컬 파일. 워크트리에서도 원본 하나를 같이 보도록 링크한다
LOCAL_ONLY="AGENTS.md CLAUDE.md docs drafts .env.local .env.dev .env.production .vercel
frontend/.env.local frontend/public/voice scripts/voice/cast.json scripts/eval
.claude/skills .claude/settings.local.json"

die() { echo "$*" >&2; exit 1; }
g() { git -C "$MAIN_ROOT" "$@"; }

base_of() { [[ ${1%%/*} == hotfix ]] && echo main || echo develop; }

worktree_of() {
  g worktree list --porcelain | awk -v b="branch refs/heads/$1" '/^worktree / { w = substr($0, 10) } $0 == b { print w }'
}

link_local() {
  local dir=$1 path exclude
  # .gitignore의 'docs/'처럼 폴더만 가리키는 규칙은 링크를 거르지 못해, 링크 자리를 따로 제외한다(모든 워크트리가 같이 쓰는 파일)
  exclude="$(g rev-parse --git-common-dir)/info/exclude"
  for path in $LOCAL_ONLY; do
    [[ -e "$MAIN_ROOT/$path" && ! -e "$dir/$path" ]] || continue
    mkdir -p "$(dirname "$dir/$path")"
    ln -s "$MAIN_ROOT/$path" "$dir/$path"
    grep -qxF "/$path" "$exclude" 2>/dev/null || echo "/$path" >> "$exclude"
  done
}

# 메인 체크아웃(:3000 개발 서버가 보는 develop)을 원격 develop에 맞춘다. 다른 세션의 수정과 겹치면 건드리지 않는다
refresh_main_checkout() {
  [[ $(g branch --show-current) == develop ]] || return 0
  g merge --ff-only -q origin/develop 2>/dev/null \
    || echo "메인 체크아웃은 그대로 둡니다. 수정 중인 파일과 겹치면 정리한 뒤 git merge --ff-only origin/develop"
}

cleanup() {
  local branch=$1 dir
  dir=$(worktree_of "$branch")
  if [[ -n $dir ]]; then
    # 커밋하지 않은 수정이 남아 있으면 지우지 않는다
    g worktree remove "$dir" || { echo "$dir 에 커밋하지 않은 파일이 있어 남겨 둡니다" >&2; return; }
    echo "워크트리 삭제: $dir"
  fi
  # 스쿼시 머지라 git은 이 브랜치가 합쳐졌다고 보지 않는다. PR이 머지된 것을 확인한 뒤에만 부른다
  g branch -q -D "$branch" 2>/dev/null || true
  g push -q origin --delete "$branch" 2>/dev/null || true
  g worktree prune
}

start() {
  local branch=${1:?브랜치 이름이 필요합니다. 예: feat/free-line-retry}
  local type=${branch%%/*} slug=${branch#*/}
  [[ $branch == */* && " $TYPES " == *" $type "* ]] || die "종류는 다음 중 하나입니다: $TYPES"
  [[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || die "이름은 영어 소문자와 하이픈으로 씁니다. 예: free-line-retry"
  local base dir
  base=$(base_of "$branch")
  dir="$WT_ROOT/$type-$slug"
  g fetch -q origin
  g worktree add -q --no-track -b "$branch" "$dir" "origin/$base"
  link_local "$dir"
  echo "$dir ($branch, ${base}에서 시작)"
  echo "프론트를 띄울 때: cd $dir/frontend && npm ci && npm run dev -- -p 3001"
}

pr() {
  local branch
  branch=$(git branch --show-current)
  [[ $branch == */* ]] || die "작업 브랜치 안에서 실행합니다"
  git push -q -u origin "$branch"
  gh pr create --base "$(base_of "$branch")" --head "$branch" "$@"
}

merge() {
  local number=${1:-} info title base head state
  info=$(gh pr view ${number:+"$number"} --json number,title,baseRefName,headRefName,state \
    -q '[.number, .baseRefName, .headRefName, .state, .title] | @tsv')
  IFS=$'\t' read -r number base head state title <<<"$info"
  [[ $head == develop ]] && die "배포 PR은 버튼으로 머지하지 않습니다. scripts/flow.sh release \"<제목>\""
  [[ $state == OPEN ]] || die "#$number 는 열려 있지 않습니다 ($state)"
  gh pr merge "$number" --squash --subject "$title (#$number)" --body ""
  g fetch -q origin
  cleanup "$head"
  if [[ $base == main ]]; then sync; else refresh_main_checkout; fi
}

finish() {
  local branch=${1:?브랜치 이름이 필요합니다}
  [[ -n $(gh pr list --head "$branch" --state merged --json number -q '.[0].number') ]] \
    || die "$branch 의 PR이 아직 머지되지 않았습니다"
  g fetch -q origin
  cleanup "$branch"
  refresh_main_checkout
}

release() {
  local title=${1:?배포 PR 제목이 필요합니다. 중요한 작업 위주로 한 줄}
  g fetch -q origin
  g merge-base --is-ancestor origin/main origin/develop \
    || die "main에 develop에 없는 커밋이 있습니다. scripts/flow.sh sync 를 먼저 합니다"
  [[ $(g rev-list --count origin/main..origin/develop) -gt 0 ]] || die "배포할 작업이 없습니다"
  local number body
  body=$(mktemp)
  number=$(gh pr list --base main --head develop --state open --json number -q '.[0].number')
  if [[ -z $number ]]; then
    (cd "$MAIN_ROOT" && "$SCRIPTS/release-notes.sh") > "$body"
    gh pr create --base main --head develop --title "$title" --body-file "$body" >/dev/null
  else
    gh pr view "$number" --json body -q .body > "$body.old"
    (cd "$MAIN_ROOT" && "$SCRIPTS/release-notes.sh" "$body.old") > "$body"
    gh pr edit "$number" --title "$title" --body-file "$body" >/dev/null
  fi
  # 머지 커밋 없이 main을 develop과 같은 커밋으로 옮긴다. GitHub는 이 PR을 머지됨으로 닫고, CI가 배포한다
  g push -q origin "$(g rev-parse origin/develop):refs/heads/main"
  echo "main ← develop $(g rev-parse --short origin/develop): $title"
}

sync() {
  g fetch -q origin
  if g merge-base --is-ancestor origin/main origin/develop; then
    echo "develop에 main이 이미 다 들어 있습니다"
    return
  fi
  local dir="$WT_ROOT/.sync" hotfixes
  hotfixes=$(g log --format='- %s' origin/develop..origin/main)
  g worktree add -q --detach "$dir" origin/develop
  if ! git -C "$dir" merge --no-ff -q origin/main -m "chore: main의 핫픽스를 develop에 합치기" -m "$hotfixes"; then
    die "충돌이 났습니다. $dir 에서 풀고 git commit && git push origin HEAD:develop 후 git worktree remove $dir"
  fi
  git -C "$dir" push -q origin HEAD:develop
  g worktree remove "$dir"
  g fetch -q origin
  refresh_main_checkout
  echo "develop에 핫픽스를 합쳤습니다"
}

case "${1:-}" in
  start) start "${2:-}" ;;
  pr) shift; pr "$@" ;;
  merge) merge "${2:-}" ;;
  done) finish "${2:-}" ;;
  release) release "${2:-}" ;;
  sync) sync ;;
  list) g worktree list ;;
  *) sed -n '2,10p' "$0" >&2; exit 1 ;;
esac
