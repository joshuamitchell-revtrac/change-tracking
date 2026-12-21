const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const cds = require('@sap/cds');
const TempUtil = require('./tempUtil.js');
const tempUtil = new TempUtil(__filename);

const cdsBin = require.resolve('@sap/cds-dk/bin/cds.js');
const LABEL = 'Fixture Book Title';

void cds.test;

// CAP Java projects compile the same sources for H2 (`cds deploy --to h2 --dry` in the Maven build)
// and for HANA (`cds build --for hana`). The label data written for H2 must not end up as a second
// table data import for sap.changelog.i18nKeys in the HANA build, which HDI rejects.
describe('H2 label CSV in HANA builds', () => {
  afterAll(() => tempUtil.cleanUp());

  // The fixture lives below the repository so that it resolves the plugin and @cap-js/hana from its node_modules
  async function createProject() {
    const root = await tempUtil.mkTempFolder();
    fs.mkdirSync(path.join(root, 'db'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@cap-js/change-tracking': '*', '@cap-js/hana': '*' } }));
    fs.writeFileSync(
      path.join(root, 'db', 'schema.cds'),
      `namespace fixture;
      @changelog
      entity Books {
        key ID : Integer;
        @title: '${LABEL}' @changelog
        title  : String;
      }`
    );
    return root;
  }

  // Returns the console output (cds.log writes warnings to stderr)
  function runCds(root, ...args) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [cdsBin, ...args], { cwd: root, encoding: 'utf8' });
    if (status !== 0) throw new Error(`cds ${args.join(' ')} failed:\n${stderr}`);
    return stdout + stderr;
  }

  function writeLeftoverLabelCSV(root) {
    fs.mkdirSync(path.join(root, 'db', 'data'));
    fs.writeFileSync(path.join(root, 'db', 'data', 'sap.changelog-i18nKeys.csv'), 'ID;locale;text\nfixture.Books:title;en;Stale Label\n');
  }

  // Warnings of the HANA build about a label CSV that earlier versions left in db/data
  const leftoverWarnings = (output) => output.split('\n').filter((line) => /\[change-tracking\].*Delete db[/\\]data[/\\]sap\.changelog-i18nKeys\.csv/.test(line));

  function findFiles(dir, filter) {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir, { recursive: true })
      .filter(filter)
      .map((f) => path.join(dir, f));
  }

  // All table data imports of the HANA build output that fill the label table
  function labelTableImports(root) {
    return findFiles(root, (f) => f.endsWith('.hdbtabledata')).flatMap((file) =>
      JSON.parse(fs.readFileSync(file, 'utf8'))
        .imports.filter((i) => i.target_table === 'SAP_CHANGELOG_I18NKEYS')
        .map((i) => ({ tableData: path.relative(root, file), csv: path.join(path.dirname(file), i.source_data.file_name) }))
    );
  }

  // CAP Java fills H2 from CSV files found in `db/data/**` (default of `cds.data-source.csv.paths`)
  const h2LabelCSVs = (root) => findFiles(path.join(root, 'db', 'data'), (f) => path.basename(f) === 'sap.changelog-i18nKeys.csv');

  async function expectSingleLabelImportAfterH2AndHanaBuild(root) {
    runCds(root, 'deploy', '--to', 'h2', '--dry');

    const h2CSVs = h2LabelCSVs(root);
    expect(h2CSVs).toHaveLength(1);
    expect(fs.readFileSync(h2CSVs[0], 'utf8')).toContain(LABEL);

    const output = runCds(root, 'build', '--for', 'hana');
    expect(leftoverWarnings(output)).toEqual([]);

    const imports = labelTableImports(root);
    expect(imports.map((i) => i.tableData)).toEqual([expect.any(String)]);
    const csv = fs.readFileSync(imports[0].csv, 'utf8');
    expect(csv).toContain(LABEL);
    expect(csv).not.toContain('Stale');
  }

  it('HANA build after H2 compile contains exactly one table data import for sap.changelog.i18nKeys', async () => {
    await expectSingleLabelImportAfterH2AndHanaBuild(await createProject());
  });

  it('label CSV left in db/data by earlier versions does not reach the HANA build or H2', async () => {
    const root = await createProject();
    writeLeftoverLabelCSV(root);

    await expectSingleLabelImportAfterH2AndHanaBuild(root);
  });

  // e.g. a committed label CSV and an MTA build that runs `cds build --production` before Maven
  it('HANA build without a preceding H2 compile warns once about a label CSV left in db/data', async () => {
    const root = await createProject();
    writeLeftoverLabelCSV(root);

    const output = runCds(root, 'build', '--for', 'hana');
    expect(leftoverWarnings(output)).toHaveLength(1);
  });
});
