#!/bin/sh
set -eu
umask 077
cd "$HOME/classroom"
exec 9>start.lock
flock -w 90 9 || { echo '等待其他启动操作超时。' >&2; exit 1; }

ctl() { current/venv/bin/supervisorctl -c supervisord.conf "$@"; }
if ! ctl pid >/dev/null 2>&1; then
    current/venv/bin/supervisord -c supervisord.conf 9>&-
fi
for service in ai web; do
    state=$(ctl status "$service" || :)
    case "$state" in
        *STOPPED*|*EXITED*|*FATAL*) ctl start "$service" ;;
    esac
done

for attempt in $(seq 1 45); do
    if ctl status ai web >/dev/null 2>&1 &&
       curl -fsS --max-time 2 http://127.0.0.1:18084/api/v1/health >/dev/null 2>&1 &&
       curl -fsS --max-time 2 http://127.0.0.1:18083/ >/dev/null 2>&1; then
        ctl status ai web
        echo '软工服务器上的课堂系统已就绪。'
        exit 0
    fi
    sleep 1
done
ctl status ai web >&2 || :
echo '启动超时，请查看 ~/classroom/logs/web.log 和 ~/classroom/logs/ai.log。' >&2
exit 1
