#!/bin/sh
# Only called inside the synthetic replay container, as OS postgres.
set -eu
test "$(id -un)" = postgres
test ! -e /tmp/rw-native-backup
test ! -e /tmp/rw-native-hba.original
cp -p /etc/postgresql/pg_hba.conf /tmp/rw-native-hba.original
cleanup() {
  cp -p /tmp/rw-native-hba.original /etc/postgresql/pg_hba.conf
  pg_ctl -D /var/lib/postgresql/data reload >/dev/null
  rm -f /tmp/rw-native-hba.original
}
trap cleanup EXIT
# Exact local OS identity; never change TCP authentication or database role grants.
printf '\nlocal replication postgres peer\n' >> /etc/postgresql/pg_hba.conf
pg_ctl -D /var/lib/postgresql/data reload >/dev/null
sleep 1
pg_basebackup -h /var/run/postgresql -U postgres --no-password -D /tmp/rw-native-backup -Fp -X stream -c fast --manifest-checksums=SHA256
pg_verifybackup /tmp/rw-native-backup
tar -C /tmp/rw-native-backup -cpf /tmp/rw-native-backup.tar .
sha256sum /tmp/rw-native-backup.tar
