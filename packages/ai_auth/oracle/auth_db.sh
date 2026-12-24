#!/usr/bin/env bash
# Runs auth_db.ts with a home of its own: scripts/offline ORACLE_SCRATCH=.. OMP=.. auth_db.sh auth_db.ts <arguments>
# ORACLE_SCRATCH is a directory for that home, OMP the upstream checkout.
set -euo pipefail
"${OMB_OFFLINE:-scripts/offline}" --check
S=${ORACLE_SCRATCH:?}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$S/home"
script=$1
shift
exec env -i PATH="$PATH" HOME="$S/home" XDG_CONFIG_HOME="$S/home/c" XDG_DATA_HOME="$S/home/d" XDG_STATE_HOME="$S/home/s" XDG_CACHE_HOME="$S/home/h" \
	OMB_OFFLINE="$OMB_OFFLINE" ORACLE_SCRATCH="$S" OMP="${OMP:?}" bun "$here/$script" "$@"
