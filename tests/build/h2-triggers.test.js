const cds = require('@sap/cds');
const path = require('path');
const { prepareCSNForTriggers, generateTriggersForEntities } = require('../../lib/utils/trigger-utils.js');
const { generateH2Triggers } = require('../../lib/h2/triggers.js');

void cds.test;

describe('H2 trigger generation', () => {
  it('generates valid Java for an ancestor chain whose backlink covers only part of a composite key', async () => {
    const csn = await cds.load(path.join(__dirname, 'fixtures/partial-fk-backlink.cds'), { silent: true });
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);

    const triggers = generateTriggersForEntities(runtimeCSN, hierarchy, entities, generateH2Triggers);

    const leaf = triggers.find((t) => t.java.entityName === 'my.Leaf');
    expect(leaf).toBeDefined();
    const undefinedLines = leaf.java.source
      .split('\n')
      .filter((line) => line.includes('undefined'))
      .map((line) => line.trim());
    expect(undefinedLines).toEqual([]);
    // The entry of the immediate parent is still written, but not linked to an ancestor entry
    expect(leaf.java.source).toContain('ensureCompositionParentEntry(conn, parentEntityKey');
    expect(leaf.java.source).toContain('String parentChangelogId = null;');
    expect(leaf.java.source).not.toMatch(/ensureAncestor_my_Root_mids\(conn/);
  });
});
