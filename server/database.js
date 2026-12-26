import pg from "pg";
import { getMigrations } from "better-auth/db/migration";

const migrations = [
  `CREATE TABLE IF NOT EXISTS projects (
    id uuid PRIMARY KEY,
    owner text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    name text NOT NULL,
    snapshot bytea NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS projects_by_owner ON projects(owner);
  CREATE TABLE IF NOT EXISTS editors (
    project uuid REFERENCES projects(id) ON DELETE CASCADE,
    member text REFERENCES "user"(id) ON DELETE CASCADE,
    PRIMARY KEY(project, member)
  );
  CREATE INDEX IF NOT EXISTS projects_by_editor ON editors(member);`,
  `ALTER TABLE projects ADD COLUMN copy_id uuid, ADD COLUMN copy_hash text,
    ADD CONSTRAINT projects_copy_pair CHECK ((copy_id IS NULL) = (copy_hash IS NULL)),
    ADD CONSTRAINT projects_owner_copy UNIQUE(owner,copy_id);`,
  `ALTER TABLE projects
    ADD COLUMN state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','archived','trashed')),
    ADD COLUMN generation integer NOT NULL DEFAULT 0,
    ADD COLUMN revision bigint NOT NULL DEFAULT 0;
   CREATE INDEX projects_inactive ON projects(owner, state) WHERE state <> 'active';`,
  `CREATE TABLE project_preferences (
    project uuid REFERENCES projects(id) ON DELETE CASCADE,
    member text REFERENCES "user"(id) ON DELETE CASCADE,
    favorite boolean,
    description varchar(280),
    opened_at timestamptz,
    read_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(read_ids) <= 200),
    PRIMARY KEY (member,project)
  );`,
  `ALTER TABLE projects DROP CONSTRAINT projects_owner_fkey,
    ADD CONSTRAINT projects_owner_fkey FOREIGN KEY (owner) REFERENCES "user"(id) ON DELETE RESTRICT;
   ALTER TABLE editors ADD COLUMN role text NOT NULL DEFAULT 'editor'
    CHECK (role IN ('admin','editor','commenter','viewer'));
   CREATE TABLE project_invitations (
    id uuid PRIMARY KEY,
    project uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    generation integer NOT NULL,
    sender text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    recipient text REFERENCES "user"(id) ON DELETE CASCADE,
    address text NOT NULL,
    role text NOT NULL CHECK (role IN ('owner','admin','editor','commenter','viewer')),
    expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
    UNIQUE(project,address)
   );
   CREATE INDEX invitations_inbox ON project_invitations(recipient, expires_at);
   CREATE INDEX invitations_expiration ON project_invitations(expires_at);`,
  `CREATE TABLE mail_budget (
    month_start date PRIMARY KEY,
    sent_day date NOT NULL,
    daily integer NOT NULL,
    monthly integer NOT NULL
  );`,
  // Better Auth creates the optional user and session fields before these migrations.
  `CREATE UNIQUE INDEX ares_username_unique ON "user" (lower(username));`,
];

export async function migrate(config, authOptions) {
  // Better Auth uses the pool independently, even with DB_POOL_MAX=1.
  const client = new pg.Client(config);
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock(175561, 1)");
    await client.query("CREATE SCHEMA IF NOT EXISTS ares");
    const { rows } = await client.query("SELECT current_schema() AS name");
    if (rows[0].name !== "ares") throw Error("Unexpected database schema");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY CHECK (version > 0),
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const applied = await client.query("SELECT version FROM schema_migrations ORDER BY version");
    if (
      applied.rowCount > migrations.length ||
      applied.rows.some(({ version }, i) => version !== i + 1)
    )
      throw Error("Incompatible Ares schema history");
    const auth = await getMigrations(authOptions);
    await auth.runMigrations();
    for (let i = applied.rowCount; i < migrations.length; i++) {
      await client.query("BEGIN");
      try {
        await client.query(migrations[i]);
        await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [i + 1]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    await client.end();
  }
}

export async function ready(pool) {
  const { rows } = await pool.query(`SELECT current_schema() AS name,
    count(*)::int AS total, max(version) AS version,
    'ares.projects'::regclass, 'ares.editors'::regclass, 'ares.project_preferences'::regclass, 'ares."user"'::regclass,
    'ares.project_invitations'::regclass, 'ares.mail_budget'::regclass,
    'ares.session'::regclass, 'ares.account'::regclass, 'ares.verification'::regclass
    FROM schema_migrations`);
  return (
    rows[0].name === "ares" &&
    rows[0].total === migrations.length &&
    rows[0].version === migrations.length
  );
}
