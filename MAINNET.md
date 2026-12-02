# Netquill on Elysium mainnet

| | |
|---|---|
| Vault | 0x998623e312a8ED971A21FB06d5eFe93AD975c923 (1 December 2026, not audited) |
| Owner and fee recipient | 0xF4932AB0A5b0C19DD75da1049194522974EE9A22 (2-of-2 Safe) |
| USDC | 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65 |
| Limits | 1,000 USDC per account, 20,000 USDC total |

On the server:

- Go live: `bash /opt/netquill/app/deploy/go-live.sh` (hidden prompt for the operator key)
- Back to demo: `bash /opt/netquill/app/deploy/go-live.sh demo`
- Logs: `sudo journalctl -u netquill -f`

From the PC, push code: `powershell -ExecutionPolicy Bypass -File deploy\update-vps.ps1`

The operator wallet must not be a Safe owner or the deploy wallet. Keep HYPE in it: without gas, automatic
settlement for sellers stops. Back up /opt/netquill/app/data (it holds the latest vouchers).

## Backups

Every 5 minutes to `/var/backups/netquill` (48 hours of changes, then daily for 30 days).

- List: `sudo bash /opt/netquill/app/deploy/restore.sh`
- Restore the newest: `sudo bash /opt/netquill/app/deploy/restore.sh latest`
- Check: `systemctl list-timers netquill-backup.timer`

These are on the same server. Keep a copy elsewhere too.
