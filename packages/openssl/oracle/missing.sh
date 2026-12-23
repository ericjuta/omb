#!/usr/bin/env bash
# Checks that a system without a usable OpenSSL 3 gets a reason and no crash. A broken `libssl.so.3` that the loader finds
# first stands for a missing one.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat >"$work/main.c" <<'C'
#include <stdint.h>
#include <stdio.h>
int32_t omb_openssl_load(uint8_t *out, size_t room);
int main(void) {
	uint8_t why[300];
	int n = omb_openssl_load(why, sizeof why);
	printf("%.*s\n", n, why);
	return n == 0;
}
C
${CC:-cc} -std=gnu11 -o "$work/main" "$work/main.c" shim.c
if "$work/main" >/dev/null; then echo "this system has no OpenSSL 3 to begin with" >&2; exit 1; fi
mkdir "$work/broken" "$work/empty"
echo "not a library" >"$work/broken/libssl.so.3"
echo 'int nothing;' | ${CC:-cc} -shared -fPIC -x c -Wl,-soname,libssl.so.3 -o "$work/empty/libssl.so.3" -
LD_LIBRARY_PATH=$work/broken "$work/main"
LD_LIBRARY_PATH=$work/empty "$work/main"
