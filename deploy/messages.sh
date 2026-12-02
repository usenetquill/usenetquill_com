#!/usr/bin/env bash
# Shows messages sent through the contact form. Run on the VPS:  bash /opt/netquill/app/deploy/messages.sh
sudo -u netquill node -e '
const d = JSON.parse(require("fs").readFileSync("/opt/netquill/app/data/db.json", "utf8")).contacts || [];
if (!d.length) console.log("No messages.");
for (const c of d.slice(-30)) console.log(`\n${new Date(c.at).toLocaleString()}  [${c.topic}]  ${c.name} <${c.email}> ${c.company}\n${c.message}`.replace(/[^\x20-\x7e\n\u00a0-\uffff]/g, ""));
'
