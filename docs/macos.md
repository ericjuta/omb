# Build omb on macOS arm64

Support is experimental. You need an Apple Silicon Mac: `uname -m` prints `arm64` in Terminal. It was tested on macOS 26 and 27. Older versions may work, but nobody has tried them.

## Install the tools

Install the Xcode Command Line Tools. Wait for the installer to finish.

```sh
xcode-select --install
```

If you do not have [Homebrew](https://brew.sh/), install it:

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
eval "$(/opt/homebrew/bin/brew shellenv)"
```

Install OpenSSL 3:

```sh
brew install openssl@3
```

Install [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28). Keep the compiler and its libraries together. This checks the download against the Mac entry in the release's `SHA256SUMS.txt` before unpacking it.

```sh
(
  set -e
  mkdir -p "$HOME/.cache/omb"
  cd "$HOME/.cache/omb"
  archive=blood-0.0.28-macos-arm64.tar.gz
  curl -fsSLO "https://github.com/anomalyco/blood/releases/download/v0.0.28/$archive"
  printf '%s  %s\n' 67037f4b13d6e8eacfd9f320dac2a02f9f6fe393263bed06d02ba281db2d9ee1 "$archive" | shasum -a 256 -c -
  tar -xzf "$archive"
)
```

## Build and check the version

If you have the source, open the directory that contains `workspace.blood`. Otherwise, clone the repository:

```sh
git clone https://github.com/ericjuta/omb.git
cd omb
```

If `docs/macos.md` is missing, use the branch that contains this guide. For the port branch, run `git switch macos-arm64-port`.

Run these commands at the root of the checkout. Blood's cache can exceed 10 GB. The build needs 22 GiB of memory on Linux and has not been measured on a Mac. With less, macOS compresses memory and adds swap, and the build can be slow or fail. Avoid other builds while it runs.

```sh
export PATH="$HOME/.cache/omb:$PATH"
export BLOOD_CC="$(xcrun --find clang)"
export BLOOD_CACHE_MAX_GB=0 SOURCE_DATE_EPOCH=0
blood pkg fetch
mkdir -p out
blood build omb.main -o out/omb
./out/omb --version
```

The last command prints the version. You do not need Bun or a model key for this check.

## Try a prompt with a separate home

omb and omp use the same settings, logins and sessions in `~/.omp`. This example starts in an empty directory with a temporary `HOME`. The [vault](../packages/ai_auth/PARITY.md) uses macOS Keychain. A separate home does not isolate the Keychain.

The command sends a prompt to Anthropic. Set `ANTHROPIC_API_KEY` first, or use the [example for your own server](../packages/omb/README.md#try-it-without-touching-your-own-data).

```sh
(
  set -e
  omb="$PWD/out/omb"
  dir=$(mktemp -d)
  mkdir "$dir/work"
  cd "$dir/work"
  env -i PATH="$PATH" HOME="$dir" XDG_CONFIG_HOME="$dir/c" XDG_DATA_HOME="$dir/d" \
    XDG_STATE_HOME="$dir/s" XDG_CACHE_HOME="$dir/x" ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY" \
    "$omb" --no-extensions -p --model anthropic/claude-sonnet-4-5 "Say hello"
)
```

For interactive use, omit `-p` and the prompt. Keep `--no-extensions` for a first run. To load extensions and hooks, install [Bun 1.5.0](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0) for Apple Silicon and put `bun` on `PATH`. Only enable extensions you trust.

## Run the checks

Install `lld` and rsync for the development scripts. Some tests also need Bun 1.5.0.

```sh
brew install lld rsync
export PATH="$(brew --prefix lld)/bin:$(brew --prefix rsync)/bin:$PATH"
export BLOOD_CACHE_MAX_GB=0 SOURCE_DATE_EPOCH=0 BLOOD_TEST_TIMEOUT_MS=120000
blood check
blood test packages/shell_sys
```

`scripts/pkg`, `scripts/quick` and `scripts/check-head` use the system Bash 3.2 and Python 3 from the Command Line Tools. They run one at a time on macOS. They do not use the Linux build queue, guard child processes or log peak memory. If you kill a script, check for compilers it left running. `scripts/offline` needs Linux network namespaces.

## What works and what differs

You can run the terminal interface or send one prompt with `-p`. You can use file tools, run shell commands and save sessions. Linux x86_64 defines the expected behaviour.

- No overlay isolation. [Working tree copies](../packages/iso/PARITY.md) can use `clonefile` or a regular copy.
- No change tracking through seccomp.
- The shell's `time` command runs the program directly. It has no Linux helper to measure the program's peak memory in isolation.
- If an orphan leaves the process tree, omb can find it only through the process table. [Shell cleanup](../packages/shell_sys/PARITY.md) checks parent links, process groups and sessions.
- macOS hides the environment of Apple's own programs, such as `/bin/sh` and `/bin/sleep`. omb cannot see its process marks there. It finds such a program only while the command or `eval` kernel that started it is still its parent, directly or through others. If the process of the embedded shell crashes or is killed, such a program can go on.
- The embedded shell has its own `cat`, `ls`, `grep` and other utilities. It takes `awk`, `env`, `find`, `sort` and `xargs` from the system, where they are Apple's and not GNU's. The same goes for a program with a path, such as `/bin/cat`: `/bin/cat file >>file` never ends and fills the disk. GNU's refuses it.
- `pkill -q` is refused, because macOS has no `sigqueue`.
- omb cannot tell which process has a port. If an old usage dashboard still has its port, omb leaves it running and takes another port.
- The shell can read its own startup umask, but not the umask of other processes.
- [Terminal input detection](../packages/natives_sys/PARITY.md) can tell when echo is off. It cannot tell which descriptors a program is waiting on.
- The built-in `dd` rejects `direct`, `noatime` and `nocache`.
- [Git staging](../packages/vcs/PARITY.md) respects `core.precomposeUnicode`. APFS cannot store two names that differ only in Unicode composition.
- [Managed skills and lessons](../packages/ca_models/PARITY.md) need a filesystem that exposes open directories through `/.vol`.
