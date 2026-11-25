#!/bin/sh
# Fails when the image runs as root or holds a .env file. Usage: check-image.sh <image>
set -eu

image="${1:?Usage: check-image.sh <image>}"

user="$(docker image inspect --format '{{.Config.User}}' "$image")"
case "$user" in
  ""|0|root|0:*|root:*) echo "The image runs as root (USER is '${user}')"; exit 1 ;;
esac

found="$(docker run --rm --entrypoint sh "$image" -c "find / -xdev \( -name '.env' -o -name '.env.*' \) -not -path '/proc/*' 2>/dev/null || true")"
if [ -n "$found" ]; then
  echo "The image holds env files:"
  echo "$found"
  exit 1
fi

echo "The image runs as '$user' and holds no .env file"
