const path = require('path');
const cds = require('@sap/cds');

// Loads cds.test for its describe / test / expect globals; no server is started
void cds.test;

// `cds.sql.names: quoted` keeps the CDS names as case-sensitive, quoted identifiers (e.g. "sap.changelog.Changes"."entityKey").
// The compiler only accepts it for SAP HANA, so this is a build test that runs the same on every database.
// It must be switched on before any CQN2SQL instance is created: @cap-js/db-service then replaces `quote` / `name`
// on the CQN2SQL prototypes for the rest of the process. That cannot be undone, so this file relies on vitest
// running each test file in its own isolated module environment; the setting itself is restored after the file.
const previousSqlNames = cds.env.sql.names;
cds.env.sql.names = 'quoted';
afterAll(() => {
  cds.env.sql.names = previousSqlNames;
});
require('../../cds-plugin.js');

const changesColumns = [
  'ID',
  'parent_ID',
  'attribute',
  'valueChangedFrom',
  'valueChangedTo',
  'valueChangedFromLabel',
  'valueChangedToLabel',
  'entity',
  'entityKey',
  'objectID',
  'modification',
  'valueDataType',
  'createdAt',
  'createdBy',
  'transactionID'
];
const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_]\w*)`;

/** Table name -> column names, exactly as written in the generated .hdbtable artifacts */
function tablesOf(artifacts) {
  const tables = new Map();
  for (const { sql } of artifacts.filter((a) => a.suffix === '.hdbtable')) {
    const name = sql.match(new RegExp(`^(?:COLUMN |ROW )?TABLE (${IDENT}) \\(`))[1];
    const columns = [...sql.matchAll(new RegExp(`^ +(${IDENT}) `, 'gm'))].map((m) => m[1]).filter((c) => c !== 'PRIMARY');
    tables.set(name, new Set(columns));
  }
  return tables;
}

/** Strips comments and string literals so that names inside them are not mistaken for identifiers */
const code = (sql) => sql.replace(/--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''");
const unaliased = (ref) => ref.replace(/^(?:"[^"]+"|\w+)\./, '');

describe.each([
  ['statement-level', false],
  ['row-level', true]
])('HANA build with cds.sql.names: quoted (%s triggers)', (_, rowLevelTriggers) => {
  let artifacts, tables, changes;

  beforeAll(async () => {
    const config = cds.env.requires['change-tracking'];
    const previous = config.rowLevelTriggers;
    config.rowLevelTriggers = rowLevelTriggers;
    try {
      const csn = await cds.load(path.join(__dirname, 'fixtures/quoted-names.cds'), { silent: true });
      artifacts = cds.compiler.to.hdi.migration(cds.compile(csn), { sqlMapping: 'quoted' }).definitions;
    } finally {
      config.rowLevelTriggers = previous;
    }
    tables = tablesOf(artifacts);
    changes = tables.get('"sap.changelog.Changes"');
  });

  const triggers = () => artifacts.filter((a) => a.suffix === '.hdbtrigger');
  const statements = () => artifacts.filter((a) => ['.hdbtrigger', '.hdbprocedure', '.hdbindex'].includes(a.suffix));

  test('the Changes table is generated with quoted CDS names', () => {
    expect([...changes].sort()).toEqual(changesColumns.map((c) => `"${c}"`).sort());
  });

  test('triggers have valid names and are created on the generated entity tables', () => {
    const names = triggers().map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['quoted.names.Stores_CT_UPDATE', 'quoted.names.Books_CT_CREATE', 'quoted.names.Books.texts_CT_UPDATE', 'quoted.names.Chapters_CT_DELETE', 'quoted.names.Addresses_CT_DELETE']));
    for (const t of triggers()) {
      const [, name, table] = t.sql.match(/^TRIGGER (\S+) AFTER [^\n]*\nON (\S+)\n/);
      expect(name).toBe(`"${t.name}"`);
      // the table of quoted.names.Books.texts is "quoted.names.Books_texts"
      expect(table).toBe(`"${t.name.replace(/_CT_\w+$/, '').replace(/\.texts$/, '_texts')}"`);
      expect(tables.has(table)).toBe(true);
    }
  });

  test('statements only read and write generated tables', () => {
    const tableRef = new RegExp(`(?:INSERT INTO|DELETE FROM|MERGE INTO|FROM|JOIN)\\s+(${IDENT})`, 'g');
    const indexTable = new RegExp(`^(?:UNIQUE )?INDEX ${IDENT} ON (${IDENT}) \\(`);
    for (const { name, suffix, sql } of statements()) {
      const refs = [...code(sql).matchAll(tableRef)].map((m) => m[1]);
      if (suffix === '.hdbindex') refs.push(sql.match(indexTable)[1]);
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs) expect({ artifact: name, table: ref, generated: tables.has(ref) }).toEqual({ artifact: name, table: ref, generated: true });
    }
  });

  test('statements use the generated column names of the Changes table', () => {
    const checked = new Set();
    const expectChangesColumn = (artifact, column) => {
      checked.add(column);
      expect({ artifact, column, generated: changes.has(column) }).toEqual({ artifact, column, generated: true });
    };
    // the plugin only inserts into and indexes the Changes table
    const insertColumns = new RegExp(`INSERT INTO ${IDENT}\\s*\\(([^)]*)\\)`, 'g');
    const indexColumns = new RegExp(`^INDEX ${IDENT} ON ${IDENT} \\(([^)]*)\\)`, 'g');
    // predicates (`entityKey = …`, `entityKey IN …`), MERGE … ON / SET assignments and MAX(ID) lookups
    const assignedOrCompared = new RegExp(`(?:WHERE|AND|ON|SET|,)\\s+((?:${IDENT}\\.)?${IDENT})\\s*(?:=|IN\\b)`, 'g');
    const aggregated = new RegExp(`MAX\\((${IDENT})\\)`, 'g');

    for (const { name, sql } of statements()) {
      const stmt = code(sql);
      for (const [, list] of [...stmt.matchAll(insertColumns), ...stmt.matchAll(indexColumns)]) {
        for (const column of list.split(',').map((c) => c.trim())) expectChangesColumn(name, column);
      }
      for (const [, ref] of [...stmt.matchAll(assignedOrCompared), ...stmt.matchAll(aggregated)]) {
        const column = unaliased(ref);
        // every name of a Changes column must be written as the quoted, case-sensitive name of the generated table
        if (changesColumns.some((c) => c.toUpperCase() === column.replace(/"/g, '').toUpperCase())) expectChangesColumn(name, column);
      }
    }
    expect([...checked].sort()).toEqual(changesColumns.map((c) => `"${c}"`).sort());
  });

  test('restore procedure resolves the objectID of restored parent entries from @changelog', () => {
    const { sql } = artifacts.find((a) => a.suffix === '.hdbprocedure');
    const step1 = sql.match(/Restore backlinks: quoted\.names\.Books -> quoted\.names\.Stores\.books[\s\S]*?FROM \(/)[0];
    expect(step1).toMatch(/grp\.PARENT_ENTITYKEY,\s+case when \(\(SELECT "\$S"\."name" FROM "quoted\.names\.Stores" as "\$S" WHERE "\$S"\."ID" = grp\.PARENT_ENTITYKEY\)\) is null then /);
  });
});

describe('HANA SQL of several models in one process with cds.sql.names: quoted', () => {
  // @cap-js/db-service binds the table name lookup of the CQN2SQL class to the model of the instance
  // constructed last, so SQL rendered for a model must not depend on which model was rendered before
  test('joins use the generated table names of the model the SQL is rendered for', () => {
    const { toSQL } = require('../../lib/hana/sql-expressions.js');
    const compile = (source) => cds.compile.for.nodejs(cds.compile(source));
    const orders = compile('namespace x; entity Orders { key ID : Integer; items : Composition of many { key pos : Integer; title : String; } }');
    const other = compile('namespace y; entity Other { key ID : Integer; }');
    const itemTitles = () => SELECT.from('x.Orders').columns('items.title').where({ ID: 1 });

    // the table of x.Orders.items is "x.Orders_items"
    const expected = 'SELECT "items"."title" as "items_title" FROM "x.Orders" as "$O" left JOIN "x.Orders_items" as "items" ON "items"."up__ID" = "$O"."ID" WHERE "$O"."ID" = 1';
    expect(toSQL(itemTitles(), orders)).toBe(expected);
    toSQL(SELECT.from('y.Other').columns('ID'), other);
    expect(toSQL(itemTitles(), orders)).toBe(expected);
  });
});
