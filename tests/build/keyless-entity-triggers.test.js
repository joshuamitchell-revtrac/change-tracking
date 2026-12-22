const cds = require('@sap/cds');
const { prepareCSNForTriggers, generateTriggersForEntities } = require('../../lib/utils/trigger-utils.js');

void cds.test;

const generators = {
  sqlite: () => require('../../lib/sqlite/triggers.js').generateSQLiteTrigger,
  postgres: () => require('../../lib/postgres/triggers.js').generatePostgresTriggers,
  hana: () => require('../../lib/hana/triggers.js').generateHANATriggers,
  'hana (row-level)': () => require('../../lib/hana/triggers-row.js').generateHANATriggers,
  h2: () => require('../../lib/h2/triggers.js').generateH2Triggers
};

describe('change-tracked entities without keys', () => {
  // Changes are logged by the keys of the changed row, so entities without keys cannot be tracked.
  // Logs is tracked on its own, Events through a service projection.
  const csn = cds.compile(`
    namespace keyless;

    entity Logs {
      msg : String @changelog;
    }

    entity Events {
      text : String @changelog;
    }

    entity Notes {
      key ID   : Integer;
          text : String @changelog;
    }

    service KeylessService {
      entity Events as projection on keyless.Events;
      entity Notes  as projection on keyless.Notes;
    }
  `);

  function generate(db) {
    const LOG = cds.log('change-tracking');
    const { warn } = LOG;
    const warnings = [];
    LOG.warn = (...args) => warnings.push(args.join(' '));
    try {
      const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
      const generator = generators[db]();
      const entitiesWithTriggers = [];
      generateTriggersForEntities(runtimeCSN, hierarchy, entities, (model, entity, ...args) => {
        const triggers = generator(model, entity, ...args);
        if ([].concat(triggers ?? []).length) entitiesWithTriggers.push(entity.name);
        return triggers;
      });
      return { entitiesWithTriggers, warnings };
    } finally {
      LOG.warn = warn;
    }
  }

  it.each(Object.keys(generators))('are skipped with a warning on %s', (db) => {
    const { entitiesWithTriggers, warnings } = generate(db);

    expect(entitiesWithTriggers).toEqual(['keyless.Notes']);
    expect(warnings.sort()).toEqual([expect.stringContaining("'keyless.Events'"), expect.stringContaining("'keyless.Logs'")]);
  });

  // An entity without keys has no row to link the changes of the entities it composes to
  const keylessParentCsn = cds.compile(`
    namespace keyless;

    entity Heads {
      title : String @changelog;
      info  : Composition of one Infos;
    }

    entity Infos {
      key ID   : Integer;
          text : String @changelog;
    }
  `);

  it.each(Object.keys(generators))('do not link the changes of the entities they compose on %s', (db) => {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(keylessParentCsn);
    const generator = generators[db]();
    const triggersByEntity = {};
    generateTriggersForEntities(runtimeCSN, hierarchy, entities, (model, entity, ...args) => {
      const triggers = generator(model, entity, ...args);
      if ([].concat(triggers ?? []).length) triggersByEntity[entity.name] = JSON.stringify(triggers);
      return triggers;
    });

    expect(Object.keys(triggersByEntity)).toEqual(['keyless.Infos']);
    expect(triggersByEntity['keyless.Infos']).not.toMatch(/keyless[._]Heads/i);
  });
});
