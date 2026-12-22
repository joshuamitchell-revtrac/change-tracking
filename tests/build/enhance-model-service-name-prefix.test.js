const cds = require('@sap/cds');
const path = require('path');
const { enhanceModel } = require('../../lib/csn-enhancements');

void cds.test;

describe('enhanceModel with a service whose name is a prefix of another service name', () => {
  it('builds the ChangeView of each service from its own entities only', async () => {
    const csn = await cds.load(path.join(__dirname, 'fixtures/service-name-prefix.cds'), { silent: true });
    enhanceModel(csn);

    const { 'prefix.Shop.ChangeView': shop, 'prefix.ShopAdmin.ChangeView': shopAdmin } = csn.definitions;
    expect(shop.elements.parent.target).toBe('prefix.Shop.ChangeView');
    expect(shop.elements.children.target).toBe('prefix.Shop.ChangeView');
    // ShopAdmin.Orders has a dynamically localized field, Shop has none
    expect(shopAdmin.query.SELECT.columns.map((c) => c.as ?? c)).toEqual(['*', 'valueChangedFromLabel', 'valueChangedToLabel']);
    expect(shop.query.SELECT.columns).toEqual(['*']);

    expect(() => cds.compile.for.nodejs(csn)).not.toThrow();
  });
});
