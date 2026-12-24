#!/bin/sh
# Closes the way to private addresses, gives up all rights, and starts Wanderful. If the first does not work, nothing starts.
set -eu
iptables -F OUTPUT
iptables -A OUTPUT -o lo -j ACCEPT
# Answers to the server in front.
iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED -j ACCEPT
for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3; do
  iptables -A OUTPUT -d "$net" -j REJECT
done
if grep -qv ' lo$' /proc/net/if_inet6 2>/dev/null; then
  echo "This container has IPv6, which is not closed. Switch it off, as in compose.yaml." >&2
  exit 1
fi
export HOME=/home/bun
exec setpriv --reuid=bun --regid=bun --clear-groups --inh-caps=-all --bounding-set=-all --no-new-privs bun src/main.ts --no-open
