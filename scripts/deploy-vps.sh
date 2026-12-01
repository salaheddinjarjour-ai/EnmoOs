#!/usr/bin/env bash
# Deploy the checked-out commit to ENMO's Hostinger VPS (docs/VPS.md): ship the source, build it on
# the server, point /srv/enmo/current at it and restart enmo-api, enmo-worker and enmo-web. Prisma
# migrations run when enmo-api starts. The release before stays on disk for a rollback:
#   ssh <host> /srv/enmo/bin/activate <earlier-release>
#
#   scripts/deploy-vps.sh [ssh-host]        default: $ENMO_VPS_HOST, else enmo-vps
set -euo pipefail

HOST="${1:-${ENMO_VPS_HOST:-enmo-vps}}"
cd "$(git rev-parse --show-toplevel)"

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Commit or stash your changes first: only committed code is deployed." >&2
  exit 1
fi
SHA="$(git rev-parse --short HEAD)"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 "$HOST")

echo "Shipping $SHA ($BRANCH) to $HOST…"
git archive --format=tar HEAD | gzip -1 | "${SSH[@]}" "set -e
  d=/srv/enmo/releases/$SHA
  rm -rf \$d && mkdir -p \$d && tar -xzf - -C \$d
  echo $SHA > \$d/.commit && echo $BRANCH > \$d/.branch
  chown -R enmo:enmo \$d"

echo "Building on the server (about two minutes)…"
"${SSH[@]}" "su - enmo -c '/srv/enmo/bin/build $SHA'"

echo "Switching to $SHA…"
"${SSH[@]}" "/srv/enmo/bin/activate $SHA"

for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null https://api.enmo.marketing/readyz; then
    echo "Live: https://app.enmo.marketing (build $SHA)"
    # Keep the three newest releases; the one before this is the rollback.
    "${SSH[@]}" "cd /srv/enmo/releases && ls -1t | tail -n +4 | xargs -r rm -rf"
    exit 0
  fi
  sleep 4
done
echo "The API didn't answer /readyz within two minutes. Check: ssh $HOST journalctl -u enmo-api -n 50" >&2
exit 1
