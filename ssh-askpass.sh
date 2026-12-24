#!/bin/sh
[ -z "$SSH_ASKPASS_PROMPT" ] || exit 1
export ELECTRON_RUN_AS_NODE=1
exec "$PURE_ASKPASS_NODE" -e '
  const socket = require("node:net").connect(process.env.PURE_ASKPASS_PIPE);
  socket.on("error", () => process.exit(1));
  socket.write(process.env.PURE_ASKPASS_TICKET + " " + Buffer.from(process.argv[1]).toString("base64") + "\n");
  socket.pipe(process.stdout);
  socket.on("end", () => { if (!socket.bytesRead) process.exitCode = 1; });
' -- "$1"
