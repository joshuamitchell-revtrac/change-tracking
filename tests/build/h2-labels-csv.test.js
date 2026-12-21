const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const cds = require('@sap/cds');
const TempUtil = require('./tempUtil.js');
const tempUtil = new TempUtil(__filename);

const cdsBin = require.resolve('@sap/cds-dk/bin/cds.js');

void cds.test;

// The CAP Java CSV loader treats `\` as escape character, so a label ending in `\` would escape the
// line break and swallow the following rows of the H2 label CSV into that label.
describe('H2 label CSV', () => {
  afterAll(() => tempUtil.cleanUp());

  it('doubles a trailing backslash of a label', async () => {
    // The fixture lives below the repository so that it resolves the plugin from its node_modules
    const root = await tempUtil.mkTempFolder();
    fs.mkdirSync(path.join(root, 'db'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@cap-js/change-tracking': '*' } }));
    fs.writeFileSync(
      path.join(root, 'db', 'schema.cds'),
      `namespace fixture;
      @changelog
      entity Books {
        key ID : Integer;
        @title: 'Path C:\\temp\\' @changelog
        path   : String;
      }`
    );

    execFileSync(process.execPath, [cdsBin, 'deploy', '--to', 'h2', '--dry'], { cwd: root, stdio: 'pipe' });

    const csv = fs.readFileSync(path.join(root, 'db', 'data', 'sap.changelog-i18nKeys.csv'), 'utf8');
    // `\\` decodes to `\`, so the row ends with the label and the line break is kept
    expect(csv).toContain(';en;Path C:\\\\temp\\\\\n');
  });
});
