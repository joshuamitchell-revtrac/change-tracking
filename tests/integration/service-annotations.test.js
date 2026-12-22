const cds = require('@sap/cds');
const path = require('path');

const bookshop = path.resolve(__dirname, './../bookshop');
const { POST, PATCH, GET, defaults } = cds.test(bookshop);
defaults.auth = { username: 'alice', password: '' };
const isJava = cds.env.env === 'java';

describe('Service-specific tracking with @changelog: false', () => {
  it('only tracks changes when @changelog is defined on the specific service entity', async () => {
    // Create via CatalogService (no @changelog) - should NOT be tracked
    const { data: newStore } = await POST(`/odata/v4/browse/BookStores`, {
      name: 'New book store via browse'
    });

    const {
      data: { value: changes }
    } = await GET(`/odata/v4/admin/BookStores(ID=${newStore.ID},IsActiveEntity=true)/changes`);
    expect(changes.length).toEqual(0);

    // Create via AdminService (has @changelog) - SHOULD be tracked
    const { data: newStore2 } = await POST(`/odata/v4/admin/BookStores`, {
      name: 'New book store via admin'
    });
    await POST(`/odata/v4/admin/BookStores(ID=${newStore2.ID},IsActiveEntity=false)/AdminService.draftActivate`, {});
    const {
      data: { value: changes2 }
    } = await GET(`/odata/v4/admin/BookStores(ID=${newStore2.ID},IsActiveEntity=true)/changes`);
    expect(changes2.length).toEqual(2);
    const nameChange = changes2.find((change) => change.attribute === 'name');

    expect(nameChange).toMatchObject({
      entity: 'sap.capire.bookshop.BookStores',
      attribute: 'name',
      valueChangedFrom: null,
      valueChangedTo: 'New book store via admin'
    });
  });

  it('tracks changes via all services when @changelog is defined on the DB entity', async () => {
    const { data: newIncident } = await POST(`/odata/v4/processor/Incidents`, {
      title: 'Test incident for inheritance',
      date: '2025-01-15'
    });
    await POST(`/odata/v4/processor/Incidents(ID=${newIncident.ID},IsActiveEntity=false)/ProcessorService.draftActivate`, {});

    const {
      data: { value: changes }
    } = await GET(`/odata/v4/processor/Incidents(ID=${newIncident.ID},IsActiveEntity=true)/changes`);

    // Should have changelog entries because DB entity has @changelog
    expect(changes.length).toBeGreaterThan(0);

    const dateChange = changes.find((c) => c.attribute === 'status');
    expect(dateChange).toMatchObject({
      entity: 'sap.capire.incidents.Incidents',
      attribute: 'status',
      valueChangedTo: 'N',
      valueChangedToLabel: 'New'
    });
  });

  it('disables all tracking for a service annotated with @changelog: false', async () => {
    // IncidentsAdminService has @changelog: false at service level
    // Even though DB entity has @changelog, changes via this service should NOT be tracked
    const { data: newIncident } = await POST(`/odata/v4/incidents-admin/Incidents`, {
      title: 'Test incident via admin',
      date: '2025-02-20'
    });

    const changes = await SELECT.from('sap.changelog.Changes').where({
      entity: 'sap.capire.incidents.Incidents',
      entityKey: newIncident.ID
    });

    expect(changes.length).toEqual(0);
  });

  it('excludes specific fields annotated with @changelog: false from tracking', async () => {
    // AdminService.Customers.city has @changelog: false
    // city should NOT be tracked, but name, country, and age SHOULD be tracked
    const { data: newCustomer } = await POST(`/odata/v4/admin/Customers`, {
      name: 'Test customer for element skip', // also skipped since @Personal.data
      city: 'Munich',
      country: 'Germany',
      age: 30
    });

    const {
      data: { value: changes }
    } = await GET(`/odata/v4/admin/Customers(ID=${newCustomer.ID})/changes`);

    const ageChange = changes.find((c) => c.attribute === 'age');
    expect(ageChange).toBeTruthy();
    expect(ageChange.valueChangedTo).toBe('30');

    const cityChange = changes.find((c) => c.attribute === 'city');
    expect(cityChange).toBeFalsy();
  });

  it('tracks direct database modifications when DB entity has @changelog', async () => {
    // sap.capire.incidents.Incidents has @changelog at DB level
    // Direct INSERT into DB entity SHOULD be tracked
    const { Incidents } = cds.entities('sap.capire.incidents');
    const incidentID = cds.utils.uuid();

    await INSERT.into(Incidents).entries({
      ID: incidentID,
      title: 'Direct DB incident',
      date: '2025-03-10'
    });

    // Query changes from changelog table
    const changes = await SELECT.from('sap.changelog.Changes').where({
      entity: 'sap.capire.incidents.Incidents',
      entityKey: incidentID
    });

    // Should have changelog entries because DB entity has @changelog
    expect(changes.length).toBeGreaterThan(0);

    const dateChange = changes.find((c) => c.attribute === 'date');
    expect(dateChange).toBeTruthy();
    expect(dateChange.valueChangedTo).toEqual('2025-03-10');
  });

  it('honors @changelog: false on a nested composition-of-many target during a deep write', async () => {
    // SkipRoot -> mids[] (SkipMid) -> leaves[] (SkipLeaf); SkipLeaf is @changelog: false.
    // The leaf sits below a composition-of-many, so its skip must survive nested traversal.
    const rootID = cds.utils.uuid();
    const leafID = cds.utils.uuid();
    await POST('/odata/v4/variant-testing/SkipRoot', {
      ID: rootID,
      title: 'root',
      mids: [{ ID: cds.utils.uuid(), label: 'mid', leaves: [{ ID: leafID, note: 'LEAF-NOTE' }] }]
    });

    const leafChanges = await SELECT.from('sap.changelog.Changes').where({ entity: 'sap.change_tracking.SkipLeaf', entityKey: leafID });
    expect(leafChanges).toEqual([]);
  });

  it('Should not track if entity is annotated @changelog: false', async () => {
    const { data: record } = await POST(`/odata/v4/variant-testing/DifferentFieldTypes`, {
      number: 1,
      bool: true,
      title: 'My test-record'
    });

    await PATCH(`/odata/v4/variant-testing/NotTrackedDifferentFieldTypes(ID=${record.ID})`, {
      number: 2,
      bool: false
    });

    const changes = await SELECT.from('sap.changelog.Changes').where({
      entity: 'sap.change_tracking.DifferentFieldTypes',
      entityKey: record.ID
    });

    const createChanges = changes.filter((c) => c.modification === 'create');
    const updateChanges = changes.filter((c) => c.modification === 'update');
    expect(createChanges.length).toEqual(3);
    expect(updateChanges.length).toEqual(0);
  });

  // The Java test app sets the skip variables in its own handler (ChangeTrackingSkipHandler).
  // The failing write fails in the database service while it translates the query, before it sends SQL:
  // a database error would abort the transaction on PostgreSQL, and the next write could not run at all.
  describe.skipIf(isJava)('after a failed write that skips change tracking', () => {
    const updates = async (entity, ID) => (await SELECT.from('sap.changelog.Changes').where({ entity, entityKey: ID, modification: 'update' })).map((c) => `${c.attribute}:${c.valueChangedFrom}->${c.valueChangedTo}`);

    it('tracks the next write of the transaction when the entity was skipped', async () => {
      const ID = cds.utils.uuid();
      await INSERT.into('sap.change_tracking.DifferentFieldTypes').entries({ ID, title: 'first' });

      await cds.tx(async () => {
        const srv = await cds.connect.to('VariantTesting');
        // NotTrackedDifferentFieldTypes skips change tracking for the DB entity
        await expect(srv.run(UPDATE(srv.entities.NotTrackedDifferentFieldTypes).set({ title: 'x' }).where({ noSuchElement: 1 }))).rejects.toThrow('noSuchElement');
        await UPDATE('sap.change_tracking.DifferentFieldTypes', ID).with({ title: 'second' });
      });

      expect(await updates('sap.change_tracking.DifferentFieldTypes', ID)).toEqual(['title:first->second']);
    });

    it('tracks the next write of the transaction when the service was skipped', async () => {
      const ID = cds.utils.uuid();
      await INSERT.into('sap.capire.incidents.Incidents').entries({ ID, title: 'Incident', date: '2025-01-01' });

      await cds.tx({ user: new cds.User.Privileged() }, async () => {
        const srv = await cds.connect.to('IncidentsAdminService');
        // IncidentsAdminService skips change tracking for the whole transaction
        await expect(srv.run(UPDATE(srv.entities.Incidents).set({ title: 'x' }).where({ noSuchElement: 1 }))).rejects.toThrow('noSuchElement');
        await UPDATE('sap.capire.incidents.Incidents', ID).with({ date: '2025-01-02' });
      });

      expect(await updates('sap.capire.incidents.Incidents', ID)).toEqual(['date:2025-01-01->2025-01-02']);
    });
  });

  // The Java test app sets the skip variables in its own handler (ChangeTrackingSkipHandler), for every event.
  // OData requests do not reach the database as UPSERT on Node, so the tests run UPSERT through the service API.
  describe.skipIf(isJava)('UPSERT that skips change tracking', () => {
    const changes = async (entity, ID) => (await SELECT.from('sap.changelog.Changes').where({ entity, entityKey: ID })).map((c) => `${c.modification}:${c.attribute}:${c.valueChangedFrom}->${c.valueChangedTo}`);

    it('is not tracked through a service entity annotated with @changelog: false', async () => {
      const ID = cds.utils.uuid();

      await cds.tx(async () => {
        const srv = await cds.connect.to('VariantTesting');
        // NotTrackedDifferentFieldTypes skips change tracking for the DB entity
        await srv.run(UPSERT.into(srv.entities.NotTrackedDifferentFieldTypes).entries({ ID, title: 'first' })); // inserts
        await srv.run(UPSERT.into(srv.entities.NotTrackedDifferentFieldTypes).entries({ ID, title: 'second' })); // updates
        await UPDATE('sap.change_tracking.DifferentFieldTypes', ID).with({ title: 'third' });
      });

      expect(await changes('sap.change_tracking.DifferentFieldTypes', ID)).toEqual(['update:title:second->third']);
    });

    it('is not tracked through a service annotated with @changelog: false', async () => {
      const ID = cds.utils.uuid();

      await cds.tx({ user: new cds.User.Privileged() }, async () => {
        const srv = await cds.connect.to('IncidentsAdminService');
        // IncidentsAdminService skips change tracking for all its entities
        await srv.run(UPSERT.into(srv.entities.Incidents).entries({ ID, title: 'Incident', date: '2025-01-01' })); // inserts
        await srv.run(UPSERT.into(srv.entities.Incidents).entries({ ID, title: 'Incident', date: '2025-01-02' })); // updates
        await UPDATE('sap.capire.incidents.Incidents', ID).with({ date: '2025-01-03' });
      });

      expect(await changes('sap.capire.incidents.Incidents', ID)).toEqual(['update:date:2025-01-02->2025-01-03']);
    });
  });
});
