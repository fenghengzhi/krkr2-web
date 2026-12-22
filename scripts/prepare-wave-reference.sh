#!/usr/bin/env bash
# Shared FFmpeg and ffprobe setup for the Wave reference, movie fixtures
# and the independent readback of converted game cutscenes.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$RUNNER_ENVIRONMENT" = github-hosted && "$RUNNER_OS" = Linux ]]
if ! command -v ffmpeg || ! command -v ffprobe; then
  options=(-o Acquire::Retries=1 -o Acquire::https::Timeout=15 -o Acquire::http::Timeout=15 -o Acquire::Languages=none)
  # Tests 462 stopped during the download of libcodec2. A slow transfer
  # can keep clearing the per-connection timeout. Bound just acquisition,
  # leaving dpkg outside the retry and the original six-minute step intact.
  fetch_reference_packages() {
    sudo timeout -k 5s 45s apt-get "${options[@]}" update &&
      sudo timeout -k 5s 95s apt-get "${options[@]}" install --download-only -y --no-install-recommends ffmpeg
  }
  if ! fetch_reference_packages; then
    echo "Runner mirror download incomplete. Retrying with the Ubuntu archive."
    source /etc/os-release
    [[ "$ID" = ubuntu && "$VERSION_CODENAME" = noble && "$(dpkg --print-architecture)" = amd64 ]]
    sources=$(mktemp "$RUNNER_TEMP/wave-ubuntu.XXXXXXXX.list")
    trap 'rm -f "$sources"' EXIT
    cat > "$sources" <<'SOURCES'
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble main universe
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble-updates main universe
deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://security.ubuntu.com/ubuntu noble-security main universe
SOURCES
    options+=(-o "Dir::Etc::sourcelist=$sources" -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=false)
    fetch_reference_packages
  fi
  sudo apt-get "${options[@]}" install --no-download -y --no-install-recommends ffmpeg
fi
ffmpeg -version
ffprobe -version
