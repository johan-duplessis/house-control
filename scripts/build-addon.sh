#!/usr/bin/env bash
# Builds the web UI and copies it into the Home Assistant add-on (house_control/www).
# Home Assistant builds the add-on's image from that folder alone, so the built UI is committed.
set -euo pipefail
cd "$(dirname "$0")/.."
( cd web && npm ci --no-audit --no-fund && npx vite build )
rm -rf house_control/www
cp -R web/dist house_control/www
echo "house_control/www is up to date. Bump the version in house_control/config.yaml before committing."
