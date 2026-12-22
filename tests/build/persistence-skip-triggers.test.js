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

describe('@cds.persistence.skip entities', () => {
  // Entities without a database table cannot carry triggers: creating them fails the deployment.
  // Skipped entities tracked on their own (SkippedStandalone), through a service projection (SkippedProjected),
  // through the auto-exposed target of a composition (SkippedItems) and as target of a tracked composition (SkippedNotes)
  const csn = cds.compile(`
    namespace skip_test;

    @cds.persistence.skip
    entity SkippedStandalone {
      key ID   : Integer;
          name : String @changelog;
    }

    @cds.persistence.skip
    entity SkippedProjected {
      key ID   : Integer;
          name : String;
    }

    @cds.persistence.skip
    entity SkippedItems {
      key ID     : Integer;
          parent : Association to Parents;
          note   : String @changelog;
    }

    @cds.persistence.skip
    entity SkippedNotes {
      key ID     : Integer;
          parent : Association to Parents;
          text   : String;
    }

    entity Parents {
      key ID    : Integer;
          title : String @changelog;
          items : Composition of many SkippedItems on items.parent = $self;
          @changelog
          notes : Composition of many SkippedNotes on notes.parent = $self;
    }

    service SkipService {
      entity Projected as projection on SkippedProjected { *, name @changelog };
      entity Parents   as projection on skip_test.Parents;
    }
  `);

  it.each(Object.keys(generators))('get no triggers on %s', (db) => {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const generator = generators[db]();
    const entitiesWithTriggers = [];
    generateTriggersForEntities(runtimeCSN, hierarchy, entities, (model, entity, ...args) => {
      const triggers = generator(model, entity, ...args);
      if ([].concat(triggers ?? []).length) entitiesWithTriggers.push(entity.name);
      return triggers;
    });

    expect(entitiesWithTriggers).toEqual(['skip_test.Parents']);
  });
});
