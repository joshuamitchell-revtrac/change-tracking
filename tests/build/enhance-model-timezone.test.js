const cds = require('@sap/cds');
const path = require('path');
const { enhanceModel } = require('../../lib/csn-enhancements');

void cds.test;

describe('enhanceModel time zones', () => {
  const config = cds.env.requires['change-tracking'];
  const originalDepth = config.maxDisplayHierarchyDepth;
  afterEach(() => {
    config.maxDisplayHierarchyDepth = originalDepth;
  });

  it.each([1, 3])('fills valueTimeZone of the ChangeView with maxDisplayHierarchyDepth %i', async (depth) => {
    config.maxDisplayHierarchyDepth = depth;
    const csn = await cds.load(path.join(__dirname, 'fixtures/timezone.cds'), { silent: true });
    enhanceModel(csn);

    const column = csn.definitions['sap.changelog.ChangeView'].query.SELECT.columns.find((c) => c.as === 'valueTimeZone');
    expect(column.xpr).toEqual(['case', 'when', { ref: ['attribute'] }, '=', { val: 'at' }, 'and', { ref: ['entity'] }, '=', { val: 'tz.Events' }, 'then', { val: 'Europe/Berlin' }, 'else', { val: null }, 'end']);
  });
});
