# Changes to the database, with a button

## Why

A change to the database is a new column, a new table, or one that goes away.
Today it reaches production by hand: a script runs on the owner's computer, and
then the pull request is merged. The order is right. The rest is not:

- **A change got lost.** The five indexes of `20260524_add_indexes.sql` never
  reached production. No data was lost, but nobody noticed for seven months.
- **Production and the tests have different rules.** Take 12.51 € paid from the
  shared account. The app stores half of it, 6.255. The tests keep that, but
  production rounds it to 6.26. When the entry is opened again, it says 12.52 €.
- **The tests save what production refuses.** With production's rules, 44 of the
  63 database tests of that day fail: their entries belong to a user who does not
  exist.
- Production keeps no list of the changes that ran there.
- There is no regular copy of the data outside Neon.
- The documents say that a change runs after the merge. The last two had to run
  before it.

## Goals

- No row and no value is lost or changed unless the owner knew it before.
- The owner says yes once, on a page that tells what will happen. They type no
  command.
- A new version of the app goes live only after its database change.
- What was tried is what runs: the same file, the same script and the same
  version of Postgres.
- Production, the tests and the files have the same structure. A difference is
  noticed at the next change.
- Nothing private in the logs, which are public. No extra cost.

## Non-goals

- No change without the button, not even a small one.
- No automatic way back from a change that ran well and is regretted later. The
  restore point and a recipe are there for that.
- No newer version of Postgres. Version 15 gets fixes until November 2027.
- No ready-made tool, such as Prisma Migrate or Atlas. Our changes are plain SQL
  files, and we found no tool that compares the old rows before and after.
- No tricks for very large tables. Ours are small: saving an entry waits less
  than a second while a change runs.

## Approaches

- **A. The owner presses a button (picked).** They merge, and GitHub tries the
  change on a copy. They see if anything was lost, and they approve. The change
  runs, and only then does the new version go live.
- B. The merge is the yes. The same without the button. It stops only when the
  trial fails. One click less, but nobody looks at a change that passes the trial
  and is still not what the owner wanted.
- C. As today, but tidy. An agent runs the change before the merge, with a script
  in the repository. The least work, but someone must remember it. One change was
  already forgotten.

There is about one change a month, so one more click costs little.

## Design

The owner chose A on 2026-12-26, with four protections: the same state
everywhere, a restore point and a trial before each change, a daily copy outside
Neon, and a fixed order. The owner approved the design on the same day. A few
details were corrected while building it, so this text says what was built.

It was rehearsed on throwaway databases, with production's structure and invented
rows. No real row was read. "Not tried yet" lists what a rehearsal cannot show. The
scripts of the rehearsal are kept with the hand-over, outside the repository.

### 1. What the owner does

1. They merge the pull request.
2. GitHub tells them that a database change waits for a yes. Without a database
   change it stays quiet, and the new version goes live by itself.
3. They open the page, read it, and press **Review deployments**, then
   **Approve and deploy**.
4. The change runs, and the new version goes live.

```
 Database                                                    waiting for you

   trial  passed  --->  change  [ Review deployments ]  --->  database

 20270104_add_note.sql

   Tried on a copy of production     passed
   Old rows                          all kept, none changed, in 11 tables
   New                               column finance_entries.nota (text)
   Goes away                         nothing
   On purpose                        the file announces nothing
   Structure                         the same as the files

   Yes: restore point, then the change, then the new version goes live.
   No:  nothing changes, and the version of now stays live.

   ALTER TABLE finance_entries ADD COLUMN IF NOT EXISTS nota TEXT;
```

The page is public, so it shows names and percentages. It never shows a value, a
number of rows or an address.

| When it does not go well               | What the owner sees                                | Production                                        |
| -------------------------------------- | -------------------------------------------------- | ------------------------------------------------- |
| A row would be lost or changed         | A red run that names the table. There is no button | Not touched                                       |
| They press Reject                      | A red run                                          | Not touched. The next merge asks again            |
| Something differs only in the real run | A red run                                          | The change undoes itself. The restore point stays |
| Neon or GitHub does not answer         | A red run, or nothing yet                          | Not touched                                       |

In all four the old version of the app stays live and works. An urgent fix does
not pass a change that waits, because it is built on top of it. The owner decides
about the change first.

**Repair a file that production refused.** It is on `main`, but not in the list of
production. So a pull request may still correct it or take it out. This is the only
time when a file on `main` changes. If the file did run in production after all,
`trial` sees that it is not the same any more, and stops.

### 2. The check around a change

Every file runs in one transaction, together with a check:

1. Lock every table, and copy it inside the database. When the app is using a
   table, let all of them go and try again, for about ten seconds.
2. Run the file. The app waits meanwhile, so it may take 30 seconds at most.
3. Compare. Every old row must still be there, with the same value in every
   column that it had.
4. If a table, a column, a row or a value is missing or different, undo
   everything and name it. Otherwise note the file as done, and keep the change.

New columns, new tables and new rows are no problem. 800 and 800.00 count as the
same value. 5.005 and 5.01 do not. A column with a new type must be the same in the
old type and in the new one: as whole numbers, 1 and 1.4 would be the same.

In the rehearsal it gave the right answer for 23 of 23 changes. It let 10 good
ones through. It stopped 13 bad ones, for example amounts that lose their cents,
one changed character, and a table that is emptied inside a block of code. With
5,000 entries the change and its check took 0.2 seconds. An entry that was saved
during a change waited for its end, and was then stored.

A file cannot end the transaction itself (`COMMIT`), and it cannot hold a command
for `psql` (a line that starts with a backslash). Its text goes to Postgres as one
block, so both are an error, and the change is undone. A file with `setval` does not
run at all. Postgres does not undo that, so after a stop a counter could be behind
its rows, and the app could not save any.

### 3. What a file changes on purpose

Sometimes old data has to change or go. Then the file says so, in a line of its
own:

```sql
-- removes: recurring_records.detalle3
-- removes: crypto_wallets
-- removes rows: safebox_movements
-- changes: finance_entries.detalle1
```

The check leaves out exactly that and still compares everything else. A file that
announces `detalle1` and also changes `detalle2` is stopped.

The page shows every announcement with a percentage: "changes
finance_entries.detalle1 in 14% of the rows", or "removes
recurring_records.detalle3, which has a value in 0% of the rows". So the owner
sees at once when 100% stands where they expected a few rows.

### 4. One script for every database

A new script runs the new files on one database, oldest first, each with its
check. It needs only `psql` and `bash`, and both are in the image
`postgres:15-alpine`. It replaces `scripts/db/cli.ts`.

| Where                    | How it reaches the database                        |
| ------------------------ | -------------------------------------------------- |
| On a computer, and in CI | `pnpm db:migrate`, inside the local container only |
| Preview                  | A job of the pull request                          |
| The copy of production   | The job `trial`, in a container without network    |
| Production               | The job `change`, after the button                 |

Two things get safer with that. `pnpm db:migrate` can no longer reach production
at all. The commands that write invented rows, `db:seed` and `reset:test`, work only
on the local database too. And none of the app's packages, about 850, runs next to
the key to the data: the jobs with a key install no packages.

On an empty database the script makes the list `schema_migrations` itself. It
stops when there are tables but no list, as the runner does today. It also stops
when a file of the list has changed since it ran, or is gone.

The script prints only names, percentages and the code of an error, such as
`22P02`. Everything else that Postgres says goes to a file that is never shown,
because it can hold values or the address of the database. The rehearsal had files
that print rows, warn with a value and fail with a value, and connections that
fail. Nothing private came out.

To see the whole message, run the same trial on your own computer with the newest
daily copy. There it is shown.

### 5. The workflow `database.yml`

It runs on every push to `main`, one run at a time. A run that waits for the button
is never cancelled by a newer one. It can also be started by hand, for example after
Neon was down.

1. **`trial`** has the key of a role that can only read. It compares the list in
   production with the files. With nothing new it ends here, in seconds.
   Otherwise it copies production into a throwaway Postgres 15 and runs the
   script there. Then it builds a second database from the files alone. Both must
   have the same tables, columns, rules, indexes, triggers and functions. The order
   of the columns does not count. It writes the page of part 1.
2. **`change`** waits for the button. Then it makes the restore point and runs the
   same script, from the same commit, on production. Without a restore point the
   change does not run.
3. **`database`** always runs. It is green when there was nothing to do or when the
   change went well, and red in every other case.

Vercel builds the new version at once, but gives it the address of the app only
when `database` is green. This is the setting Deployment Checks. Vercel says that
every project connected to GitHub has it. In an emergency the owner can still put a
version live by hand in Vercel. That is safe only when it has no database change.

The copy of the real data lives in the memory of a GitHub machine for a few
seconds and is gone with it. It is never saved as a file of the run.

### 6. The order

The version that is live works during the change and for a minute after it. It
must also work when the owner goes back to it later. So a change never takes away
what the live version needs:

| To do                               | How                                                                                                                                                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a column, a table or an index   | One pull request. A new column is empty or has a default, because the live version still saves entries without it                                                                                                           |
| Remove one                          | Two pull requests. First the app stops using it. When that is live, the second one removes it, with `-- removes:`                                                                                                           |
| Rename one, or change what it holds | Two pull requests. The first adds the new column, copies the values, and adds a trigger that keeps both the same, whichever version saves. The app uses only the new one. The second removes the trigger and the old column |
| Make a rule stricter                | First the app follows the rule, then the rule goes in. The trial says if old rows break it                                                                                                                                  |
| Correct old values                  | A file with `-- changes:`. The app does not have to change                                                                                                                                                                  |

### 7. Before the merge

In CI a new file meets only empty tables today. A file with
`ADD COLUMN nota TEXT NOT NULL` passes there and fails in production, because
rows exist. So the job `e2e-tests` changes:

1. Build a second database from the files that are the same on `main` and in the
   pull request, with the test rows of `main`. Every table must have a row. Until
   now seven of the eleven tables had none, so the test rows grow.
2. Run the other files of the pull request, with the check. If one of them is
   already on `main`, a note says that this is right only when production refused it.
   Then the live version is not `main` but the one before that file, and steps 1
   and 3 use that one.
3. When step 2 ran a file: run the database tests of the live version. As far as
   they reach, they show that it still works after the change. A removal that comes
   too early fails here.
4. Go on as today with the rows of the pull request, the build and the browser
   tests. New: its own database tests run too, about 90. CI skipped them until now.

A second small workflow runs the new files on the preview database, so that the
preview of the pull request works. It does not run for forks and Dependabot. All
pull requests share this database, and its data is invented. So a file of the list
that the branch does not have is no problem there: it belongs to another pull
request. If a file changes after it ran there, the job stops and says so, and an
agent repairs the preview database by hand.

### 8. Ways back

| When                   | How to get the data back                                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| During the change      | Nothing to do. It undoes itself                                                                                                                                         |
| Up to 6 hours after it | Neon puts the whole database back to any minute. The address stays the same, and Neon keeps the state from before                                                       |
| Up to 29 days after it | The restore point, a branch in Neon called `before-` and the name of the file. It holds everything as it was some seconds before the change. Copy the rows back from it |
| Later, or without Neon | The daily copy                                                                                                                                                          |

**The daily copy.** Once a day a job on the owner's computer copies the whole
database with the role that can only read. It restores the copy into a throwaway
database and compares the number of rows in every table. Only then does it keep the
copy, one file a day. None is deleted, because a year of copies is small.

The owner chose this place on 2026-12-27. It gives the data to nobody else. But
there is no copy while the computer is off. So the job tries every hour, and the
copy of the day is made soon after the computer is on again. After three days
without one it shows a message. The other choice was a private GitHub repository:
that works every day, but whoever gets into that account could read the data.

A recipe in the documents says how to use each way back, step by step.

### 9. The same state everywhere

Once, in production, with the owner's yes:

1. Run the lost file of May.
2. Write the list `schema_migrations`, with every file that ran there.
3. Make the role that can only read.

An agent does this like the last two changes: a backup, a trial on a copy on the
owner's computer, one transaction, and a comparison of all rows before and after.
On the copy the file described below runs too. After it, the copy must have the
structure of the files. So the list cannot name a file that left something out.

The preview database has its list already, and its test user has the id that the
test sign-in uses. When the app itself made that user, it had another one, and the
rule "every entry belongs to a user" would refuse its entries. The sign-in code does
not change. This database is a Postgres 17, so its structure is not compared.

Then one file brings the rest together. It is the first change with the button:

- Production gets the two amount columns without a limit of two decimals, as the
  app expects. From then on half of 12.51 € is kept as 6.255, and the entry shows
  12.51 €. No old value changes. Entries saved before stay as they are, at most
  half a cent off in the owner's part.
- The other databases get the rules that production already has: every entry
  belongs to a user, an e-mail belongs to one user, and the kind, the day and the
  rhythm of a recurring record have only certain values. Also its eight indexes.

The rehearsal compared every column, rule and index of production, as of the backup
of 26 December. After this file nothing differs any more.

The local database and CI move to Postgres 15, the version of production. The
database tests add their users first. With all of this they pass with the rules of
production.

`scripts/db/cli.ts`, `expected-schema.ts`, `schema-check.ts` and their tests go away.
The comparison in part 5 does their work, and nobody has to write a list by hand for
every change. `pnpm db:status` stays and lists the files.

### 10. Keys and settings

| Where                                | What                                                                                                                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub, environment `database-read`  | Only for `main`. The connection of the role that can only read                                                                                                 |
| GitHub, environment `database-write` | Only for `main`, and only after the yes of the owner. No way around it for administrators. The connection that can change, and a Neon key for this one project |
| GitHub, repository secret            | The connection of the preview database                                                                                                                         |
| Vercel                               | A new version waits for `database`. Only the environment Production has the connection of production                                                           |
| Neon                                 | The role that can only read. At the end a new password for the other one, so that no old copy of it works                                                      |

The owner types every key into a private card, never into the chat. The two old
secrets `CI_POSTGRES_URL` and `CI_POSTGRES_URL_NON_POOLING` are deleted; nothing
uses them.

**Rule for agents, in `AGENTS.md`:** an agent never approves a change for the
owner, also not when it is signed in as the owner. It gives the link and waits.

### 11. Documents

- New `docs/database-changes.md`: the order of part 6, the announcements, the
  page, what to do when it stops, and the ways back.
- `docs/local-database.md` keeps only the local database.
- `AGENTS.md`, `README.md`, `.env.example`, `docs/development.md` and
  `docs/entry-fields.md` still describe changes by hand. They get the new way.
- The pull request template asks: does this change the database, and which row of
  the order is it?

## Order of work

Each step marked "yes" needs the owner's own yes at that moment. The approval of
this design is not that yes.

1. The setting in Vercel: only Production has the connection of production (yes).
2. The one-time step of part 9 on production (yes).
3. The daily copy (yes).
4. Pull request 1: the script, the check, the two workflows, CI, the documents, and
   the database tests that add their users. The old commands go away here. The keys
   go into GitHub before the merge (yes). After the merge Vercel starts to wait for
   `database` (yes).
5. Pull request 2: the file that brings all databases together, and Postgres 15.
   This is the first change with the button. It needs the tests of step 4 on `main`,
   because its own CI runs them with the new rules.
6. The new password, and right after it a new deployment (yes).

No other database change goes between steps 4 and 5. As long as production and the
files differ, `trial` stops every change.

## How we know that it works

- The 23 changes of the rehearsal become tests of the check. So do the files that try
  to print data, and a change while the app saves an entry.
- `scripts/ci/workflows.test.mjs` pins the workflow: only `main`, the button before
  the key that can change, no packages in a job with a key, actions pinned by
  their full hash, and a last job that always runs.
- On the real project, after pull request 1: the next merge without a database change
  goes live by itself.
- With the first change the owner waits ten minutes before they press. The old
  version must stay live. After the yes the new one must go live by itself.
- If Vercel does not wait that long, the old version stays live, and the owner puts
  the new one live by hand in Vercel that one time. After that the last job does it,
  with a Vercel key for this project only (yes).

## Not tried yet

Each of these gets its first try on the preview database, or with a change that
cannot hurt:

- **How long Vercel waits.** Its documents say that a version waits until all
  checks are green, and name no limit.
- **The page and the message.** GitHub shows a notification for a review, but does
  not say if that is also so when the owner started the run by merging. Otherwise
  the job writes a comment in the merged pull request, and that sends an e-mail.
- **The restore point.** Neon can end a branch by itself after 30 days, but one of
  its pages offers that only to some accounts. Otherwise the workflow deletes
  restore points that are older.
- **The role that can only read, on Neon.** The rehearsal had it on a plain
  Postgres 15. It may read table by table, also tables that come later, as the
  documents of Neon describe it.
- **The new password.** Vercel says that it takes over the new one after a reset.
  But the live version keeps the old one until it is deployed again. In between the
  app cannot read anything, so both happen right after each other.

## Left to the builder

Names of files and jobs, the exact words on the page, how the SQL is written, how
CI gets the version of `main`, and which steps share a script.
