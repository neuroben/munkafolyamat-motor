import os

# Base directory for resolving key/cert paths in saml_config.py.
# In the dev container the app lives in /app and keys are mounted at
# /app/kulcs.key + /app/kulcs.crt, hence the default '/'.
SERVER_BASEDIR = os.environ.get('SERVER_BASEDIR', '/')
