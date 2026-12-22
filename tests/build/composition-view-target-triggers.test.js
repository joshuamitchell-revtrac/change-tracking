const cds = require('@sap/cds');
const { prepareCSNForTriggers, generateTriggersForEntities } = require('../../lib/utils/trigger-utils.js');
const { getCompositionParentInfo, getGrandParentCompositionInfo } = require('../../lib/utils/composition-helpers.js');
const { getCompositionParentBinding } = require('../../lib/utils/change-tracking.js');

void cds.test;

const generators = {
  sqlite: () => require('../../lib/sqlite/triggers.js').generateSQLiteTrigger,
  postgres: () => require('../../lib/postgres/triggers.js').generatePostgresTriggers,
  hana: () => require('../../lib/hana/triggers.js').generateHANATriggers,
  'hana (row-level)': () => require('../../lib/hana/triggers-row.js').generateHANATriggers,
  h2: () => require('../../lib/h2/triggers.js').generateH2Triggers
};

describe('compositions whose target is a view', () => {
  // Triggers cannot be created on views: they belong on the table storing the composed rows. Lines and Infos are
  // reached through plain projections; RenamedLines renames the key, so its rows cannot be mapped to OtherLines rows.
  // LinesRenamed and InfosRenamed rename the keys of Lines and Infos and come first, so the generators must not take
  // them for the compositions of Lines and Infos. OwnedLines renames the backlink of OwnerLines, which still links its
  // rows to the parent through the association of OwnerLines.
  const csn = cds.compile(`
    namespace view_target;

    entity Heads {
      key ID           : Integer;
          name         : String @changelog;
          linesRenamed : Composition of many LinesRenamed on linesRenamed.head = $self;
          infoRenamed  : Composition of one InfosRenamed;
          lines        : Composition of many LinesView on lines.head = $self;
          info         : Composition of one InfoView;
          renamed      : Composition of many RenamedLines on renamed.head = $self;
          owned        : Composition of many OwnedLines on owned.owner = $self;
    }

    entity Lines {
      key ID   : Integer;
          head : Association to Heads;
          qty  : Integer @changelog;
    }
    entity LinesView as projection on Lines;
    entity LinesRenamed as projection on Lines { key ID as lineID, head, qty };

    entity Infos {
      key ID   : Integer;
          text : String @changelog;
    }
    entity InfoView as projection on Infos;
    entity InfosRenamed as projection on Infos { key ID as infoID, text };

    entity OtherLines {
      key ID   : Integer;
          head : Association to Heads;
          qty  : Integer @changelog;
    }
    entity RenamedLines as projection on OtherLines { key ID as lineID, head, qty };

    entity OwnerLines {
      key ID   : Integer;
          head : Association to Heads;
          qty  : Integer @changelog;
    }
    entity OwnedLines as projection on OwnerLines { key ID, head as owner, qty };
  `);

  it.each(Object.keys(generators))('get triggers on the tables under them on %s', (db) => {
    const { runtimeCSN, hierarchy, entities } = prepareCSNForTriggers(csn);
    const generator = generators[db]();
    const entitiesWithTriggers = [];
    generateTriggersForEntities(runtimeCSN, hierarchy, entities, (model, entity, ...args) => {
      const triggers = generator(model, entity, ...args);
      if ([].concat(triggers ?? []).length) entitiesWithTriggers.push(entity.name);
      return triggers;
    });

    expect(entitiesWithTriggers.sort()).toEqual(['view_target.Heads', 'view_target.Infos', 'view_target.Lines', 'view_target.OtherLines', 'view_target.OwnerLines']);
  });

  it('link the tables under plain projections to the composition parent', () => {
    const LOG = cds.log('change-tracking');
    const { warn } = LOG;
    const warnings = [];
    LOG.warn = (...args) => warnings.push(args.join(' '));
    let hierarchy;
    try {
      ({ hierarchy } = prepareCSNForTriggers(csn));
    } finally {
      LOG.warn = warn;
    }

    expect(hierarchy.get('view_target.Lines')).toMatchObject({ parent: 'view_target.Heads', compositionField: 'lines' });
    expect(hierarchy.get('view_target.Infos')).toMatchObject({ parent: 'view_target.Heads', compositionField: 'info' });
    expect(hierarchy.has('view_target.OtherLines')).toBe(false);
    expect(hierarchy.get('view_target.OwnerLines')).toMatchObject({ parent: 'view_target.Heads', compositionField: 'owned' });
    expect(warnings.sort()).toEqual([
      expect.stringMatching(/'infoRenamed' of entity 'view_target\.Heads'.*'view_target\.InfosRenamed'/),
      expect.stringMatching(/'linesRenamed' of entity 'view_target\.Heads'.*'view_target\.LinesRenamed'/),
      expect.stringMatching(/'renamed' of entity 'view_target\.Heads'.*'view_target\.RenamedLines'/)
    ]);
  });

  it('are found by the generators as the compositions of the tables under them', () => {
    const { definitions } = prepareCSNForTriggers(csn).runtimeCSN;
    const [heads, lines, infos, ownerLines] = ['Heads', 'Lines', 'Infos', 'OwnerLines'].map((name) => definitions[`view_target.${name}`]);

    expect(getCompositionParentInfo(lines, heads)).toMatchObject({ compositionFieldName: 'lines', parentKeyBinding: ['head_ID'] });
    expect(getCompositionParentInfo(ownerLines, heads)).toMatchObject({ compositionFieldName: 'owned', parentKeyBinding: ['head_ID'] });
    expect(getCompositionParentBinding(infos, heads)).toMatchObject({ type: 'compositionOfOne', compositionName: 'info', childKeys: ['ID'] });
    expect(getGrandParentCompositionInfo(lines, heads, null, 'lines')).toMatchObject({ grandParentCompositionFieldName: 'lines', grandParentKeyBinding: ['head_ID'] });
  });
});
