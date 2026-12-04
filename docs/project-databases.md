# Project databases

Project settings support SQLite, MySQL and PostgreSQL. Chareh's own SQLite
database is separate from these project connections.

Choose a development connection, test it, then use **Connect and prepare
project**. Vite projects receive a Nitro server layer; Next.js projects keep
their existing server runtime. Restart the project after changing a connection.
The generated server client uses Drizzle and the selected database driver.
Database credentials stay in the ignored `.env.local` file; saved passwords
are encrypted with Electron safeStorage. A tracked `.env.local` must be removed
from the Git index before setup. Authentication and file storage require
separate application features.

## Environments and tests

Each project uses one engine across development, production and test.
MySQL/PostgreSQL connect to existing servers; Chareh does not install servers
or manage database containers. A test connection must use a different database
name from development and production, including when a different host alias is
used. SQLite tests and recordings use a temporary backup automatically.
Tests never fall back to the real database when isolation cannot be prepared.
Interrupted test environment changes are restored before the next project run.

## Migrations and deployment

The SQL tool records schema changes in `database/migrations/<engine>/` before
executing them. Review SQL in the database migration panel before applying it
to another environment. Each destination records applied checksums in
`__chareh_migrations`. An interrupted or failed migration requires inspection;
it is not automatically retried, and restoring a Git version does not undo SQL.

Generated projects include a standalone `npm run db:migrate` command. Run it
with `DATABASE_URL`, `DATABASE_TLS` and, when required, `DATABASE_CA_BASE64`
set on the deployment server. Chareh is not required to run the generated app
or its migration runner. Database schema files should be kept in sync with SQL.

Configure a production connection before publishing. SQLite uses a production
path under `/data/` and requires a persistent Coolify volume mounted at `/data`;
the deployment checks that mount before starting the build. Production SQLite
inspection/migration must run on that server. Vercel and other unverified
storage targets reject SQLite. Network database hosts must be reachable from
the deployment server; local loopback addresses are rejected.

On upgrade, Chareh clears old hosted database associations and removes the
saved connector credentials from local settings. Project files and remote data
are preserved. Projects that used those integrations need a new development
connection and manual migration of their data and provider-specific code,
including authentication.

## Adapter checks

Focused tests cover real SQLite workers, connection persistence, secret handling,
migrations and crash recovery. To test network drivers against disposable servers:

```powershell
docker compose -f testing/database/compose.yaml up -d
$env:CHAREH_TEST_POSTGRES_URL = 'postgresql://chareh_test:test_only@127.0.0.1:55432/chareh_test'
$env:CHAREH_TEST_MYSQL_URL = 'mysql://chareh_test:test_only@127.0.0.1:53306/chareh_test'
npm test -- src/project_database/network.test.ts
docker compose -f testing/database/compose.yaml down
```

Use dedicated test databases: the adapter checks create and drop their own
uniquely named test table. The packaged worker/UI checks are in
`e2e-tests/project_database.spec.ts`; run `npm run build` before those tests.
