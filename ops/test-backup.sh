#!/usr/bin/env bash
# Exercise the forced command on a temporary filesystem. No daemon or credentials.
set -eu
cd "$(dirname "$0")/.."
unset SSH_CONNECTION SSH_ORIGINAL_COMMAND
WARPHUB_TEST_ROOT=$(mktemp -d)
export WARPHUB_TEST_ROOT
mkdir -p "$WARPHUB_TEST_ROOT/tmp"
dir=$WARPHUB_TEST_ROOT/root/warphub-backup/db
flock() { return 0; }
mountpoint() { return 1; }
docker() {
  case "$1" in
    ps) echo 'db postgres:16'; if [ "${AMBIGUOUS:-}" ]; then echo 'other postgres:16'; fi ;;
    inspect) echo db-image ;;
    run) [[ "$*" == *"--network none"* ]] || return 1; echo isolated ;;
    rm) [ "$3" = isolated ] ;;
    exec)
      case "$*" in
        *pg_dump*) echo 'SELECT 1;'; [ -z "${FAIL_DUMP:-}" ] ;;
        *pg_database_size*) echo 128 ;;
        *pg_isready*) [ "$2" = isolated ] ;;
        *ON_ERROR_STOP*) [ "$3" = isolated ] && grep -q '^SELECT 1;' && [ -z "${FAIL_RESTORE:-}" ] ;;
        *to_regclass*|*"select exists"*) echo t ;;
        *) return 1 ;;
      esac ;;
    *) return 1 ;;
  esac
}
test_command() {
  ( export SSH_ORIGINAL_COMMAND="warphub-deploy $1"; set +e; source ops/server/warphub-deploy )
}
if AMBIGUOUS=1 test_command backup; then exit 1; fi
if FAIL_DUMP=1 test_command backup; then exit 1; fi
[ -z "$(ls -A "$dir")" ]
test_command backup | grep -Fx 'BACKUP OK'
if FAIL_RESTORE=1 test_command verify-backup; then exit 1; fi
[ ! -f "$dir/.verified" ]
test_command verify-backup | grep '^RESTORE VERIFIED '
test -s "$dir/.verified"
touch "$WARPHUB_TEST_ROOT/root/warphub-backup/require-mirror"
if test_command backup; then exit 1; fi
echo 'Backup command checks passed'
