#!/bin/sh
set -eu
cd "$HOME/classroom"
APP_JWT_SECRET=$(cat jwt.secret)
export APP_JWT_SECRET
export AI_SERVICE_BASE_URL=http://127.0.0.1:18084
if [ -s current/ai-service.secret ]; then
    AI_SERVICE_API_KEY=$(cat current/ai-service.secret)
    export AI_SERVICE_API_KEY
fi
exec runtime/java/bin/java -Xms64m -Xmx512m -jar current/backend-0.0.1-SNAPSHOT.jar \
  --server.address=127.0.0.1 --server.port=18083
