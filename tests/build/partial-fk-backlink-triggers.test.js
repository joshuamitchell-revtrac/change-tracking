const cds = require('@sap/cds');
const path = require('path');
const { prepareCSNForTriggers, generateTriggersForEntities } = require('../../lib/utils/trigger-utils.js');

void cds.test;

const generators = {
  SQLite: () => require('../../lib/sqlite/triggers.js').generateSQLiteTrigger,
  Postgres: () => require('../../lib/postgres/triggers.js').generatePostgresTriggers,
  HANA: () => require('../../lib/hana/triggers.js').generateHANATriggers,
  'HANA row-level': () => require('../../lib/hana/triggers-row.js').generateHANATriggers,
  H2: () => require('../../lib/h2/triggers.js').generateH2Triggers
};

// All strings in a generator result (SQL text, or objects holding SQL / Java source)
const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

// Root -> Mid (key region, key seq) -> Leaf, where Leaf's backlink covers only Mid's `region`, and
// Top (key a, key b) -> Middle -> Bottom, where Middle's backlink covers only Top's `a`
describe.each(Object.keys(generators))('%s triggers for a backlink to part of a composite key', (db) => {
  let csn;
  beforeAll(async () => {
    csn = await cds.load(path.join(__dirname, 'fixtures/partial-fk-backlink.cds'), { silent: true });
  });

  // The trimmed lines of the triggers generated for one entity that contain `needle`
  function triggerLines(entityName) {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const generate = generators[db]();
    const triggers = generateTriggersForEntities(runtimeCSN, hierarchy, entities, (model, entity, ...args) => (entity.name === entityName ? generate(model, entity, ...args) : null));
    const lines = triggers.flatMap(strings).join('\n').split('\n');
    return (needle) => lines.filter((line) => line.includes(needle)).map((line) => line.trim());
  }

  it('records leaf changes without a composition entry for a Mid it cannot identify', () => {
    const leafLines = triggerLines('my.Leaf');
    expect(leafLines('my.Leaf').length).toBeGreaterThan(0);
    // The backlink matches every Mid of a region: no entry (or ancestor walk) keyed by part of Mid's key
    expect(leafLines('undefined')).toEqual([]);
    expect(leafLines('my.Mid')).toEqual([]);
  });

  it('links bottom changes to their middle, but not further up to a Top it cannot identify', () => {
    const bottomLines = triggerLines('my.Bottom');
    expect(bottomLines('my.Middle').length).toBeGreaterThan(0);
    expect(bottomLines('undefined')).toEqual([]);
    expect(bottomLines('my.Top')).toEqual([]);
  });

  it('still links Mid changes to their Root', () => {
    const midLines = triggerLines('my.Mid');
    expect(midLines('my.Root').length).toBeGreaterThan(0);
    expect(midLines('mids').length).toBeGreaterThan(0);
  });
});
