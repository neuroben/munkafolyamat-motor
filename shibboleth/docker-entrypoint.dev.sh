#!/bin/sh
# DEV-ONLY entrypoint: generate a throwaway self-signed SP keypair when the
# mounted key files are missing, then start the app.
set -e

if [ ! -f /app/kulcs.key ] || [ ! -f /app/kulcs.crt ]; then
  echo "Generating DEV-ONLY self-signed SP keypair at /app/kulcs.key(.crt)..."
  openssl req -newkey rsa:2048 -new -x509 -days 825 -nodes \
    -subj "/CN=university-flask-sp-dev/O=Munkafolyamat-motor Dev Mock/C=HU" \
    -out /app/kulcs.crt -keyout /app/kulcs.key
  chmod 600 /app/kulcs.key
fi

exec "$@"
