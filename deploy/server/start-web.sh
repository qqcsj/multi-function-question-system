#!/bin/sh
set -eu
cd "$HOME/classroom"
APP_JWT_SECRET=$(cat jwt.secret)
export APP_JWT_SECRET
export AI_SERVICE_BASE_URL=http://127.0.0.1:18084
exec runtime/java/bin/java -Xms64m -Xmx512m -jar current/backend-0.0.1-SNAPSHOT.jar \
  --server.address=127.0.0.1 --server.port=18083
