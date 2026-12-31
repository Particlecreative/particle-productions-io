# Bringing CP back from a backup

Every night at 03:30 CP saves its whole database to Dropbox: `CP Panel Backup/Database/cp-YYYY-MM-DD.sql.gz.enc`.
The file is locked. The **recovery key** opens it: Settings → Integrations → Data Backup, super admin only, kept in a password manager.
Files that end in `.sql.gz` (without `.enc`) are from before the lock and open without a key.

## Open the file (any computer with Node 20)

```bash
node backend/src/tools/openBackup.js cp-2027-01-05.sql.gz.enc
```

It asks for the recovery key and writes `cp-2027-01-05.sql.gz`. A wrong key or a damaged file gives an error and leaves nothing behind.

## Put it in an empty database (PostgreSQL 16)

```bash
gunzip -c cp-2027-01-05.sql.gz | psql "$DATABASE_URL" -v ON_ERROR_STOP=1
```

## Start CP on it

1. In `.env`, set `DATA_KEY` to the recovery key. Without it CP runs, but Google, Dropbox, Frame.io, Higgsfield, Monday, BambooHR and
   the two-step login have to be connected again.
2. `JWT_SECRET` can be a new one. Everyone signs in again, and old share links to pictures stop working.
3. Start the services, then check what is locked (numbers only):

```bash
docker compose -f docker-compose.prod.yml exec api node src/tools/vault.js status
```

## Going back to a CP version from before 31 Dec 2026

That version can't read locked connections. Unlock first, then change the version:

```bash
docker compose -f docker-compose.prod.yml exec api node src/tools/vault.js unlock
```
