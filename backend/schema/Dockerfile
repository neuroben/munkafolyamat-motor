FROM node:26-alpine
RUN apk add --no-cache postgresql-client
WORKDIR /schema
COPY . .
ENV SCHEMA_PSQL_DIRECT=true
CMD ["node", "migrate.mjs", "--apply"]
