#!/usr/bin/env bash
# The Firefox PWA job in Tests 474 spent 44 minutes downloading 50 MB.
# Bound acquisition only. Never interrupt or retry a running dpkg install.
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_ENVIRONMENT" == github-hosted && "$RUNNER_OS" == Linux ]]
target=$1
shift
packages=("$@")
install_options=(-y)
case "$target" in
  display) (( $# > 0 )) ;;
  firefox|chromium) (( $# == 0 )); install_options+=(--no-install-recommends) ;;
  *) exit 2 ;;
esac

# Playwright 1.63 probes apt-get -s and prints the actual missing and
# upgradable packages. Do not run the output as a shell command.
playwright_packages() {
  local plan status=0 count pattern='Missing system dependencies \(([0-9]+)\):'
  plan=$(./node_modules/.bin/playwright install-deps --dry-run "$target") || status=$?
  printf '%s\n' "$plan"
  packages=()
  if (( status == 0 )); then return 0; fi
  if (( status != 1 )) || [[ ! $plan =~ $pattern ]]; then
    echo 'Playwright could not determine the required packages.' >&2
    return 1
  fi
  count=${BASH_REMATCH[1]}
  mapfile -t packages < <(sed -nE 's/^  ([a-z0-9][a-z0-9.+:-]*)$/\1/p' <<< "$plan")
  if (( count == 0 || count != ${#packages[@]} )); then
    echo 'Unexpected Playwright dependency list. Refusing a partial package plan.' >&2
    return 1
  fi
}

config=$(mktemp "$RUNNER_TEMP/browser-apt.XXXXXXXX.conf")
sources="$config.list"
trap 'rm -f "$config" "$sources"' EXIT
export APT_CONFIG="$config"
options=(-c "$config" -o Acquire::Retries=1 -o Acquire::http::Timeout=15 -o Acquire::https::Timeout=15 -o Acquire::Languages=none)
fetch_browser_packages() {
  date -u '+%Y-%m-%dT%H:%M:%SZ  package index'
  sudo timeout -k 5s 60s apt-get "${options[@]}" -o APT::Update::Error-Mode=any update || return 1
  if [[ "$target" != display ]]; then playwright_packages || return 1; fi
  if (( ${#packages[@]} )); then
    date -u '+%Y-%m-%dT%H:%M:%SZ  download'
    sudo timeout -k 5s 150s apt-get "${options[@]}" install --download-only "${install_options[@]}" "${packages[@]}" || return 1
  fi
}
if ! fetch_browser_packages; then
  echo 'Runner mirror download incomplete. Using the Ubuntu archive for this installation.'
  source /etc/os-release
  [[ "$ID" == ubuntu && "$VERSION_CODENAME" == noble && "$(dpkg --print-architecture)" == amd64 ]]
  cat > "$sources" <<'SOURCES'
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble main universe
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble-updates main universe
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://security.ubuntu.com/ubuntu noble-security main universe
SOURCES
  cat > "$config" <<CONFIG
Dir::Etc::sourcelist "$sources";
Dir::Etc::sourceparts "-";
APT::Get::List-Cleanup "false";
CONFIG
  fetch_browser_packages
fi
if (( ${#packages[@]} )); then
  date -u '+%Y-%m-%dT%H:%M:%SZ  install'
  sudo apt-get "${options[@]}" install --no-download "${install_options[@]}" "${packages[@]}"
fi
if [[ "$target" != display ]]; then
  ./node_modules/.bin/playwright install-deps --dry-run "$target"
fi
date -u '+%Y-%m-%dT%H:%M:%SZ  packages ready'
