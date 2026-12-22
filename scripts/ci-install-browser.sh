#!/usr/bin/env bash
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted ]]; then
  echo 'Browser setup requires a GitHub-hosted runner' >&2
  exit 1
fi
case "${1:-}" in
  firefox|chromium|webkit) browser=$1 ;;
  *) echo 'Expected a Playwright browser name' >&2; exit 2 ;;
esac

# Retry installation only. No application, test, probe or inventory step
# is inside the loop. Preserve each log and the original process status.
mkdir -p out/ci
deps=(--with-deps)
if [[ "$RUNNER_OS" == Linux ]]; then
  bash scripts/prepare-browser-packages.sh "$browser" 2>&1 | tee out/ci/browser-install-packages.log
  deps=()
fi
summary=out/ci/browser-install.tsv
printf 'browser\tattempt\tstarted_utc\texit_code\tlog_exit_code\n' > "$summary"
for attempt in 1 2 3; do
  started=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
  if npx playwright install "${deps[@]}" "$browser" 2>&1 | tee "out/ci/browser-install-$attempt.log"; then
    printf '%s\t%s\t%s\t0\t0\n' "$browser" "$attempt" "$started" >> "$summary"
    exit 0
  else
    status=("${PIPESTATUS[@]}")
    printf '%s\t%s\t%s\t%s\t%s\n' "$browser" "$attempt" "$started" "${status[0]}" "${status[1]}" >> "$summary"
    if (( status[1] != 0 )); then exit "${status[1]}"; fi
    if (( status[0] >= 128 || attempt == 3 )); then exit "${status[0]}"; fi
  fi
  sleep $((5 * attempt))
done
