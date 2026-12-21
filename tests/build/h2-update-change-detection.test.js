const cds = require('@sap/cds');
const path = require('path');
const { prepareCSNForTriggers, generateTriggersForEntities } = require('../../lib/utils/trigger-utils.js');
const { generateH2Triggers } = require('../../lib/h2/triggers.js');

void cds.test;

describe('H2 update trigger change detection', () => {
  // getObject() returns a new java.sql.Clob (NCLOB) or byte[] (JSON) per row, which never
  // compare equal, so every update of the row would log these elements as changed.
  it('compares arrayed and Map elements by their text', async () => {
    const csn = await cds.load(path.join(__dirname, 'fixtures/h2-clob-like-elements.cds'), { silent: true });
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const [trigger] = generateTriggersForEntities(runtimeCSN, hierarchy, entities, generateH2Triggers).filter((t) => t.java.entityName === 'my.Things');

    const changeChecks = trigger.java.source.match(/Objects\.equals\(newRow\.\w+\("\w+"\), oldRow\.\w+\("\w+"\)\)/g);
    expect(changeChecks).toEqual(expect.arrayContaining(['tags', 'meta'].map((col) => `Objects.equals(newRow.getString("${col}"), oldRow.getString("${col}"))`)));
  });
});
