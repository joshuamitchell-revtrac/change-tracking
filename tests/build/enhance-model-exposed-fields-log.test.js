const cds = require('@sap/cds');
const path = require('path');
const { enhanceModel } = require('../../lib/csn-enhancements');

void cds.test;

const FIXTURE = path.join(__dirname, 'fixtures/exposed-fields-subset.cds');

/** Runs fn while capturing everything logged through cds.log('change-tracking') */
function captureChangeTrackingLog(fn) {
  const LOG = cds.log('change-tracking');
  const levels = ['error', 'warn', 'info', 'log', 'debug', 'trace'];
  const originals = Object.fromEntries(levels.map((l) => [l, Object.getOwnPropertyDescriptor(LOG, l)]));
  const messages = [];
  for (const l of levels) LOG[l] = (...args) => messages.push(args.map(String).join(' '));
  try {
    fn();
  } finally {
    for (const l of levels) {
      if (originals[l]) Object.defineProperty(LOG, l, originals[l]);
      else delete LOG[l];
    }
  }
  return messages;
}

describe('enhanceModel log for projections exposing a subset of change-tracked fields', () => {
  for (const flavor of ['inferred', 'xtended']) {
    it(`names the service entity and its base entity (${flavor} CSN)`, async () => {
      const csn = await cds.load(FIXTURE, { silent: true, flavor });

      const messages = captureChangeTrackingLog(() => enhanceModel(csn));
      const message = messages.find((m) => m.includes('exposes only a subset of the change-tracked fields'));

      expect(message).toBeDefined();
      expect(message).toMatch(/^my\.MyService\.ScopedNarrow exposes only a subset/);
      expect(message).toContain('change-tracked fields of my.Scoped (');
      expect(message).toContain("'secret'");
      expect(message).not.toContain('undefined');
    });
  }
});
