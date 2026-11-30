#!/usr/bin/env bash
#
# Installs Playwright's system dependencies and browsers for CI.
#
# `npx playwright install --with-deps <browser>` does two unrelated things
# behind one command: an apt transaction against the distribution mirror, and a
# browser download from Playwright's CDN. Splitting them matters because only
# the second is covered by the `~/.cache/ms-playwright` cache every workflow
# already restores -- so a cache *hit* still paid the full apt cost on every
# run.
#
# On 2026-08-05 that cost was a red pull request. The mobile-chromium shard of
# PR Fast Gate spent its whole ten-minute step budget inside apt, fetching font
# packages from azure.archive.ubuntu.com at a few tens of kB/s
# (`fonts-freefont-ttf` 2m43s, `fonts-wqy-zenhei` 3m30s), hit the step timeout
# and uploaded an empty `test-results`. No test ever started. The
# desktop-chromium shard of the same commit passed, having drawn a healthy
# mirror minute.
#
# Neither half retries on its own: Playwright runs apt once, and a step timeout
# kills the job rather than trying again. Both halves are retried here, and apt
# is additionally configured to retry an individual stalled download so one bad
# package does not cost a whole attempt.
#
# A retry also has to clean up after the attempt it is retrying. The apt half
# runs as root under Playwright's own sudo, so an unprivileged runner cannot
# signal it when the attempt times out; it keeps running and keeps the dpkg
# lock. Retrying straight into that lock is how the 2026-08-06 review-parity job
# reported three failures for one slow mirror -- see release_dpkg_lock below.
#
# Retries alone were still not enough, because a retry only helps a request that
# could have finished. On 2026-08-17 the daily security audit -- the only caller
# asking for WebKit, and so for four times the apt transaction -- needed thirteen
# minutes of download and was given three five-minute attempts, two of which also
# had their still-downloading predecessor killed underneath them. So the budget
# now follows the browsers asked for, waiting is measured as progress rather than
# wall clock, and both are bounded by one deadline per run.
#
# The fonts are not optional, which is why the fix is retries rather than
# dropping `--with-deps`. They are what renders CJK text in the UI, and this
# repository pins both a typography contract and screenshot baselines -- a
# browser missing them would not fail loudly, it would quietly change what the
# baselines mean.
#
# Usage:
#   scripts/ci/install-playwright.sh            # chromium
#   scripts/ci/install-playwright.sh chromium webkit
set -uo pipefail

BROWSERS=("$@")
if [ "${#BROWSERS[@]}" -eq 0 ]; then
  BROWSERS=(chromium)
fi

ATTEMPTS="${PLAYWRIGHT_INSTALL_ATTEMPTS:-3}"

# The browsers asked for decide the budget, because they are not the same size
# of apt transaction. Chromium's system dependencies are mostly already on the
# runner image; WebKit's pull the GStreamer and FFmpeg stacks behind them, and
# Firefox is closer to WebKit than to Chromium.
#
# On 2026-08-17 that difference was the daily security audit, the only workflow
# asking for `chromium webkit`: 181 new packages, 114 MB, against a mirror
# giving about 140 kB/s. That is thirteen minutes of download, so no number of
# five-minute attempts could ever have finished it -- three attempts fetched
# roughly half of it between them and the step reported a mirror failure for
# what was really a budget too small for the request.
HEAVY_BROWSERS=0
for browser in "${BROWSERS[@]}"; do
  case "$browser" in
    webkit | firefox) HEAVY_BROWSERS=1 ;;
  esac
done

# Each attempt is bounded well inside the step's own timeout, which is the
# difference between a retry that can happen and one that cannot: the run that
# prompted this script spent its entire budget inside a single attempt, so
# there was nothing left to retry with. A healthy install-deps takes well under
# a minute, so five is generous rather than tight for Chromium.
#
# Abandoning a slow download is not throwing the work away -- apt keeps partial
# files in /var/cache/apt/archives/partial and resumes them, so the next
# attempt starts from where the last one stopped.
ATTEMPT_TIMEOUT_LIGHT_DEFAULT=300
ATTEMPT_TIMEOUT_HEAVY_DEFAULT=1200

# What the whole script may spend, both halves together. An attempt count times
# an attempt timeout is not a budget: it says nothing about the waiting between
# attempts, so the worst case drifted above the 20-minute step timeouts the
# workflows set and the script could still be killed mid-recovery -- exactly the
# bare step timeout it exists to replace. A deadline is the number a step
# timeout can be checked against, and tests/ciPlaywrightInstall.test.mjs reads
# these two defaults and checks it.
DEADLINE_LIGHT_DEFAULT=900
DEADLINE_HEAVY_DEFAULT=2400

if [ "$HEAVY_BROWSERS" -eq 1 ]; then
  ATTEMPT_TIMEOUT="${PLAYWRIGHT_INSTALL_ATTEMPT_TIMEOUT:-$ATTEMPT_TIMEOUT_HEAVY_DEFAULT}"
  DEADLINE="${PLAYWRIGHT_INSTALL_DEADLINE:-$DEADLINE_HEAVY_DEFAULT}"
else
  ATTEMPT_TIMEOUT="${PLAYWRIGHT_INSTALL_ATTEMPT_TIMEOUT:-$ATTEMPT_TIMEOUT_LIGHT_DEFAULT}"
  DEADLINE="${PLAYWRIGHT_INSTALL_DEADLINE:-$DEADLINE_LIGHT_DEFAULT}"
fi

# The most the browser download may take. It runs first and the apt half gets
# everything it leaves. Without a cap a stalled CDN would spend the whole
# deadline and apt would report "out of budget" for a fetch that was never tried
# -- a true statement about the wrong half.
#
# The order used to be the other way round, with this much held back from apt
# instead. On 2026-10-23 (#2938) a 39 kB/s mirror needed 664s for the whole
# fetch and apt was given 675s, so it was killed while setting up its last
# package, with 225s reserved for a browser download that is a no-op on a cache
# hit and a fast CDN fetch otherwise. Downloading first spends only what the
# download actually takes.
#
# A third, not the quarter it was, and with its own shorter attempt: on
# 2026-11-13 (#3860) the CDN stalled the headless shell at 40% and the first
# attempt, windowed to the whole 225s share, spent all of it, so the half
# reported "out of budget after 1 attempt" with no retry ever made. A healthy
# fetch of both builds takes seconds and a retry skips the build already on
# disk, so attempts of DOWNLOAD_ATTEMPT_TIMEOUT leave room for two or three
# inside the share. apt still gets whatever the download did not use. (Half
# the deadline with the 300s apt window, the first fix proposed, still spent
# 300s on one stalled fetch and clamped the second attempt to what was left.)
DOWNLOAD_RESERVE=$((DEADLINE / 3))
DOWNLOAD_ATTEMPT_TIMEOUT="${PLAYWRIGHT_DOWNLOAD_ATTEMPT_TIMEOUT:-90}"

# The per-attempt window `retry` uses; set for each half below.
RETRY_WINDOW="$ATTEMPT_TIMEOUT"

# What the half running now may spend, for the out-of-budget report.
HALF_BUDGET="$DEADLINE"

# The absolute second the half currently running must stop by. Set before each
# half rather than counted per attempt, so waiting counts against the budget too.
DEADLINE_AT=0

remaining_budget() {
  local now left
  now="$(date +%s)"
  left=$((DEADLINE_AT - now))
  if [ "$left" -lt 0 ]; then
    left=0
  fi
  printf '%s\n' "$left"
}

# How long a timed-out attempt's apt-get may make *no progress* before it is
# taken down, in seconds.
#
# This was wall-clock time until 2026-08-17, and that is the second half of the
# daily audit failure. The abandoned apt-get was not sitting on the lock, it was
# downloading the very packages the next attempt would have to download again,
# and 120 seconds into a thirteen-minute fetch it was killed for it. Twice.
#
# Waiting for a working apt is not lost time, it is the only attempt still doing
# the job. What has to be bounded is a *stuck* one, so what is measured is
# progress rather than the clock, and the deadline above bounds the wait however
# well apt is doing.
DPKG_LOCK_WAIT="${PLAYWRIGHT_INSTALL_DPKG_LOCK_WAIT:-120}"

# What makes a retry actually retry, rather than fail faster.
#
# `timeout` signals the process group it created, but the process holding the
# lock is `apt-get`, running as root under Playwright's own `sudo`. An
# unprivileged runner cannot signal a root process -- the TERM is refused with
# EPERM -- so the abandoned apt-get outlives the attempt that started it and
# keeps /var/lib/dpkg/lock-frontend.
#
# The next attempt then dies on "Could not get lock ... held by process N
# (apt-get)" in about a second, and so does the one after it. That is what
# happened on 2026-08-06: three attempts, two of them spent losing a race
# against our own orphan, reported as if the mirror had failed three times.
#
# So each retry waits for the lock to clear, and only escalates if it will not.
# `dpkg --configure -a` afterwards because a killed apt-get can leave a
# half-configured package that fails every later install until it is repaired.
terminate_apt() {
  sudo pkill -TERM -x apt-get >/dev/null 2>&1 || true
  sleep 5
  sudo pkill -KILL -x apt-get >/dev/null 2>&1 || true
  sudo pkill -KILL -x dpkg >/dev/null 2>&1 || true
}

# What "apt is still working" looks like from outside the lock: bytes arriving
# in the archive cache while it downloads, and dpkg's status file being rewritten
# while it unpacks and configures. Either one moving means the abandoned run is
# still doing the work the next attempt would have to redo. Both are root-owned,
# hence sudo; an unreadable value degrades to 0 and simply reads as no progress.
apt_progress() {
  local fetched stamp
  fetched="$(sudo du -sb /var/cache/apt/archives 2>/dev/null | cut -f1)"
  stamp="$(sudo stat -c %Y /var/lib/dpkg/status 2>/dev/null)"
  printf '%s:%s\n' "${fetched:-0}" "${stamp:-0}"
}

release_dpkg_lock() {
  local waited=0 stalled=0 terminated=0
  local last current
  APT_FINISHED_ALONE=0
  last="$(apt_progress)"
  while pgrep -x apt-get >/dev/null 2>&1 || pgrep -x dpkg >/dev/null 2>&1; do
    if [ "$waited" -eq 0 ]; then
      echo "Waiting for the previous apt run: it holds the dpkg lock, and while it is still making progress it is fetching the packages this retry would otherwise fetch again."
    fi
    sleep 5
    waited=$((waited + 5))
    current="$(apt_progress)"
    if [ "$current" != "$last" ]; then
      last="$current"
      stalled=0
    else
      stalled=$((stalled + 5))
    fi
    if [ "$stalled" -ge "$DPKG_LOCK_WAIT" ]; then
      echo "::warning::apt has made no progress for ${stalled}s and still holds the lock; terminating it so the retry can proceed."
      terminate_apt
      terminated=1
      break
    fi
    if [ "$(remaining_budget)" -le 0 ]; then
      echo "::warning::the install budget ran out after waiting ${waited}s for apt; terminating it so this step reports rather than being killed."
      terminate_apt
      terminated=1
      break
    fi
  done
  sudo dpkg --configure -a >/dev/null 2>&1 || true
  if [ "$waited" -gt 0 ] && [ "$terminated" -eq 0 ]; then
    APT_FINISHED_ALONE=1
  fi
}

# Set by release_dpkg_lock when the abandoned apt run exited by itself rather
# than being terminated -- usually because it finished the very install the
# retry was waiting to make.
APT_FINISHED_ALONE=0

# How long the one confirming attempt below may take. It reruns install-deps
# against packages that are already installed, which is an apt update and
# nothing else, so a minute is generous. apt is the last half, so this runs past
# the deadline: it is paid from the slack every install step keeps above the
# deadline (STEP_SLACK_MINUTES in tests/ciPlaywrightInstall.test.mjs).
CONFIRM_WINDOW=60

# Backoff, not a tight loop: the failure being retried is a mirror or CDN
# having a bad minute, and asking again immediately mostly asks the same bad
# minute.
#
# `$3` names an optional recovery step run before each retry. The browser
# download half passes none -- it holds no system-wide lock, so there is
# nothing for a later attempt to collide with.
#
# An attempt never outlives the half's deadline: a window longer than the budget
# would be killed by the step instead, which is how a retry loop turns back into
# a bare timeout with no report.
retry() {
  local label="$1"
  local recover="$2"
  shift 2
  local attempt=1
  local budget window
  while true; do
    budget="$(remaining_budget)"
    # Below a useful minimum there is nothing to try -- an attempt with seconds
    # left cannot fetch anything and would report a mirror failure for a budget
    # that ran out.
    if [ "$budget" -lt 30 ]; then
      # Waiting for the abandoned run is what spent the budget, and that run may
      # have used it to finish the job. On 2026-10-23 (#2928) apt was setting up
      # xvfb, the last package, five seconds before this reported "out of
      # budget" for an install that had in fact completed. So when it exited on
      # its own, confirm its result once instead of reporting a mirror failure.
      if [ -n "$recover" ] && [ "$APT_FINISHED_ALONE" -eq 1 ]; then
        APT_FINISHED_ALONE=0
        echo "The abandoned apt run finished on its own; confirming its result with up to ${CONFIRM_WINDOW}s."
        if timeout --signal=TERM --kill-after=10s "$CONFIRM_WINDOW" "$@"; then
          return 0
        fi
      fi
      echo "::error::${label} ran out of the install budget (its share ${HALF_BUDGET}s of ${DEADLINE}s for this run) after $((attempt - 1)) attempt(s)."
      return 1
    fi
    window="$RETRY_WINDOW"
    if [ "$window" -gt "$budget" ]; then
      window="$budget"
    fi
    if timeout --signal=TERM --kill-after=30s "$window" "$@"; then
      return 0
    fi
    if [ "$attempt" -ge "$ATTEMPTS" ]; then
      echo "::error::${label} failed after ${attempt} attempt(s)."
      return 1
    fi
    local delay=$((attempt * 30))
    echo "::warning::${label} failed (attempt ${attempt}/${ATTEMPTS}). Retrying in ${delay}s."
    sleep "$delay"
    [ -n "$recover" ] && "$recover"
    attempt=$((attempt + 1))
  done
}

# The hosted runner's apt reads its Ubuntu mirrors through
# mirror+file:/etc/apt/apt-mirrors.txt, which the image writes as
#   http://azure.archive.ubuntu.com/ubuntu/<TAB>priority:1
#   https://archive.ubuntu.com/ubuntu/<TAB>priority:2
#   https://security.ubuntu.com/ubuntu/<TAB>priority:3
# The Azure mirror is slow (2026-10-24), so archive.ubuntu.com goes ahead of it
# -- as an added line, never a rewrite of the Azure one. The rewrite this
# replaces left no mirror outside Canonical's DNS: on 2026-11-11 14:11-15:02 UTC
# archive.ubuntu.com and security.ubuntu.com did not resolve on the runners and
# every Playwright job spent its 900s budget on "Temporary failure resolving".
#
# apt's mirror method (apt-transport-mirror(1), methods/mirror.cc) orders the
# list by priority, lowest first, and draws equal priorities in random order --
# so line order alone decides nothing and the added line carries priority:0.
# The other mirrors go to apt as Alternate-URIs; once Acquire::Retries is spent
# on one mirror, any failure, a resolve failure included, moves the fetch to the
# next (HandleFailure in apt-pkg/acquire-worker.cc). Azure stays the fallback.
prefer_ubuntu_archive() {
  local mirrors="$1" codename="$2" updated=""
  [ "${GITHUB_ACTIONS:-false}" = "true" ] || return 0
  [ -f "$mirrors" ] || return 0
  grep -Eq '^[[:blank:]]*https?://azure[.]archive[.]ubuntu[.]com/ubuntu/?([[:space:]]|$)' "$mirrors" || return 0
  # Already added by an earlier run of this script in the same job.
  if grep -Eq '^https://archive[.]ubuntu[.]com/ubuntu/[[:blank:]]+priority:0([[:space:]]|$)' "$mirrors"; then
    return 0
  fi
  # apt retries a slow first mirror for each index. Keep the runner's order
  # unless the archive can serve this release's metadata within a few seconds.
  if [ -z "$codename" ] || ! curl --fail --silent --output /dev/null --connect-timeout 3 --max-time 5 \
      "https://archive.ubuntu.com/ubuntu/dists/${codename}/InRelease"; then
    echo "The Ubuntu archive probe did not succeed; keeping the runner's mirror order."
    return 0
  fi
  # Insert one line before the first Azure entry and copy every line as it is,
  # so package lists, signing keys and third-party repositories keep their
  # settings. BINMODE=3 keeps gawk from dropping a CR on a CRLF line, as
  # `sed -b` did here before; mawk has no such mode and ignores the variable.
  if updated="$(mktemp)" &&
      awk -v BINMODE=3 '!done { uri = $1; sub(/\r$/, "", uri) }
        !done && uri ~ /^https?:\/\/azure[.]archive[.]ubuntu[.]com\/ubuntu\/?$/ {
          print "https://archive.ubuntu.com/ubuntu/\tpriority:0"; done = 1
        }
        { print }' "$mirrors" >"$updated" &&
      sudo tee "$mirrors" <"$updated" >/dev/null; then
    echo "Using archive.ubuntu.com first for Ubuntu CI dependencies; the Azure mirror stays as the fallback."
  else
    echo "::warning::Could not put the Ubuntu archive mirror first; keeping the existing mirror list."
  fi
  if [ -n "$updated" ]; then rm -f "$updated"; fi
}
ubuntu_codename="$(. /etc/os-release 2>/dev/null; printf '%s' "${VERSION_CODENAME:-}")"
prefer_ubuntu_archive /etc/apt/apt-mirrors.txt "$ubuntu_codename"

# On 2026-11-07 (#3439) one Admin E2E shard drew ubuntu-26.04 image
# 20261101.64.1, whose apt had no Ubuntu source at all: `apt-get update` read
# only packages.microsoft.com, and install-deps failed three times on "Unable to
# locate package fonts-unifont". The same run's other jobs drew 20261101.186.1,
# which reads archive.ubuntu.com through apt-mirrors.txt. So when no Ubuntu
# source exists, add the archive for this release -- and only then: a configured
# mirror, custom or not, is left alone.
ensure_ubuntu_archive() {
  local apt_dir="$1" keyring="$2" codename="$3" arch="$4"
  [ "${GITHUB_ACTIONS:-false}" = "true" ] || return 0
  # archive.ubuntu.com serves amd64 alone; other architectures live on ports.
  [ -n "$codename" ] && [ "$arch" = "amd64" ] || return 0
  if grep -rEqs '(archive|security|ports)[.]ubuntu[.]com|apt-mirrors[.]txt' "$apt_dir/sources.list" "$apt_dir/sources.list.d"; then
    return 0
  fi
  if [ ! -f "$keyring" ]; then
    echo "::warning::apt has no Ubuntu source and ${keyring} is missing; leaving apt as it is."
    return 0
  fi
  local suites="Components: main restricted universe multiverse
Signed-By: ${keyring}"
  if printf 'Types: deb\nURIs: https://archive.ubuntu.com/ubuntu\nSuites: %s %s-updates %s-backports\n%s\n\nTypes: deb\nURIs: https://security.ubuntu.com/ubuntu\nSuites: %s-security\n%s\n' \
      "$codename" "$codename" "$codename" "$suites" "$codename" "$suites" |
      sudo tee "$apt_dir/sources.list.d/tomverse-ubuntu-archive.sources" >/dev/null; then
    echo "::warning::This runner image has no Ubuntu apt source; added archive.ubuntu.com for ${codename}."
  else
    echo "::warning::Could not add the Ubuntu archive source; continuing without it."
  fi
}
ensure_ubuntu_archive /etc/apt /usr/share/keyrings/ubuntu-archive-keyring.gpg \
  "$ubuntu_codename" \
  "$(dpkg --print-architecture 2>/dev/null)"

# Applies to the apt-get calls Playwright makes for us, which is the only way
# to reach them -- `install-deps` takes no apt flags. Written before the first
# attempt so even a single-attempt run benefits.
if [ -d /etc/apt/apt.conf.d ]; then
  printf 'Acquire::Retries "3";\nAcquire::http::Timeout "30";\n' |
    sudo tee /etc/apt/apt.conf.d/99-tomverse-ci-retries >/dev/null ||
    echo "::warning::Could not write apt retry config; continuing without it."
fi

STARTED_AT="$(date +%s)"
ENDS_AT=$((STARTED_AT + DEADLINE))
echo "Installing ${BROWSERS[*]} with a ${DEADLINE}s budget (up to ${ATTEMPTS} attempts per half: browser download ${DOWNLOAD_ATTEMPT_TIMEOUT}s each within ${DOWNLOAD_RESERVE}s, apt ${ATTEMPT_TIMEOUT}s each)."

# Browsers first, capped by DOWNLOAD_RESERVE: on a cache hit this is a no-op
# that costs a second, which is the whole reason the two are not one command.
RETRY_WINDOW="$DOWNLOAD_ATTEMPT_TIMEOUT"
HALF_BUDGET="$DOWNLOAD_RESERVE"
DEADLINE_AT=$((STARTED_AT + DOWNLOAD_RESERVE))
retry "playwright install" "" npx playwright install "${BROWSERS[@]}" || exit 1
# Then apt, with everything the download did not use.
RETRY_WINDOW="$ATTEMPT_TIMEOUT"
HALF_BUDGET=$((ENDS_AT - $(date +%s)))
DEADLINE_AT="$ENDS_AT"
retry "playwright install-deps" release_dpkg_lock npx playwright install-deps "${BROWSERS[@]}" || exit 1

echo "Playwright ready: ${BROWSERS[*]}"
