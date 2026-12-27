#!/usr/bin/env bash
# Encrypted backup of the token usage database to an external drive.
# Only encrypted archives and their checksum files are written there.
#
#   backup.sh                    dump, encrypt, read back, keep the newest 14
#   backup.sh init               create the passphrase file if there is none
#   backup.sh decrypt <archive>  write the decrypted dump (pg_restore format) to standard output
#
# The connection comes from PGHOST, PGPORT, PGUSER, PGDATABASE and PGPASSWORD in $TOKEN_USAGE_BACKUP_ENV.
set -euo pipefail
umask 077

HOME_DIR=${TOKEN_USAGE_HOME:-$HOME/token-usage}
MOUNT=${TOKEN_USAGE_BACKUP_MOUNT:-/mnt/external}
DEST=$MOUNT/token-usage
ENV_FILE=${TOKEN_USAGE_BACKUP_ENV:-$HOME_DIR/backup.env}
PASSFILE=${TOKEN_USAGE_BACKUP_PASSFILE:-$HOME_DIR/backup-passphrase}
PG_BIN=${TOKEN_USAGE_PG_BIN:-/usr/pgsql-16/bin}
KEEP=14
NAME='token-usage-[0-9]{8}-[0-9]{6}\.dump\.gpg'
TMP=

fail() { echo "token-usage-backup: $*" >&2; exit 1; }
cleanup() { if [[ -n $TMP ]]; then rm -f -- "${TMP:?}"; fi; }
trap cleanup EXIT

# No cached passphrase: every decryption must work from the file alone.
crypt() { gpg --batch --quiet --no-tty --pinentry-mode loopback --no-symkey-cache --passphrase-file "$PASSFILE" "$@"; }
sha_of() { sha256sum < "$1" | cut -d' ' -f1; }

backup() {
  mountpoint -q "$MOUNT" || fail "$MOUNT is not a mount point (drive not connected?), nothing written"
  [[ -s $PASSFILE ]] || fail "no passphrase file at $PASSFILE (run: $0 init)"
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
  mkdir -p "$DEST"
  local name archive sum old
  name=token-usage-$(date +%Y%m%d-%H%M%S).dump.gpg
  archive=$DEST/$name
  TMP=$archive.tmp
  "$PG_BIN/pg_dump" -Fc --no-owner --no-acl | crypt --symmetric --cipher-algo AES256 > "$TMP" || fail "writing $name failed"
  sum=$(sha_of "$TMP")
  mv -f -- "$TMP" "$archive"
  TMP=
  sync
  # Read it back from the drive: same bytes, decrypts, and every table can be read.
  if [[ $(sha_of "$archive") != "$sum" ]] || ! crypt --decrypt "$archive" | "$PG_BIN/pg_restore" -f /dev/null; then
    rm -f -- "${DEST:?}/${name:?}"
    fail "$name failed verification, removed"
  fi
  printf '%s  %s\n' "$sum" "$name" > "$archive.sha256"
  # Only names of exactly the archive pattern are ever removed.
  while IFS= read -r old; do
    rm -f -- "${DEST:?}/${old:?}" "${DEST:?}/${old:?}.sha256"
  done < <(find "${DEST:?}" -maxdepth 1 -type f -printf '%f\n' | { grep -Ex "$NAME" || true; } | LC_ALL=C sort -r | tail -n "+$((KEEP + 1))")
  echo "token-usage-backup: $name $(stat -c %s "$archive") bytes, verified"
}

case ${1:-} in
  "") backup ;;
  init)
    [[ ! -s $PASSFILE ]] || { echo "token-usage-backup: passphrase file exists, kept"; exit 0; }
    head -c 48 /dev/urandom | base64 -w 0 > "$PASSFILE"
    echo "token-usage-backup: passphrase written to $PASSFILE" ;;
  decrypt) crypt --decrypt "${2:?usage: $0 decrypt <archive>}" ;;
  *) fail "unknown command: $1" ;;
esac
