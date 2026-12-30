# Daily database backup

`backup.sh` saves the whole database every night at 03:30 Seoul time and proves the copy by restoring
it into a small PostgreSQL of its own. Only a copy that came back gets its name in the backup folder.
It also copies the pictures and payment proofs. It never writes to the live database.

## Turn it on

Set these next to the stack's own settings, then start it:

| Setting          | What                                                          |
| ---------------- | ------------------------------------------------------------- |
| `BACKUP_TO`      | Folder for the backups, on **another disk** than the database |
| `BACKUP_FILES`   | The API's `.storage` folder or volume                         |
| `BACKUP_NETWORK` | The stack's network, from `docker network ls`                 |
| `BACKUP_AT`      | Optional. Time of day in Seoul, `03:30` when not set          |

```bash
docker compose --env-file <the stack's env file> -f infra/backup/docker-compose.yml up -d
docker compose -f infra/backup/docker-compose.yml logs backup   # "OK manorg-….dump"
```

`docker ps` shows the container as unhealthy when the last proved backup is over 26 hours old.

**The backups hold everything:** every organization's data, phone numbers, bank details. Keep the
folder private, never in a shared folder and never in git. A copy outside the building (an encrypted
drive taken home, or a private bucket) is what survives a fire or a theft; that step is still open.

## Get data back

Always into a **new** database, so nothing is lost if the wrong file was chosen:

```bash
docker compose -f infra/backup/docker-compose.yml exec backup \
  sh /tmp/backup.sh restore-to /backups/manorg-20261231-033000.dump manorg_restored
```

It refuses a name that exists. Look into the new database first. To use it, point `DATABASE_URL` and
`DATABASE_MIGRATION_URL` at it and restart the API. Keep the old database until everyone is sure.

## Without Docker

`backup.sh run` needs PostgreSQL 16's own programs and `PGHOST`, `PGUSER` and `PGPASSWORD` of the
`postgres` superuser. The app's roles cannot make a backup: row-level security hides rows from them,
and the script refuses.
