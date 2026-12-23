#!/usr/bin/env bash
# Compares the declarations and numbers written out in `shim.c` with OpenSSL's own headers. Needs libssl-dev.
set -euo pipefail
cd "$(dirname "$0")/.."
${CC:-cc} -std=gnu11 -Wall -Wextra -Werror -DOMB_OPENSSL_HEADERS -fsyntax-only shim.c
echo "shim.c agrees with $(printf '#include <openssl/opensslv.h>\nOPENSSL_VERSION_TEXT\n' | ${CC:-cc} -E -P - | tail -1)"
