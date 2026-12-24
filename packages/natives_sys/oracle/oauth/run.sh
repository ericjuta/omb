#!/bin/sh
# Runs the oracle in a scratch home with a clean environment: scripts/offline run.sh ORACLE SCRATCH ARGUMENTS...
# SCRATCH is made if it is not there. The desktop's programs are stand-ins that look at the scratch files only.
set -eu
"${OMB_OFFLINE:-scripts/offline}" --check
oracle=$1 scratch=$2
shift 2
mkdir -p "$scratch/bin" "$scratch/c" "$scratch/d" "$scratch/tmp"
scratch=$(cd "$scratch" && pwd -P)
: >"$scratch/.oracle-scratch"
cat >"$scratch/bin/xdg-mime" <<'EOF'
#!/bin/sh
# xdg-mime query default TYPE
[ "$1 $2" = 'query default' ] || exit 1
list=$XDG_CONFIG_HOME/kde-mimeapps.list
found=
[ ! -f "$list" ] || found=$(awk -v type="$3" '
	/^\[/ { on = ($0 == "[Default Applications]") }
	on && index($0, type "=") == 1 { print substr($0, length(type) + 2); exit }' "$list")
found=${found%%;*}
echo "${found:-inherited.desktop}"
EOF
printf '#!/bin/sh\nexit 0\n' >"$scratch/bin/update-desktop-database"
chmod +x "$scratch/bin/xdg-mime" "$scratch/bin/update-desktop-database"
exec env -i PATH="$scratch/bin:/usr/bin:/bin" OMB_OFFLINE="$OMB_OFFLINE" HOME="$scratch" TMPDIR="$scratch/tmp" DISPLAY=:scratch XDG_CURRENT_DESKTOP=KDE \
	XDG_CONFIG_HOME="$scratch/c" XDG_DATA_HOME="$scratch/d" XDG_STATE_HOME="$scratch/s" XDG_CACHE_HOME="$scratch/h" "$oracle" "$@"
