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

// Root -> Mid (key region, key seq) -> Leaf, where Leaf's backlink covers only Mid's `region`,
// Top (key a, key b) -> Middle -> Bottom, where Middle's backlink covers only Top's `a`, and
// Pair (key region, key seq) -> ByName / Reversed, whose backlinks bind `region, name` / both keys
describe.each(Object.keys(generators))('%s triggers for backlinks to a composite key', (db) => {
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
    expect(leafLines('my.Root')).toEqual([]);
  });

  it('links bottom changes to their middle, but not further up to a Top it cannot identify', () => {
    const bottomLines = triggerLines('my.Bottom');
    expect(bottomLines('my.Middle').length).toBeGreaterThan(0);
    expect(bottomLines('undefined')).toEqual([]);
    expect(bottomLines('my.Top')).toEqual([]);
  });

  // The H2 helper that writes the parent composition entry takes the ID of the ancestor entry only
  // when there is one: every call must match the declared parameters, or the Java does not compile
  it.runIf(db === 'H2')('passes the parent entry helper of Bottom the parameters it declares', () => {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const bottom = generateTriggersForEntities(runtimeCSN, hierarchy, entities, generators.H2()).find((t) => t.java.entityName === 'my.Bottom');
    const params = bottom.java.source.match(/ensureCompositionParentEntry\(Connection conn, ([^)]*)\)/)[1].split(',');
    const calls = [...bottom.java.source.matchAll(/ensureCompositionParentEntry\(conn, ([^)]*)\)/g)].map(([, args]) => args.split(','));
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) expect(args).toHaveLength(params.length);
  });

  it('records changes without a composition entry for a Pair whose backlink binds a non-key element instead of a key', () => {
    const byNameLines = triggerLines('my.ByName');
    expect(byNameLines('my.ByName').length).toBeGreaterThan(0);
    // `{ region, name }` binds as many columns as Pair has keys, but not its key `seq`
    expect(byNameLines('my.Pair')).toEqual([]);
  });

  it('links changes to their Pair through an unmanaged backlink whose on condition lists the operands in either order', () => {
    const reversedLines = triggerLines('my.Reversed');
    expect(reversedLines('my.Pair').length).toBeGreaterThan(0);
    expect(reversedLines('undefined')).toEqual([]);
  });

  it('warns once per backlink that does not identify its parent', () => {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const LOG = cds.log('change-tracking');
    const { warn } = LOG;
    const warnings = [];
    LOG.warn = (...args) => warnings.push(args.join(' '));
    try {
      generateTriggersForEntities(runtimeCSN, hierarchy, entities, generators[db]());
      const about = (entity, composition) => warnings.filter((w) => w.includes(entity) && w.includes(composition));
      expect(about('my.Leaf', 'my.Mid.leaves')).toHaveLength(1);
      expect(about('my.Middle', 'my.Top.middles')).toHaveLength(1);
      expect(about('my.ByName', 'my.Pair.byName')).toHaveLength(1);
      expect(warnings).toHaveLength(3);
    } finally {
      LOG.warn = warn;
    }
  });

  it('still links Mid changes to their Root', () => {
    const midLines = triggerLines('my.Mid');
    expect(midLines('my.Root').length).toBeGreaterThan(0);
    expect(midLines('mids').length).toBeGreaterThan(0);
  });
});
