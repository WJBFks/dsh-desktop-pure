#!/bin/sh
# Read-only. Only the result line goes back to Pure, never argv or environment.
export LC_ALL=C
installed=missing
if command -v dsh >/dev/null 2>&1; then
  installed=yes
else
  for bin in "$HOME"/.local/bin/dsh "$HOME"/.local/share/pnpm/dsh \
    "$HOME"/.local/share/pnpm-global/bin/dsh "$HOME"/.local/share/.npm-global/bin/dsh \
    "$HOME"/.npm-global/bin/dsh "$HOME"/.nvm/versions/node/*/bin/dsh \
    "$HOME"/.volta/bin/dsh /usr/local/bin/dsh /opt/homebrew/bin/dsh /usr/bin/dsh; do
    if [ -x "$bin" ]; then installed=yes; break; fi
  done
fi

# Check the complete launch path: Node flags and paths containing spaces
# make argv positions in ps unreliable. Keep the DSH entry point specific.
state=unknown
ports=
if processes=$(ps -ww -U "$(id -u)" -o pid=,args= 2>/dev/null) && command -v awk >/dev/null; then
  pids=$(printf '%s\n' "$processes" | awk '
    $1 ~ /^[0-9]+$/ {
      pid = $1
      sub(/^[[:space:]]*[0-9]+[[:space:]]+/, "")
      if ($0 !~ /^([^[:space:]]*\/)?(node|nodejs|bun|dsh|dsh-web)([[:space:]]|$)/) next
      if ($0 !~ /(^|[[:space:]\/])(dsh|dsh-web|@deepseek-ai\/dsh\/[^[:space:]]+)([[:space:]]|$)/) next
      if ($0 !~ /(^|\/)dsh-web([[:space:]]|$)/ &&
          $0 !~ /[[:space:]](--profile[=[:space:]]+)?web([[:space:]]|$)/) next
      hint = 0
      for (i=1; i<=NF; i++) {
        if ($i == "--port" && $(i+1) ~ /^[0-9]+$/) hint = $(i+1)
        if ($i ~ /^--port=[0-9]+$/) hint = substr($i,8)
      }
      print pid ":" hint
    }')
  unset processes
  state=unseen
  for pair in $pids; do
    pid=${pair%:*}
    hint=${pair#*:}
    installed=yes
    state=running
    if [ -r "/proc/$pid/net/tcp" ] && command -v readlink >/dev/null; then
      # Match actual listening sockets by inode, including OS-assigned ports.
      found=$(
        for fd in "/proc/$pid/fd/"*; do
          link=$(readlink "$fd" 2>/dev/null)
          case "$link" in
            socket:*) printf '%s\n' "$link" ;;
          esac
        done | awk '
          NR == FNR { owned[$1]=1; next }
          $4 == "0A" && ("socket:[" $10 "]" in owned) {
            port=substr($2,length($2)-3)
            n=0
            for (i=1;i<=4;i++) n=n*16+index("0123456789ABCDEF",substr(port,i,1))-1
            print n
          }' - "/proc/$pid/net/tcp" "/proc/$pid/net/tcp6" 2>/dev/null
      )
    elif command -v lsof >/dev/null; then
      found=$(lsof -nP -a -p "$pid" -iTCP -sTCP:LISTEN -Fn 2>/dev/null | awk -F: '/^n/ && $NF ~ /^[0-9]+$/ {print $NF}')
    else
      found=
    fi
    # A restricted /proc can hide socket ownership. An explicit positive
    # --port is a candidate only; Pure verifies it before using credentials.
    if [ -z "$found" ] && [ "$hint" -gt 0 ] && [ "$hint" -le 65535 ]; then found=$hint; fi
    for port in $found; do ports="$ports $port"; done
  done
fi
printf 'PURE_DSH_V1 %s %s%s\n' "$installed" "$state" "$ports"
