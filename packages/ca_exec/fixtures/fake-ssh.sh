#!/bin/bash
# Stands for ssh in tests. It writes down each call in "calls", and then
# - says for -G that some hosts have a socket of the user's;
# - knows a running master only for those and once ours was started;
# - runs commands here, for some hosts in a broken way.
here=__HERE__
echo "$*" >> "$here/calls"
last="${!#}"
n=$(( $# - 1 ))
host="${!n}"
case " $* " in
	*" -G "*)
		case "$last" in
			cfg-host|idle-host) echo "controlpath /run/user-master.sock" ;;
			none-host) echo "controlpath none" ;;
		esac
		echo "batchmode no"
		exit 0 ;;
	*" -O check "*)
		case " $* " in *ControlPath=*) [ -e "$here/master-$last" ] || exit 255 ;; esac
		[ "$last" = idle-host ] && exit 255
		exit 0 ;;
	*" -O stop "*) rm -f "$here/master-$last"; exit 0 ;;
	*" -M "*)
		[ "$last" = shut-host ] && { echo "Permission denied (keyboard-interactive)." >&2; exit 255; }
		: > "$here/master-$last"
		exit 0 ;;
esac
export HOME="$here/home"
case "$host" in
	win-host)
		case "$last" in echo*) echo "PI_HOST_PROBE=\$OSTYPE|\$SHELL|\$BASH_VERSION"; exit 0 ;; "bash -lc"*) exit 1 ;; "sh -lc"*) echo PI_SH_OK; exit 0 ;; esac ;;
	mute-host) case "$last" in echo*) exit 1 ;; esac ;;
	deaf-host) case "$last" in echo*) echo "PI_HOST_PROBE=linux-gnu|/usr/bin/fish|"; exit 0 ;; esac; exit 1 ;;
	loud-host) case "$last" in "sh -s") exec head -c 1048577 /dev/zero ;; "sh -c"*) printf 'file\0unterminated'; exit 0 ;; esac ;;
	odd-host) case "$last" in "sh -s") cat > /dev/null; printf 'file\0unterminated'; exit 0 ;; esac ;;
	gone-host) case "$last" in "sh -s") cat > /dev/null; echo "SSH transport disconnected" >&2; exit 255 ;; esac ;;
	slow-host) case "$last" in "sh -s"|"sh -c"*) exec sleep 30 ;; esac ;;
esac
exec bash -c "$last"
