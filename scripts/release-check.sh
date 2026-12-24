#!/usr/bin/env bash
# Reports every port whose main has a failed run, or whose latest version tag has no release.
# Keeps one issue in $GITHUB_REPOSITORY up to date. DRY_RUN=1 only prints the report.
set -euo pipefail

PORTS=(skipper skipper-python skipper-go skipper-dotnet skipper-php skipper-java skipper-ruby skipper-rust skipper-elixir skipper-swift)
TITLE='Release check: a port needs attention'

report=''
for port in "${PORTS[@]}"; do
  repo="get-skipper/$port"
  sha=$(gh api "repos/$repo/commits/main" --jq .sha)

  # "dynamic" runs are Dependabot's own updater jobs, not CI. Unfinished runs are caught next time.
  red=$(gh api "repos/$repo/actions/runs?head_sha=$sha&per_page=100" --jq '.workflow_runs[]
    | select(.event != "dynamic")
    | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "startup_failure")
    | "- `'"$port"'`: [\(.name)](\(.html_url)) is red on main"')
  [[ -z $red ]] || report+="$red"$'\n'

  # Latest vX.Y.Z only: old tags and Go's per-module tags (core/vX.Y.Z) have no release of their own.
  tag=$(gh api --paginate "repos/$repo/tags" --jq '.[].name' | { grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' || true; } | sort -V | tail -n 1)
  releases=$(gh api --paginate "repos/$repo/releases" --jq '.[] | select(.draft | not) | .tag_name')
  if [[ -n $tag ]] && ! grep -qxF "$tag" <<<"$releases"; then
    report+="- \`$port\`: tag \`$tag\` has no GitHub release"$'\n'
  fi
done

echo "${report:-All ports are green.}"
[[ -z ${DRY_RUN:-} ]] || exit 0

issue=$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --search "\"$TITLE\" in:title" --json number --jq '.[0].number // empty')
if [[ -z $report ]]; then
  [[ -z $issue ]] || gh issue close "$issue" --repo "$GITHUB_REPOSITORY" --comment 'All ports are green.'
elif [[ -n $issue ]]; then
  gh issue edit "$issue" --repo "$GITHUB_REPOSITORY" --body "$report"
else
  gh issue create --repo "$GITHUB_REPOSITORY" --title "$TITLE" --body "$report"
fi
