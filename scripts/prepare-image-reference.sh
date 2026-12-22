#!/usr/bin/env bash
# Prepare the 32-bit native image references on GitHub's Linux runners.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$RUNNER_ENVIRONMENT" = github-hosted && "$RUNNER_OS" = Linux ]]
case "$1" in
  jpeg-fixtures|native-jpeg) packages=(gcc-multilib); libs=() ;;
  native-png) packages=(gcc-multilib lib32z1-dev); libs=(-lz) ;;
  *) exit 2 ;;
esac
output="out/verification/$1"
mkdir -p "$output"
exec > >(tee "$output/toolchain.log") 2>&1
work=$(mktemp -d "$RUNNER_TEMP/image-compiler.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cat > "$work/width.c" <<'SOURCE'
#include <stdio.h>
#ifdef CHECK_ZLIB
#include <zlib.h>
#endif
int main(void) {
#ifdef CHECK_ZLIB
  puts(zlibVersion());
#endif
  printf("native pointer width: %zu bytes\n", sizeof(void *));
  return sizeof(void *) != 4;
}
SOURCE
flags=(-m32 -std=c11)
if [[ "$1" = native-png ]]; then flags+=(-DCHECK_ZLIB); fi
check_image_compiler() {
  gcc "${flags[@]}" "$work/width.c" -o "$work/width" "${libs[@]}" && "$work/width"
}
if check_image_compiler; then exit 0; fi
options=(-o Acquire::Retries=1 -o Acquire::https::Timeout=20 -o Acquire::http::Timeout=20 -o DPkg::Lock::Timeout=20)
for attempt in 1 2; do
  echo "Installing native image dependencies, attempt $attempt"
  if sudo timeout --kill-after=10s 75s apt-get "${options[@]}" update &&
     sudo timeout --kill-after=10s 100s apt-get "${options[@]}" install -y --no-install-recommends "${packages[@]}" &&
     check_image_compiler; then exit 0; fi
  if [[ "$attempt" != 2 ]]; then sleep 5; fi
done
exit 1
