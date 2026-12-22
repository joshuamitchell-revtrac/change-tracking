const cds = require('@sap/cds');
const path = require('path');
const { prepareCSNForTriggers } = require('../../lib/utils/trigger-utils.js');
const { generateRestoreBacklinksProcedure } = require('../../lib/hana/restoreProcedure.js');

void cds.test;

describe('HANA restore backlinks procedure', () => {
  let sql;

  beforeAll(async () => {
    const csn = await cds.load([path.join(__dirname, '../../index.cds'), path.join(__dirname, '../bookshop/db/index.cds')], { silent: true });
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    sql = generateRestoreBacklinksProcedure(runtimeCSN, hierarchy, entities).sql;
  });

  // The block restoring the backlinks of one child entity, up to the next block
  function blockFor(child, parent) {
    const header = `-- Restore backlinks: sap.change_tracking.${child} -> sap.change_tracking.${parent}.children`;
    const start = sql.indexOf(header);
    expect(start).toBeGreaterThan(-1);
    const end = sql.indexOf('-- Restore backlinks:', start + header.length);
    return sql.slice(start, end === -1 ? undefined : end);
  }

  // The parent entityKey is built from the child's foreign keys and compared with the parent's
  // HIERARCHY_COMPOSITE_ID(a, b), so the foreign keys must be listed in the parent's key order (a, b)
  // although the backlinks list them as b, a.
  it.each([
    ['managed', 'FkOrderChild', 'FkOrderParent'],
    ['unmanaged', 'FkOrderUChild', 'FkOrderUParent']
  ])('builds the parent key of a %s backlink listed out of key order in the parent key order', (_, child, parent) => {
    const block = blockFor(child, parent);
    const parentKeys = [...block.matchAll(/HIERARCHY_COMPOSITE_ID\(\s*child_data\.(\w+)\s*,\s*child_data\.(\w+)\s*\)/gi)].map(([, first, second]) => [first, second]);
    expect(parentKeys.length).toBeGreaterThan(0);
    for (const keys of parentKeys) expect(keys).toEqual(['parent_a', 'parent_b']);
  });
});
