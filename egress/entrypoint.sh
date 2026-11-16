#!/bin/bash
set -euo pipefail

mode="${EGRESS_MODE:-list}"
core_api="${EGRESS_CORE_API:-http://core:4000/box-api/}"
conf=/tmp/squid.conf

case "$mode" in
  list|open) ;;
  *) echo "EGRESS_MODE muss list oder open sein" >&2; exit 1 ;;
esac

core_re="^$(printf '%s' "${core_api%/}" | sed -e 's/[.[\*^$()+?{|]/\&/g')/[A-Za-z0-9/_-]*(\?[A-Za-z0-9=&_-]*)?\$"

{
  cat /etc/bibu-egress/base.conf
  echo "acl coreapi url_regex ${core_re}"
  echo "http_access allow coreapi !CONNECT"
  cat /etc/bibu-egress/deny.conf
  cat "/etc/bibu-egress/${mode}.conf"
  echo "http_access deny all"
} > "$conf"

exec squid -N -f "$conf"
