#!/usr/bin/env bash
# Compares what vault_shim.c and Bun.secrets ask of libsecret, with a stand-in for the library that keeps its one secret in
# a file. Start it with scripts/offline. Neither a keyring nor D-Bus is involved. ORACLE_SCRATCH is a directory for it all. Afterwards
# `LD_LIBRARY_PATH=$ORACLE_SCRATCH/vault/lib SECRET_LOG=$ORACLE_SCRATCH/vault/blood.log scripts/pkg test ai_auth -k "stand-in"`
# makes the calls from Blood.
set -euo pipefail
"${OMB_OFFLINE:-scripts/offline}" --check
here=$(cd "$(dirname "$0")" && pwd)
S=${ORACLE_SCRATCH:?}/vault
rm -rf "$S"
mkdir -p "$S/home" "$S/lib" "$S/none"
glib=$(ldconfig -p | awk '/libglib-2.0.so.0/ { print $NF; exit }')
clang -shared -fPIC -o "$S/lib/libsecret-1.so.0" "$here/fake_libsecret.c" "$glib"
clang -Wall -Wextra -Werror -std=gnu11 -o "$S/calls" "$here/vault_calls.c" "$here/../vault_shim.c"

run() { # <name> <directory of the library> <command..>
	local name=$1 lib=$2
	shift 2
	for value in - test-secret - "é/+=" - refuse - quiet - broken -; do
		args=("$value")
		[ "$value" != - ] || args=()
		env -i PATH="$PATH" OMB_OFFLINE="$OMB_OFFLINE" HOME="$S/home" ORACLE_SCRATCH="$S" SECRET_LOG="$S/$name.log" LD_LIBRARY_PATH="$lib" "$@" ${args[@]+"${args[@]}"} >>"$S/$name.out"
	done
}
run bun "$S/lib" bun "$here/vault_calls.ts"
run omb "$S/lib" "$S/calls"
diff "$S/bun.log" "$S/omb.log"
diff "$S/bun.out" "$S/omb.out"
# Without the library. Skipped where the real one is installed, which must not be asked.
if ! ldconfig -p | grep -q libsecret-1.so.0; then
	run bun-none "$S/none" bun "$here/vault_calls.ts"
	run omb-none "$S/none" "$S/calls"
	diff "$S/bun-none.out" "$S/omb-none.out"
fi
echo "vault: $(wc -l <"$S/omb.log") calls equal"
cat "$S/omb.out"
