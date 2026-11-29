#!/bin/sh
# Installs Dryad and Oak.
#
#   curl -fsSL https://dryadlang.org/install.sh | sh
#   curl -fsSL https://dryadlang.org/install.sh | sh -s -- --yes
#
# This script only fetches `dryadup`, the installer and version manager, checks
# it against the release's SHA256SUMS and runs `dryadup setup`. Everything else
# (which versions, where they go, PATH) is dryadup's job: run `dryadup --help`.
#
# Options (after `sh -s --` when piped):
#   -y, --yes           do not ask questions
#       --no-modify-path  leave shell profiles alone
#       --pre           allow pre-releases
#       --version X     install this dryadup release (default: the newest)
#   -h, --help          show this text
#
# Environment:
#   DRYAD_HOME             where to install (default ~/.dryad)
#   DRYADUP_VERSION        same as --version
#   DRYADUP_RELEASES_URL   where dryadup's releases are
#                          (default https://github.com/dryadlang/oak/releases)
#   NO_COLOR               no colours
#
# The whole script is one function called on the last line, so a download that
# is cut short does nothing instead of running half a script.

set -eu

RELEASES_URL="${DRYADUP_RELEASES_URL:-https://github.com/dryadlang/oak/releases}"
RELEASES_URL="${RELEASES_URL%/}"

usage() {
    cat <<'HELP'
Installs Dryad and Oak.

  curl -fsSL https://dryadlang.org/install.sh | sh
  curl -fsSL https://dryadlang.org/install.sh | sh -s -- --yes

Options:
  -y, --yes             do not ask questions
      --no-modify-path  leave shell profiles alone
      --pre             allow pre-releases
      --version X       install this dryadup release (default: the newest)
  -h, --help            show this text

Environment:
  DRYAD_HOME            where to install (default ~/.dryad)
  DRYADUP_VERSION       same as --version
  DRYADUP_RELEASES_URL  where dryadup's releases are
                        (default https://github.com/dryadlang/oak/releases)
  NO_COLOR              no colours
HELP
}

# ---------------------------------------------------------------- output ----

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != "dumb" ]; then
    BOLD=$(printf '\033[1m')
    DIM=$(printf '\033[2m')
    RED=$(printf '\033[31m')
    CYAN=$(printf '\033[36m')
    RESET=$(printf '\033[0m')
else
    BOLD=""
    DIM=""
    RED=""
    CYAN=""
    RESET=""
fi

say() {
    printf '%s\n' "$*"
}

step() {
    printf '%s>%s %s\n' "$CYAN" "$RESET" "$*"
}

fail() {
    printf '%serror:%s %s\n' "$RED$BOLD" "$RESET" "$*" >&2
    exit 1
}

# ------------------------------------------------------------- platform ----

have() {
    command -v "$1" >/dev/null 2>&1
}

# Prints the release target for this machine, or fails with a reason.
detect_target() {
    os=$(uname -s)
    arch=$(uname -m)

    case "$os" in
        Linux) os=linux ;;
        Darwin) os=macos ;;
        MINGW* | MSYS* | CYGWIN*)
            fail "this is Windows: use PowerShell instead:
  irm https://dryadlang.org/install.ps1 | iex"
            ;;
        *) fail "there are no releases for $os; see https://dryadlang.org/install" ;;
    esac

    case "$arch" in
        x86_64 | amd64) arch=x86_64 ;;
        aarch64 | arm64) arch=aarch64 ;;
        *) fail "there are no releases for the $arch architecture" ;;
    esac

    # A shell running under Rosetta reports x86_64 on an Apple Silicon Mac, and
    # the native build is what the user wants.
    if [ "$os" = macos ] && [ "$arch" = x86_64 ] &&
        [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then
        arch=aarch64
    fi

    printf '%s-%s\n' "$arch" "$os"
}

# ------------------------------------------------------------- download ----

# Only https is accepted, unless the releases URL itself is plain http (a local
# mirror), so a redirect cannot downgrade the connection.
curl_protocols() {
    case "$RELEASES_URL" in
        http://*) printf '=http,https' ;;
        *) printf '=https' ;;
    esac
}

# download URL FILE
download() {
    if have curl; then
        curl --fail --silent --show-error --location --retry 3 \
            --proto "$(curl_protocols)" --tlsv1.2 --output "$2" "$1" ||
            fail "could not download $1"
    elif have wget; then
        case "$RELEASES_URL" in
            http://*) wget --quiet --output-document "$2" "$1" ;;
            *) wget --quiet --https-only --output-document "$2" "$1" ;;
        esac || fail "could not download $1"
    else
        fail "curl or wget is needed to download dryadup"
    fi
}

# Prints the SHA-256 of a file.
sha256_of() {
    if have sha256sum; then
        sha256sum "$1" | cut -d ' ' -f 1
    elif have shasum; then
        shasum -a 256 "$1" | cut -d ' ' -f 1
    elif have openssl; then
        openssl dgst -sha256 "$1" | sed 's/^.*= //'
    else
        fail "sha256sum, shasum or openssl is needed to check the download"
    fi
}

# ----------------------------------------------------------------- main ----

main() {
    pass=""
    version="${DRYADUP_VERSION:-}"
    assume_yes=0

    while [ $# -gt 0 ]; do
        case "$1" in
            -y | --yes)
                assume_yes=1
                ;;
            --no-modify-path | --pre)
                pass="$pass $1"
                ;;
            --version)
                [ $# -ge 2 ] || fail "--version needs a value"
                version="$2"
                shift
                ;;
            --version=*)
                version="${1#--version=}"
                ;;
            -h | --help)
                usage
                exit 0
                ;;
            *)
                fail "unknown option $1 (see --help)"
                ;;
        esac
        shift
    done

    # A version is a path segment of a URL: keep it to what versions are made of.
    case "$version" in
        "") ;;
        *[!0-9A-Za-z.+-]*) fail "$version is not a version" ;;
    esac

    have tar || fail "tar is needed to unpack dryadup"
    target=$(detect_target)
    say "${BOLD}Dryad installer${RESET} ${DIM}($target)${RESET}"

    if [ -n "$version" ]; then
        base="$RELEASES_URL/download/v${version#v}"
    else
        base="$RELEASES_URL/latest/download"
    fi

    work=$(mktemp -d 2>/dev/null || mktemp -d -t dryadup)
    trap 'rm -rf "$work"' EXIT HUP INT TERM

    step "Finding dryadup"
    download "$base/SHA256SUMS" "$work/SHA256SUMS"
    # A line is "<digest>  <file>" (or "<digest> *<file>").
    line=$(sed 's/ \*/  /' "$work/SHA256SUMS" |
        grep "  dryadup-.*-$target\.tar\.gz\$" | head -n 1 || true)
    [ -n "$line" ] || fail "this release has no dryadup for $target"
    expected=${line%% *}
    archive=${line##* }
    found=${archive#dryadup-}
    found=${found%-"$target".tar.gz}

    step "Downloading dryadup $found"
    download "$base/$archive" "$work/$archive"

    step "Checking the download"
    actual=$(sha256_of "$work/$archive")
    [ "$actual" = "$expected" ] ||
        fail "the download does not match its checksum (expected $expected, got $actual)"

    tar -xzf "$work/$archive" -C "$work" || fail "could not unpack $archive"
    bin="$work/dryadup-$found-$target/bin/dryadup"
    [ -x "$bin" ] || fail "the archive has no bin/dryadup"

    # Interactive when someone is there to answer. `curl | sh` has no stdin, so
    # the terminal is reopened for dryadup.
    if [ "$assume_yes" = 0 ] && [ -t 1 ] && [ -r /dev/tty ] && [ -w /dev/tty ]; then
        # shellcheck disable=SC2086
        "$bin" setup $pass </dev/tty
    else
        # shellcheck disable=SC2086
        "$bin" setup --yes $pass
    fi
}

main "$@"
