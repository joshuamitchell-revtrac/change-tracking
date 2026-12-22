const cds = require('@sap/cds');
const path = require('path');
const { prepareCSNForTriggers, generateTriggersForEntities } = require('../../lib/utils/trigger-utils.js');

void cds.test;

// The part of each generator's output that runs when a row is deleted
const generators = {
  SQLite: [() => require('../../lib/sqlite/triggers.js').generateSQLiteTrigger, (sql) => (sql.includes('AFTER DELETE') ? sql : '')],
  Postgres: [() => require('../../lib/postgres/triggers.js').generatePostgresTriggers, (sql) => sql.split("ELSIF (TG_OP = 'DELETE')")[1] ?? ''],
  HANA: [() => require('../../lib/hana/triggers.js').generateHANATriggers, ({ name, sql }) => (name.endsWith('_CT_DELETE') ? sql : '')],
  'HANA row-level': [() => require('../../lib/hana/triggers-row.js').generateHANATriggers, ({ name, sql }) => (name.endsWith('_CT_DELETE') ? sql : '')],
  H2: [() => require('../../lib/h2/triggers.js').generateH2Triggers, ({ java }) => java.source.split('} else if (isDelete) {')[1]]
};

describe.each(Object.keys(generators))('%s triggers with disableDeleteTracking', (db) => {
  const config = cds.env.requires['change-tracking'];
  const original = { disableDeleteTracking: config.disableDeleteTracking, preserveDeletes: config.preserveDeletes };
  afterEach(() => Object.assign(config, original));

  async function onDelete() {
    const csn = await cds.load(path.join(__dirname, 'fixtures/delete-cleanup.cds'), { silent: true });
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const [generate, deletePart] = generators[db];
    return generateTriggersForEntities(runtimeCSN, hierarchy, entities, generate()).map(deletePart).join('\n');
  }

  it('removes the change history of a deleted record without logging the delete', async () => {
    Object.assign(config, { disableDeleteTracking: true, preserveDeletes: false });
    const sql = await onDelete();
    expect(sql).toMatch(/DELETE FROM sap_changelog_Changes WHERE entity = /i);
    expect(sql).not.toMatch(/INSERT INTO/i);
  });

  it('keeps the change history of a deleted record with preserveDeletes', async () => {
    Object.assign(config, { disableDeleteTracking: true, preserveDeletes: true });
    const sql = await onDelete();
    expect(sql).not.toMatch(/DELETE FROM sap_changelog_Changes/i);
    expect(sql).not.toMatch(/INSERT INTO/i);
  });
});
