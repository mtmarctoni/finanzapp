# Database changes

A new column, a new table, or one that goes away: this page says how such a
change reaches production. GitHub tries it on a copy, the owner says yes with a
button, and only then the new version of the app goes live.
[The design](superpowers/specs/2026-12-26-database-changes-design.md) says why it
works this way.

1. A pull request adds a file to `db/migrations/`. CI tries it on invented rows.
2. The owner merges. The workflow **Database** tries the file on a copy of
   production and writes a page.
3. The owner reads the page and approves.
4. The workflow makes a restore point: Neon keeps everything as it is at that
   moment. Then it runs the file on production.
5. The new version goes live.

Without a new file there is no page and no button. The new version goes live by
itself.

A check runs around every file. It compares all old rows before and after the
file. If a row or a value is gone or different, it undoes the file. The same
script does this on your computer, in CI, on the copy and in production.

## Write the file

Name it like `20270104_add_note.sql`: a date, then lower-case letters, digits and
underscores. Files run in the order of their names, so take a date after the
newest file.

- Write plain SQL. A file runs once, in one transaction. So it needs no `BEGIN`,
  no `COMMIT` and no `IF NOT EXISTS`.
- `VACUUM`, `CREATE INDEX CONCURRENTLY` and commands of `psql`, such as `\d`, do
  not work in it.
- `setval` is refused, because Postgres does not undo it. There is
  [another way](#set-a-counter).
- It may take up to 30 seconds. The app waits while it runs.
- The file and the page about it are public. Never write a real value in it.
- Give a new table a row in `scripts/db/every-table.ts`, and a new column a value.
  CI tries the next change on these rows. `pnpm reset:test` fails when a table has
  no row.
- Never edit a file that ran in production, not even a comment. Write a new one.

### One pull request or two

The version that is live works during the change and for a minute after it. It must
also work when you go back to it later. So a change never takes away what that
version needs:

| To do                               | How                                                                                                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a column, a table or an index   | One pull request. A new column is empty or has a default, because the live version still saves entries without it                                         |
| Remove one                          | Two pull requests. First the app stops using it. When that is live, the second one removes it and announces that                                          |
| Rename one, or change what it holds | Two pull requests, with a trigger between them. See [A column with another name](#a-column-with-another-name)                                             |
| Make a rule stricter                | Two pull requests, unless the live version already follows the rule. First the app follows it, then the rule goes in. The trial says if old rows break it |
| Correct old values                  | One pull request with a file that announces it. The app does not have to change                                                                           |

### A column with another name

For a few minutes the old and the new version both save entries, and later you may
go back to the old one. So both columns stay the same until the second pull
request. A trigger does that, whichever version saves.

**The first pull request** adds the new column, without a default. The app uses only
the new one from then on:

```sql
ALTER TABLE finance_entries ADD COLUMN comercio TEXT;
UPDATE finance_entries SET comercio = detalle2;

CREATE FUNCTION same_comercio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.comercio := coalesce(NEW.comercio, NEW.detalle2);
  ELSIF NEW.detalle2 IS DISTINCT FROM OLD.detalle2 THEN
    NEW.comercio := NEW.detalle2;
  END IF;
  NEW.detalle2 := NEW.comercio;
  RETURN NEW;
END $$;
CREATE TRIGGER same_comercio BEFORE INSERT OR UPDATE ON finance_entries
  FOR EACH ROW EXECUTE FUNCTION same_comercio();
```

**The second one,** when that version is live, takes the old column away:

```sql
-- removes: finance_entries.detalle2
-- Stops the file when a value is not in the new column.
ALTER TABLE finance_entries ADD CHECK (comercio IS NOT DISTINCT FROM detalle2);
DROP TRIGGER same_comercio ON finance_entries;
DROP FUNCTION same_comercio();
ALTER TABLE finance_entries DROP COLUMN detalle2;
```

On the page, **On purpose** then says that the old column has a value in many rows.
That is fine here: the file stops when one of them is not in the new column.

If the new column holds something else, for example cents and not euros, every line
that copies or compares a value also converts it.

### Announce what changes or goes away

When a file changes or removes old data on purpose, it says so. Each announcement
is a line of its own:

```sql
-- removes: recurring_records.detalle3
-- removes: crypto_wallets
-- removes rows: safebox_movements
-- changes: finance_entries.detalle1
```

The check leaves out exactly that and still compares everything else. A file that
announces `detalle1` and also changes `detalle2` is stopped. An announcement that
is not true stops it too, for example when the column is still there afterwards.

A file cannot remove rows from a table and also add rows to it. Use two files.

### Try it on your computer

```bash
pnpm db:migrate   # runs the new files on the local database, with the check
pnpm db:status    # lists every file: done, new, changed or gone
```

After the first run the file counts as done. When you edit it again,
`pnpm db:migrate` stops, because the file is not the one that ran. Then use
`pnpm db:reset`: it builds the local database again from all files.

## In the pull request

The description says which row of the table above the change is. Two jobs try it:

- **Browser tests** (CI) first builds the database of the version that is live,
  with invented rows. It runs the new files there, and then the database tests of
  the live version. So these mistakes fail before the merge: a new column that
  must have a value and gets none, and a column that goes away while the live version
  still uses it. The second one is found only where a database test uses that column.
  So look for its name in the code too.
- **Preview database** runs the new files on the database that all previews share,
  so that the preview of the pull request works. Its rows are invented.

If you edit the file after it ran on the preview database, that job stops with
"changed after it ran here". Then repair that database by hand, in the SQL editor
of Neon: undo what the file did there, remove its line from the list, and run the
job again.

```sql
DELETE FROM schema_migrations WHERE name = '20270104_add_note.sql';
```

## After the merge: the page and the button

This part is for the owner. An agent may prepare everything, but it never
approves. It gives you the link and waits.

1. Open [Actions, Database](https://github.com/mtmarctoni/finanzapp/actions/workflows/database.yml)
   and the run that waits.
2. Read the page below the picture of the jobs:

   ```
   20270104_add_note.sql
     Old rows       all kept, none changed, except what the file announces, in 11 tables
     New            column finance_entries.nota text
     Goes away      column recurring_records.detalle3
     On purpose     removes recurring_records.detalle3, which has a value in 0% of the rows
     done

     Structure      the same as the files
   ```

3. Press **Review deployments** and choose `database-write`. Then press **Approve
   and deploy**, or **Reject**.

Look at **On purpose** first. It names all old data that the file changes or
removes. If it says 100% and you expected a few rows, press **Reject**.

Press **Reject** also in these two cases:

- Something goes away, and the version that is live still uses it. That can be so
  after you went back to an older version.
- The page is some days old and announces something. It shows the rows of the day of
  the trial. [Start it again](#when-it-stops), and you get a new page.

What happens then:

- **After a yes** come the restore point, the change and the new version, in a few
  minutes. Save nothing in the app until then. The restore point is made some seconds
  before the change, so it does not have what is saved in between.
- **After a no** nothing changes, and the old version stays live. The file is still
  on `main`, so the next merge asks again. To end that, take the file out with a
  pull request.

The button waits up to 30 days. While it waits, no other version goes live, because
later versions are built on top of this one.

The check knows if old data is still there. It does not know if new data is right,
for example a new column that is filled with the wrong value. Only the SQL on the
page says that.

## When it stops

The run is red, and the old version of the app stays live. Production is as it was.
With two new files there is one exception: when the second one is stopped, the first
one stays.

| The page says                                                      | What to do                                                                                                                       |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `Stop`, and old rows, a column or a table are gone or not the same | The file does something that it does not announce. Correct the file, or announce it                                              |
| `Stop  the file announces ... but ...`                             | Correct the announcement                                                                                                         |
| `undone:` and a code in brackets, such as `(error 23502)`          | The words before the code say which kind of row does not fit. Correct these rows in the file first, or give the column a default |
| `undone: error ...` and only a code                                | Look the code up in the [list of Postgres](https://www.postgresql.org/docs/15/errcodes-appendix.html), or see the whole message  |
| `the counter of ... is behind its rows`                            | The file built a table again, and the numbers of new rows would start at 1. [Set the counter](#set-a-counter) in the file        |
| `it took too long`                                                 | The file ran for more than 30 seconds. Make it smaller, or split it                                                              |
| `a table was in use for too long`                                  | Something else held a table for ten seconds. Start it again                                                                      |
| `no connection to the database, or it ended`                       | Start it again                                                                                                                   |
| `production could not be copied`                                   | Start it again. If it stays, the role that can only read lacks a right, see [Keys and settings](#keys-and-settings)              |
| `production would not have the structure of the files`             | Someone changed production by hand, or changed a file. The lines below it name the difference. A new file brings both together   |
| `... changed after it ran here`                                    | Put the old text of that file back, and write a new file                                                                         |
| `... ran here, but the folder does not have it`                    | Put that file back                                                                                                               |
| `no restore point`                                                 | Nothing ran. Neon allows ten branches in a project, so delete an old one if there are ten. Then start it again                   |

**Start it again:** on the page of the run, press **Re-run jobs** and then **Re-run
all jobs**. Or press **Run workflow** on the page of the workflow. This is safe also
when the connection ended in the middle. A file and its line in the list are saved
together, so a file that ran does not run again.

### See the whole message

The page is public. So it shows only the code of an error, and only the names of
things that differ. The rest can hold a real value. To see it, run the same trial
on your own computer with the newest daily copy. It needs only Docker, and it does
not connect to production:

```bash
SHOW_ERRORS=yes scripts/db/change/trial.sh ~/path/to/the-newest-copy.dump
```

Never paste the answer where others can read it.

### Set a counter

A counter gives every new row its number. When a file builds a table again, the
counter starts at 1, and a new row would get a number that is in use. This sets it
to the next free one:

```sql
DO $$ BEGIN
  EXECUTE format('ALTER TABLE entry_changes ALTER COLUMN id RESTART WITH %s',
                 (SELECT coalesce(max(id), 0) + 1 FROM entry_changes));
END $$;
```

### Correct a file that production refused

The file is on `main`, but production did not run it. So a new pull request may
still correct it or take it out. This is the only time when a file on `main`
changes, and CI writes a warning about it. If the file did run in production after
all, the trial stops with "changed after it ran here".

The preview database did run the old text, so repair it as described
[above](#in-the-pull-request). On your computer, use `pnpm db:reset`.

## Ways back

| When                             | What to use                                                                                                        | What you lose                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| During the change                | Nothing. It undoes itself                                                                                          | Nothing                                        |
| Up to 6 hours after it           | [Go back to a minute](#go-back-to-a-minute). Neon puts the whole database back                                     | What was saved after that minute               |
| Up to 29 days after it           | [The restore point](#bring-single-rows-back), a branch in Neon with everything from some seconds before the change | Nothing. Only the rows that you want come back |
| Later                            | [The daily copy](#bring-single-rows-back), a file on the owner's computer                                          | What was saved after that copy                 |
| When the project in Neon is gone | [A new database](#start-again-in-a-new-database) with the newest daily copy                                        | What was saved after that copy                 |

### Go back to a minute

Use this when much is wrong and it happened a short time ago.

1. **First the app.** In Vercel, open the project and press **Instant Rollback** on
   the tile of the production deployment. The new version may need what the change
   added.
2. **Then the database.** In Neon, choose the project and its main branch, then
   **Postgres database** and **Backup & Restore**. Below **From history**, choose the
   minute before the change. Look at the rows of that minute with **Time Travel
   Assist**. Then press **Next** and **Restore**. The address stays the same. Neon
   keeps the state of now as a branch with `_old_` in its name. An API key that you
   revoked after that minute works again: revoke it once more in Perfil > Claves API.
3. **Then the code.** Production has forgotten the file, but `main` still has it. Take
   the change out with a pull request before you merge anything else. Otherwise the
   next merge asks for the same change again.
4. **Vercel again.** After a rollback, new versions do not go live by themselves. When
   the pull request of step 3 is merged, press **Manage** on the same tile, choose
   the new deployment, and press **Confirm**.

### Bring single rows back

Use this when only some rows or one column are wrong, or when the 6 hours are over.
The rows are real, so all of this happens on the owner's computer, in a folder
outside the repository.

1. **Get a file with the old state.** The daily copy is such a file. For a restore
   point, choose its branch in Neon, which is called `before-`, the name of the file
   and the time. Press **Computes** and **Add a compute**. **Connect** then shows its
   address; turn **Connection pooling** off. With that address in `DATABASE_URL`:

   ```bash
   docker run --rm -e DATABASE_URL postgres:15-alpine \
     sh -c 'pg_dump -Fc --no-owner --no-privileges "$DATABASE_URL"' > old.dump
   ```

2. **Look into it,** in a database that has no network and is gone afterwards:

   ```bash
   docker run -d --rm --name old --network none -e POSTGRES_HOST_AUTH_METHOD=trust \
     postgres:15-alpine
   docker exec old sh -c 'until pg_isready -q -h 127.0.0.1; do sleep 1; done'
   docker exec -i old pg_restore -U postgres -d postgres --no-owner --no-privileges \
     --exit-on-error < old.dump
   docker exec -it old psql -U postgres
   docker rm -f old
   ```

3. **Write the repair** as a file like any other, with its announcements, but never
   in the repository. Copy `scripts/db/change` and `db/migrations` into a private
   folder, with the same paths, and add the file there.
4. **Try it** on a new copy of production, made like the file of step 1:

   ```bash
   SHOW_ERRORS=yes scripts/db/change/trial.sh production.dump
   ```

5. **Run it,** after the owner has read the page of step 4 and said yes. First make a
   restore point: a new branch of the main one in Neon. Then, with the address of
   production in `DATABASE_URL`:

   ```bash
   docker run --rm -v "$PWD:/repo:ro" -e DATABASE_URL postgres:15-alpine \
     bash /repo/scripts/db/change/run.sh
   ```

6. **Take its line out of the list,** because `main` does not have this file. Without
   this, the next change stops.

   ```sql
   DELETE FROM schema_migrations WHERE name = '20270110_bring_rows_back.sql';
   ```

7. Delete the dumps, the private folder and the compute of step 1.

### Start again in a new database

Use this when the project in Neon is gone. The app gets the new address last, because
the copy can be older than the app.

1. **Restore the newest daily copy** into a new project in Neon. Choose Postgres 15,
   because the scripts cannot copy a newer one. With its address in `DATABASE_URL`,
   without `-pooler`:

   ```bash
   docker run --rm -i -e DATABASE_URL postgres:15-alpine \
     sh -c 'pg_restore -d "$DATABASE_URL" --no-owner --no-privileges --exit-on-error' \
     < copy.dump
   ```

2. **Revoke every API key,** in the SQL editor of Neon. Otherwise a key that you
   revoked after the copy works again:

   ```sql
   UPDATE api_keys SET is_active = false;
   ```

3. **Make the role that can only read** again, see
   [Keys and settings](#keys-and-settings).
4. **Replace the old address** in both environments in GitHub and in the daily copy.
   GitHub also needs a key and the id of the new project.
5. **Run the changes that are newer than the copy.** Press **Run workflow** on the page
   of the workflow **Database**. If it finds one, approve it
   [as after a merge](#after-the-merge-the-page-and-the-button). Without this step the
   app can go live and miss a table: its check is still green from the old database.
6. **Then the app.** Put the new address into Vercel and deploy again. In Perfil >
   Claves API, make a new key for the iPhone and for each agent.

Another Postgres than Neon takes the copy in the same way, but the app cannot use it
yet: `@vercel/postgres` speaks only with Neon. So the app first needs another driver,
for example `pg`. And `restore-point.sh` needs another way before the next change.

## Keys and settings

The owner puts every key in its place. An agent never asks for one in a chat. All
addresses are the direct ones, without `-pooler` in the name.

| Where                                | Name                   | What it is                                                  |
| ------------------------------------ | ---------------------- | ----------------------------------------------------------- |
| GitHub, environment `database-read`  | `DATABASE_READ_URL`    | Production, with the role that can only read                |
| GitHub, environment `database-write` | `DATABASE_WRITE_URL`   | Production, with the role that owns the tables              |
|                                      | `NEON_API_KEY`         | A Neon key for this one project. It makes the restore point |
|                                      | `NEON_PROJECT_ID`      | The project in Neon                                         |
| GitHub, repository secret            | `PREVIEW_DATABASE_URL` | The database that all previews share                        |
| Vercel, Deployment Checks            | `database`             | A new version goes live only when this job is green         |

- `DATABASE_READ_URL` and `DATABASE_WRITE_URL` name the same host and the same
  database. If the first one names another database, the trial can miss a change.
- Both environments allow only the branch `main`.
- `database-write` has the owner as **Required reviewer**. **Prevent self-review** is
  off, because the owner merges and approves. **Allow administrators to bypass
  configured protection rules** is off too.
- In Vercel, only the environment Production has the address of production.

**The role that can only read.** Make it while signed in as the role that owns the
tables. The last two lines give it the right to read tables that come later:

```sql
CREATE ROLE finanzapp_read LOGIN PASSWORD '...';
GRANT USAGE ON SCHEMA public TO finanzapp_read;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO finanzapp_read;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO finanzapp_read;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO finanzapp_read;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO finanzapp_read;
```

**A new password.** Reset it in Neon, and put the new address into the secret of the
table. For the role that owns the tables, also deploy the app again in the same
minute: Vercel gets the new password from Neon, but the version that is live keeps
the old one.

**When a version must go live without the check,** for example because GitHub is
down, open its deployment in Vercel and press **Force Promote**. That is safe only
when it has no database change.

## The scripts

All of them are in `scripts/db/change/`. They need only `bash` and `psql`, and the
jobs with a key install no packages of the app.

| File                                                       | What it does                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `run.sh`                                                   | Runs the new files on one database. `new` and `status` only list them                 |
| `one-file.sql`, `before.sql`, `after.sql`, `structure.sql` | One file with its check, in one transaction                                           |
| `trial.sh`                                                 | The copy of production, the change on it, the comparison with the files, and the page |
| `restore-point.sh`                                         | The branch in Neon                                                                    |
| `test/`                                                    | Their tests, on a throwaway Postgres: `pnpm test:change`                              |

A database keeps the list of the files that ran there in the table
`schema_migrations`: the name, the checksum of the text, and the time. An empty
database gets this table by itself. A database with tables and without the list is
refused, because nobody can tell what ran there.
