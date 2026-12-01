#!/usr/bin/env bash
set -euo pipefail

if ! command -v ipfs >/dev/null 2>&1; then
  echo "Kubo CLI (ipfs) is required." >&2
  exit 1
fi

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
export IPFS_PATH="$tmp_dir/ipfs-repo"
ipfs init >/dev/null

printf 'milestone criteria v1\n' >"$tmp_dir/criteria.txt"
cid_original="$(ipfs add --only-hash --cid-version=1 -Q "$tmp_dir/criteria.txt")"

printf 'milestone criteria v2\n' >"$tmp_dir/criteria.txt"
cid_modified="$(ipfs add --only-hash --cid-version=1 -Q "$tmp_dir/criteria.txt")"

if [[ "$cid_original" == "$cid_modified" ]]; then
  echo "FAIL: modified content produced the same CID ($cid_original)." >&2
  exit 1
fi

printf 'PASS: changed content produces a different CID.\nOriginal: %s\nModified: %s\n' \
  "$cid_original" "$cid_modified"
