# What scripts/pkg and scripts/check-head share: the queue for large builds, the log of runs, and the end of what
# they started. Sourced by both; `bash scripts/host.sh guard` is the process that cleans up after them.

host_self=${BASH_SOURCE[0]}
host_lock=${OMB_BUILD_LOCK:-/tmp/omb-build-$(id -u).lock}
host_log=${OMB_RUN_LOG:-${XDG_CACHE_HOME:-$HOME/.cache}/omb/runs.tsv}

host_macos=false
host_sha=(sha256sum)
host_flock=(flock)
case $OSTYPE in
	darwin*)
		host_macos=true
		host_sha=(shasum -a 256)
		# macOS has flock(2) but no flock command. The open descriptor in the parent keeps the lock.
		host_flock=(/usr/bin/python3 -c 'import fcntl, sys
fcntl.flock(int(sys.argv[-1]), fcntl.LOCK_SH if sys.argv[1] == "-s" else fcntl.LOCK_EX)')
		;;
esac

host_now() { date +%s; }

# host_cache: where Blood keeps compiled objects and the stores of all workspaces (<cache>/v1/ws/<key>), more than 10 GB:
# where XDG_CACHE_HOME says. Blood refuses a path over a symbolic link. It also refuses a cache inside of the git tree that
# the workspace is in, but not in its usual place, which may be a home directory with a .git: so that is not named. A
# usual place that others may write it leaves for /tmp/blood-cache-<uid> and says so in one line only; this stops instead.
# Where it cannot read a directory above the cache, or others may write objs, it builds without the shared objects.
# BLOOD_CACHE_MAX_GB=0: otherwise Blood would cut the cache by itself, beside running tests.
host_cache() {
	local asked=${BLOOD_CACHE_DIR:-} place real
	place=${asked:-${XDG_CACHE_HOME:-$HOME/.cache}/blood}
	export BLOOD_CACHE_DIR=$place
	mkdir -p "$(dirname "$place")"
	mkdir -m 700 "$place" 2>/dev/null || [ -d "$place" ]
	if $host_macos; then
		real=$(CDPATH= cd -P "$place" && pwd -P)
	else
		real=$(readlink -e "$place")
	fi
	[ -z "$(find "$real" -maxdepth 0 \( -perm -020 -o -perm -002 \))" ] ||
		{ echo "$(basename "$0"): others may write $real, and this version of Blood would not use it; run chmod go-w on it" >&2; exit 2; }
	if [ -n "$asked" ] || [ "$real" != "$place" ]; then BLOOD_CACHE_DIR=$real; else unset BLOOD_CACHE_DIR; fi
	export BLOOD_CACHE_MAX_GB=${BLOOD_CACHE_MAX_GB:-0}
}

# host_same FROM TO [RSYNC OPTIONS]: makes the directory TO equal to FROM, by content. A file that is equal already is
# not written: Blood takes a new file for a changed one and compiles all C again (74 files and 90 s for ca_journal).
host_same() {
	local from=$1 to=$2
	shift 2
	mkdir -p "$to"
	rsync -rlpc --delete --delete-excluded "$@" "$from/" "$to/"
}

# Seconds spent waiting for others: between host_pause and host_resume, summed up in $host_waited.
host_waited=0
host_paused=
host_pause() { host_paused=$(host_now); }
host_resume() {
	[ -z "$host_paused" ] || host_waited=$((host_waited + $(host_now) - host_paused))
	host_paused=
}

# host_wait_lock FD: `flock FD` that a signal can interrupt.
host_waiter=
host_wait_lock() {
	host_pause
	"${host_flock[@]}" "$1" &
	host_waiter=$!
	wait "$host_waiter"
	host_waiter=
	host_resume
}
host_stop_waiting() { [ -z "$host_waiter" ] || kill "$host_waiter" 2>/dev/null || true; }

host_free_mb() { awk '/^MemAvailable:/ { print int($2 / 1024) }' "${OMB_MEMINFO:-/proc/meminfo}"; }

# host_idle SECONDS: how much of the processors was idle meanwhile, in percent.
host_idle() {
	local stat=${OMB_STAT:-/proc/stat}
	{ sed -n 1p "$stat"; sleep "$1"; sed -n 1p "$stat"; } |
		awk '{ t = 0; for (i = 2; i <= 9; i++) t += $i; if (NR == 1) { t1 = t; i1 = $5 } else print (t > t1 ? int(100 * ($5 - i1) / (t - t1)) : 0) }'
}

# Every run of Blood holds the cache shared, from before its first command until the guard has ended all that it
# started; scripts/prune-cache needs it alone. Who waits for it alone holds the gate, so new runs queue behind it.
host_cache_lock=${OMB_CACHE_LOCK:-/tmp/omb-blood-cache-$(id -u).lock}
host_use_cache() {
	exec 4>>"$host_cache_lock.gate" 5>>"$host_cache_lock"
	host_pause
	"${host_flock[@]}" -s 4 &
	host_waiter=$!
	wait "$host_waiter"
	host_waiter=
	host_resume
	"${host_flock[@]}" -s 5
	exec 4>&-
}

# host_record START WAITED RAN VERB PACKAGE TREE STATUS PEAK_MB: one line, in one write. A log that cannot be
# written fails nothing. WAITED are the seconds spent on locks and slots, RAN are all others. TREE is the commit of the
# dependencies and a hash of all files that Blood got. PEAK_MB is that of the largest single process.
host_record() {
	local line stamp
	if $host_macos; then stamp=$(date -u -r "$1" +%FT%TZ); else stamp=$(date -u -d "@$1" +%FT%TZ); fi
	printf -v line '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s' "$stamp" "$2" "$3" "$4" "$5" "$6" "$7" "$8"
	{ mkdir -p "$(dirname "$host_log")" && printf '%s\n' "$line" >>"$host_log"; } 2>/dev/null || true
}

# host_timed NAME HOLD_MB COMMAND..: runs it and files the peak memory of its largest process, in KB. Meanwhile up to
# HOLD_MB of the store that Blood reads stay in memory (see keep-in-memory.py). Without python it is only slower.
host_timed() {
	local file=$host_peaks/$1.peak hold=$2 pid
	shift 2
	# macOS runs in the foreground. Do not let a test leave our locks with its children.
	if $host_macos; then
		"$@" 5>&- 6>&- 9>&-
		return
	fi
	# The shell lets a command in the background ignore INT and QUIT, and all that it starts would inherit that: tests of
	# signals then see another world than a user does.
	if [ -x /usr/bin/time ]; then
		/usr/bin/time -q -f %M -o "$file" /usr/bin/env --default-signal=INT,QUIT "$@" &
	else
		/usr/bin/env --default-signal=INT,QUIT "$@" &
	fi
	pid=$!
	if command -v python3 >/dev/null; then
		python3 "${host_self%/*}/keep-in-memory.py" "$pid" "$hold" "${OMB_HOLD_FLOOR_MB:-6000}" 6>&- &
	else
		echo "$(basename "$0"): no python3 to keep the store in memory; the run is slower" >&2
	fi
	wait "$pid"
}

host_peak_mb() { awk 'END { if ($1 ~ /^[0-9]+$/) print int($1 / 1024); else print "-" }' "$1" 2>/dev/null || echo -; }

# host_begin VERB PACKAGE: from here on this run ends what it started and writes its line, however it ends (a SIGKILL
# leaves no line). $host_tree says what it checked; host_timed files the peaks in $host_peaks as <name>.peak.
host_tree=-
host_begin() {
	host_began=$(host_now)
	host_verb=$1 host_name=$2
	host_peaks=$(mktemp -d)
	trap host_finish EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM HUP
	# The Linux queue sizes parallel runs from /proc. On a Mac allow only one run at a time.
	if $host_macos; then
		exec 6>>"$host_lock"
		host_wait_lock 6
	fi
}
host_finish() {
	local status=$? peak
	host_resume
	trap '' INT TERM HUP
	host_stop_waiting
	[ -z "${host_guard:-}" ] || host_end_all
	host_leave_queue
	# There is no peak when it ended before Blood began; that must not change the status.
	peak=$(cat "$host_peaks"/*.peak 2>/dev/null | sort -n | tail -1 | host_peak_mb - || true)
	host_record "$host_began" "$host_waited" "$(($(host_now) - host_began - host_waited))" "$host_verb" "$host_name" \
		"$host_tree" "$status" "$peak"
	rm -rf "$host_peaks"
}

# What Blood gets to see: a hash of all files below DIRECTORY.
host_files() {
	(cd "$1" && find . -type f ${2:+-not -path "./$2/*"} -print0 | sort -z |
		xargs -0 "${host_sha[@]}")
}

host_digest() { "${host_sha[@]}" | cut -c1-12; }
host_hash() { host_files "$@" | host_digest; }

# The queue for the lock. A waiting run has a ticket, a file that it keeps locked as long as it lives: the kernel lets
# go of it however the run ends, so what a dead run leaves behind is recognised and removed by the next one.
#   new.<time>.<pid>.<purpose>            asked for, still preparing: it holds nobody up
#   q<class>.<time>.<pid>.<purpose>       in the queue; the smallest name is next
# Classes: push (0), landing (1), lower (2), lane (3). Whoever takes the lock with a plain flock is outside this order.
host_queue=$host_lock.queue
host_ticket=
host_ticket_fd=

# host_ask PURPOSE: a run for the same purpose that still waits gives up when it sees this newer one.
host_ask() {
	local purpose time first
	purpose=$(printf %s "$1" | sha256sum | cut -c1-16)
	time=$(date +%s%N)
	mkdir -p "$host_queue"
	first=$host_queue/.$time.$$
	exec {host_ticket_fd}>"$first"
	flock "$host_ticket_fd"
	host_ticket=$host_queue/new.$time.$$.$purpose
	mv "$first" "$host_ticket"
}

host_leave_queue() {
	[ -n "$host_ticket" ] || return 0
	rm -f "$host_ticket"
	exec {host_ticket_fd}>&-
	host_ticket=
}

# Fails when nobody holds the ticket any more, and removes it.
host_alive() { [ -e "$1" ] && ! flock -n "$1" rm -f "$1" 2>/dev/null; }

host_replaced() {
	local mine=${host_ticket##*/} other name
	local time=${mine#*.}
	time=${time%%.*}
	for other in "$host_queue"/*."${mine##*.}"; do
		name=${other##*/}
		name=${name#*.}
		[ "$other" != "$host_ticket" ] && [ "${name%%.*}" -gt "$time" ] 2>/dev/null && host_alive "$other" && return 0
	done
	return 1
}

host_first() {
	local other
	for other in "$host_queue"/q*; do
		[ "$other" != "$host_ticket" ] || return 0
		if host_alive "$other"; then return 1; fi
	done
	return 0
}

# host_take CLASS [READY..]: waits for its turn and takes the lock as descriptor 6. READY is a command that says
# whether to start now. Returns 75 when a newer run for the same purpose took its place.
host_take() {
	local class told=false place
	case $1 in push) class=0 ;; landing) class=1 ;; lower) class=2 ;; lane) class=3 ;; *) echo "no such class of builds: $1" >&2; return 2 ;; esac
	shift
	place=$host_queue/q$class.${host_ticket##*/new.}
	mv "$host_ticket" "$place"
	host_ticket=$place
	host_pause
	exec 6>>"$host_lock"
	while true; do
		if host_replaced; then
			echo "$(basename "$0"): a newer run for the same purpose waits for the build lock; this one gives up" >&2
			exec 6>&-
			host_leave_queue
			return 75
		fi
		if host_first && { [ $# -eq 0 ] || "$@"; } && flock -n 6; then break; fi
		$told || echo "$(basename "$0"): waiting for the build lock" >&2
		told=true
		sleep "${OMB_QUEUE_STEP:-1}" 6>&- {host_ticket_fd}>&-
	done
	host_resume
	host_leave_queue
}

# host_watch: starts a process that ends every group named to it with `host_mind`, with all its descendants, as soon as
# this script ends in any way, SIGKILL included. `host_forget` takes a group back that has ended by itself.
host_watch() { exec {host_guard}> >(exec setsid -w bash "$host_self" guard); host_guard_pid=$!; }
host_mind() { echo "+$1 $(host_started "$1")" >&"$host_guard"; }
host_forget() { echo "-$1" >&"$host_guard"; }
# Ends what is still running, and returns when it is gone.
host_end_all() { exec {host_guard}>&-; wait "$host_guard_pid" 2>/dev/null || true; }

# Nothing for a process that is gone or only waits to be reaped.
host_started() { sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | awk '$1 != "Z" { print $20 }'; }

host_descendants() {
	local child
	for child in $(pgrep -P "$1"); do
		echo "$child"
		host_descendants "$child"
	done
}

# Tests may run in groups of their own, so the tree counts and not only the group. A process is known by its number and
# its start: the number alone may belong to another one by the time of the second signal.
host_end() {
	local group=$1 pid list=() entry left
	# Its first process is gone: what it left in the group goes too. A number that now belongs to another is left alone.
	[ -d "/proc/$group" ] || { kill -KILL -- "-$group" 2>/dev/null; return 0; }
	[ "$(host_started "$group")" = "$2" ] || return 0
	for pid in "$group" $(host_descendants "$group"); do list+=("$pid:$(host_started "$pid")"); done
	kill -TERM -- "-$group" 2>/dev/null
	for entry in "${list[@]}"; do kill -TERM "${entry%%:*}" 2>/dev/null; done
	for _ in $(seq 30); do
		left=false
		for entry in "${list[@]}"; do
			[ -n "${entry#*:}" ] && [ "$(host_started "${entry%%:*}")" = "${entry#*:}" ] && left=true
		done
		$left || return 0
		sleep 0.1
	done
	kill -KILL -- "-$group" 2>/dev/null
	for entry in "${list[@]}"; do
		[ "$(host_started "${entry%%:*}")" = "${entry#*:}" ] && kill -KILL "${entry%%:*}" 2>/dev/null
	done
	return 0
}

if [ "${BASH_SOURCE[0]}" = "$0" ] && [ "${1:-}" = guard ]; then
	if $host_macos; then echo "host.sh: the process guard needs Linux /proc" >&2; exit 2; fi
	trap '' INT TERM HUP
	declare -A groups=()
	while read -r word started; do
		case $word in +*) groups[${word#+}]=$started ;; -*) unset "groups[${word#-}]" ;; esac
	done
	for group in "${!groups[@]}"; do host_end "$group" "${groups[$group]}"; done
fi
