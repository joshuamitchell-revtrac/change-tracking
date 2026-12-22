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

  // A table composed by a skipped entity has no parent row to link its changes to: its triggers must not read the
  // parent's missing table (e.g. `no such table` on every insert on SQLite)
  const skippedParentCsn = cds.compile(`
    namespace skip_test;

    @cds.persistence.skip
    @changelog: [name]
    entity SkippedParents {
      key ID   : Integer;
          name : String;
          kids : Composition of many Kids on kids.parent = $self;
    }

    entity Kids {
      key ID     : Integer;
          parent : Association to SkippedParents;
          note   : String @changelog;
    }
  `);

  it.each(Object.keys(generators))('do not link the changes of the tables they compose on %s', (db) => {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(skippedParentCsn);
    const generator = generators[db]();
    const triggersByEntity = {};
    generateTriggersForEntities(runtimeCSN, hierarchy, entities, (model, entity, ...args) => {
      const triggers = generator(model, entity, ...args);
      if ([].concat(triggers ?? []).length) triggersByEntity[entity.name] = JSON.stringify(triggers);
      return triggers;
    });

    expect(Object.keys(triggersByEntity)).toEqual(['skip_test.Kids']);
    expect(triggersByEntity['skip_test.Kids']).not.toMatch(/skip_test[._]SkippedParents/i);
  });
});
