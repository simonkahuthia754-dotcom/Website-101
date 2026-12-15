#!/data/data/com.termux/files/usr/bin/bash
# One-time: pkg + deps. Then run: bash server/termux-setup.sh start
set -e
cd "$(dirname "$0")/.."
case "${1:-setup}" in
  setup)
    pkg install -y nodejs nginx cloudflared git
    cp server/nginx.conf "$PREFIX/etc/nginx/nginx.conf"
    [ -f ~/.lemi.env ] || { echo "export PASSWORD_PEPPER=$(head -c 48 /dev/urandom | base64 | tr -d '/+=\n')" > ~/.lemi.env; echo "Pepper saved in ~/.lemi.env (never change it)"; }
    echo "Done. Next: bash server/termux-setup.sh start" ;;
  start)
    . ~/.lemi.env; termux-wake-lock 2>/dev/null || true
    pkill -f server/node.js 2>/dev/null || true; nginx -s stop 2>/dev/null || true
    nohup node --experimental-sqlite --no-warnings server/node.js > ~/lemi.log 2>&1 &
    nginx
    echo "Lemi up: http://localhost:8080  (HTTPS for others: bash server/termux-setup.sh tunnel)" ;;
  tunnel) exec cloudflared tunnel --url http://localhost:8080 ;;
  admin) [ -n "$2" ] || { echo "usage: bash server/termux-setup.sh admin <username>"; exit 1; }
    node --experimental-sqlite --no-warnings -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.env.HOME+'/lemi-data/lemi.db');const r=d.prepare('UPDATE users SET role=\\'admin\\' WHERE username=?').run(process.argv[1]);console.log(r.changes?'Done: '+process.argv[1]+' is now admin':'No such user')" "$2" ;;
  stop) pkill -f server/node.js; nginx -s stop ;;
esac
