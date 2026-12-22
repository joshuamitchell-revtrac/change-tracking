const cds = require('@sap/cds');
const bookshop = require('path').resolve(__dirname, './../bookshop');
const { GET, POST, PATCH, DELETE, defaults } = cds.test(bookshop);
defaults.auth = { username: 'alice', password: '' };

describe('change log generation', () => {
  describe('4-level composition hierarchy (GrandRootSample -> RootSample -> Level1Sample -> Level2Sample)', () => {
    it('links changes through all 4 levels when creating the deepest entity', async () => {
      const adminService = await cds.connect.to('AdminService');
      const { ChangeView } = adminService.entities;

      const grandRootID = cds.utils.uuid();
      const rootID = cds.utils.uuid();
      const lvl1ID = cds.utils.uuid();

      // Create 3-level hierarchy first
      await POST(`/odata/v4/variant-testing/GrandRootSample`, {
        ID: grandRootID,
        title: 'GrandRoot title',
        children: [
          {
            ID: rootID,
            title: 'Root title',
            children: [
              {
                ID: lvl1ID,
                title: 'Level1 title'
              }
            ]
          }
        ]
      });

      const changesBefore = await SELECT.from(ChangeView).where`entityKey in ${[grandRootID, rootID, lvl1ID]}`;
      expect(changesBefore.length).toBeGreaterThan(0);
      const transactionID = changesBefore[0].transactionID;

      // Now create a Level2Sample on the existing Level1Sample
      const lvl2ID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/Level1Sample(ID='${lvl1ID}')/children`, {
        ID: lvl2ID,
        title: 'New Level2 title'
      });

      const changes = await SELECT.from(ChangeView).where`entityKey in ${[grandRootID, rootID, lvl1ID, lvl2ID]} and transactionID != ${transactionID}`;

      // Expect 4 changelog entries forming a full chain
      expect(changes.length).toEqual(4);

      const grandRootChange = changes.find((c) => c.entityKey === grandRootID);
      expect(grandRootChange).toMatchObject({
        entity: 'sap.change_tracking.GrandRootSample',
        attribute: 'children',
        modification: 'update',
        parent_ID: null,
        valueDataType: 'cds.Composition'
      });

      const rootChange = changes.find((c) => c.entityKey === rootID);
      expect(rootChange).toMatchObject({
        entity: 'sap.change_tracking.RootSample',
        attribute: 'children',
        modification: 'update',
        parent_ID: grandRootChange.ID,
        valueDataType: 'cds.Composition'
      });

      const lvl1Change = changes.find((c) => c.entityKey === lvl1ID);
      expect(lvl1Change).toMatchObject({
        entity: 'sap.change_tracking.Level1Sample',
        attribute: 'children',
        modification: 'update',
        parent_ID: rootChange.ID,
        valueDataType: 'cds.Composition'
      });

      const lvl2Change = changes.find((c) => c.entityKey === lvl2ID);
      expect(lvl2Change).toMatchObject({
        entity: 'sap.change_tracking.Level2Sample',
        attribute: 'title',
        modification: 'create',
        parent_ID: lvl1Change.ID,
        valueChangedFrom: null,
        valueChangedTo: 'New Level2 title'
      });
    });

    it('links changes through all 4 levels when updating the deepest entity', async () => {
      const adminService = await cds.connect.to('AdminService');
      const { ChangeView } = adminService.entities;

      const grandRootID = cds.utils.uuid();
      const rootID = cds.utils.uuid();
      const lvl1ID = cds.utils.uuid();
      const lvl2ID = cds.utils.uuid();

      // Create full 4-level hierarchy
      await POST(`/odata/v4/variant-testing/GrandRootSample`, {
        ID: grandRootID,
        title: 'GrandRoot title',
        children: [
          {
            ID: rootID,
            title: 'Root title',
            children: [
              {
                ID: lvl1ID,
                title: 'Level1 title',
                children: [
                  {
                    ID: lvl2ID,
                    title: 'Level2 title'
                  }
                ]
              }
            ]
          }
        ]
      });

      const changesBefore = await SELECT.from(ChangeView).where`entityKey in ${[grandRootID, rootID, lvl1ID, lvl2ID]}`;
      expect(changesBefore.length).toBeGreaterThan(0);
      const transactionID = changesBefore[0].transactionID;

      // Update the deepest entity (Level2Sample)
      await PATCH(`/odata/v4/variant-testing/Level2Sample(ID='${lvl2ID}')`, {
        title: 'Level2 title updated'
      });

      const changes = await SELECT.from(ChangeView).where`entityKey in ${[grandRootID, rootID, lvl1ID, lvl2ID]} and transactionID != ${transactionID}`;

      // Expect 4 changelog entries forming a full chain:
      // GrandRootSample.children (great-grandparent) -> RootSample.children (grandparent) -> Level1Sample.children (parent) -> Level2Sample.title (leaf)
      expect(changes.length).toEqual(4);

      // Level 1: GrandRootSample.children composition entry
      const grandRootChange = changes.find((c) => c.entityKey === grandRootID);
      expect(grandRootChange).toMatchObject({
        entity: 'sap.change_tracking.GrandRootSample',
        attribute: 'children',
        modification: 'update',
        parent_ID: null,
        valueDataType: 'cds.Composition',
        // Root objectID : [ID, title]
        objectID: `${rootID}, Root title`
      });

      // Level 2: RootSample.children composition entry
      const rootChange = changes.find((c) => c.entityKey === rootID);
      expect(rootChange).toMatchObject({
        entity: 'sap.change_tracking.RootSample',
        attribute: 'children',
        modification: 'update',
        parent_ID: grandRootChange.ID,
        valueDataType: 'cds.Composition',
        // Level1Sample objectID : [ID, title, parent.ID]
        objectID: `${lvl1ID}, Level1 title, ${rootID}`
      });

      // Level 3: Level1Sample.children composition entry (parent, links to grandparent)
      const lvl1Change = changes.find((c) => c.entityKey === lvl1ID);
      expect(lvl1Change).toMatchObject({
        entity: 'sap.change_tracking.Level1Sample',
        attribute: 'children',
        modification: 'update',
        parent_ID: rootChange.ID,
        valueDataType: 'cds.Composition'
      });

      // Level 4: Level2Sample.title field change (leaf, links to parent)
      const lvl2Change = changes.find((c) => c.entityKey === lvl2ID);
      expect(lvl2Change).toMatchObject({
        entity: 'sap.change_tracking.Level2Sample',
        attribute: 'title',
        modification: 'update',
        parent_ID: lvl1Change.ID,
        valueChangedFrom: 'Level2 title',
        valueChangedTo: 'Level2 title updated'
      });
    });

    it('links changes through all 4 levels when deleting the deepest entity', async () => {
      const adminService = await cds.connect.to('AdminService');
      const { ChangeView } = adminService.entities;

      const grandRootID = cds.utils.uuid();
      const rootID = cds.utils.uuid();
      const lvl1ID = cds.utils.uuid();
      const lvl2ID = cds.utils.uuid();

      // Create full 4-level hierarchy
      await POST(`/odata/v4/variant-testing/GrandRootSample`, {
        ID: grandRootID,
        title: 'GrandRoot title',
        children: [
          {
            ID: rootID,
            title: 'Root title',
            children: [
              {
                ID: lvl1ID,
                title: 'Level1 title',
                children: [
                  {
                    ID: lvl2ID,
                    title: 'Level2 to delete'
                  }
                ]
              }
            ]
          }
        ]
      });

      const changesBefore = await SELECT.from(ChangeView).where`entityKey in ${[grandRootID, rootID, lvl1ID, lvl2ID]}`;
      expect(changesBefore.length).toBeGreaterThan(0);
      const transactionID = changesBefore[0].transactionID;

      // Delete the deepest entity
      await DELETE(`/odata/v4/variant-testing/Level2Sample(ID='${lvl2ID}')`);

      const changes = await SELECT.from(ChangeView).where`entityKey in ${[grandRootID, rootID, lvl1ID, lvl2ID]} and transactionID != ${transactionID}`;

      // Expect 4 changelog entries forming a full chain
      expect(changes.length).toEqual(4);

      const grandRootChange = changes.find((c) => c.entityKey === grandRootID);
      expect(grandRootChange).toMatchObject({
        entity: 'sap.change_tracking.GrandRootSample',
        attribute: 'children',
        modification: 'update',
        parent_ID: null,
        valueDataType: 'cds.Composition'
      });

      const rootChange = changes.find((c) => c.entityKey === rootID);
      expect(rootChange).toMatchObject({
        entity: 'sap.change_tracking.RootSample',
        attribute: 'children',
        modification: 'update',
        parent_ID: grandRootChange.ID,
        valueDataType: 'cds.Composition'
      });

      const lvl1Change = changes.find((c) => c.entityKey === lvl1ID);
      expect(lvl1Change).toMatchObject({
        entity: 'sap.change_tracking.Level1Sample',
        attribute: 'children',
        modification: 'update',
        parent_ID: rootChange.ID,
        valueDataType: 'cds.Composition'
      });

      const lvl2Change = changes.find((c) => c.entityKey === lvl2ID);
      expect(lvl2Change).toMatchObject({
        entity: 'sap.change_tracking.Level2Sample',
        attribute: 'title',
        modification: 'delete',
        parent_ID: lvl1Change.ID,
        valueChangedFrom: 'Level2 to delete',
        valueChangedTo: null
      });
    });
  });

  describe('3-level composition hierarchy with composite keys (CkRoot -> CkMid -> CkLeaf)', () => {
    // Composite entity keys are encoded as `<len>,<value>;<len>,<value>`
    const compositeKey = (...values) => values.map((v) => `${String(v).length},${v}`).join(';');

    async function createHierarchy() {
      const year = Math.floor(Math.random() * 9000) + 1000;
      const code = cds.utils.uuid().slice(0, 8);
      const region = cds.utils.uuid().slice(0, 8);
      const seq = 7;
      const leafID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/CkRoot`, {
        year,
        code,
        title: 'Root title',
        mids: [{ region, seq, name: 'Mid name', leaves: [{ ID: leafID, note: 'Leaf note' }] }]
      });
      return { year, code, region, seq, leafID, rootKey: compositeKey(year, code), midKey: compositeKey(region, seq) };
    }

    async function chainChanges({ rootKey, midKey }, leafID, excludeTransactionID) {
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      const changes = excludeTransactionID
        ? await SELECT.from(ChangeView).where`entityKey in ${[rootKey, midKey, leafID]} and transactionID != ${excludeTransactionID}`
        : await SELECT.from(ChangeView).where`entityKey in ${[rootKey, midKey, leafID]}`;
      const rootComp = changes.find((c) => c.entity === 'sap.change_tracking.CkRoot' && c.attribute === 'mids');
      const midComp = changes.find((c) => c.entity === 'sap.change_tracking.CkMid' && c.attribute === 'leaves');
      const leafChange = changes.find((c) => c.entity === 'sap.change_tracking.CkLeaf' && c.attribute === 'note');
      return { changes, rootComp, midComp, leafChange };
    }

    function expectLinkedChain({ rootComp, midComp, leafChange }, h, leafID) {
      // Ancestor composition entry shows the affected child (CkMid objectID: [name])
      expect(rootComp).toMatchObject({ entityKey: h.rootKey, modification: 'update', valueDataType: 'cds.Composition', parent_ID: null, objectID: 'Mid name' });
      expect(midComp).toMatchObject({ entityKey: h.midKey, modification: 'update', valueDataType: 'cds.Composition', parent_ID: rootComp.ID });
      expect(leafChange).toMatchObject({ entityKey: leafID, parent_ID: midComp.ID });
    }

    it('links changes through all levels when creating a leaf on an existing intermediate entity', async () => {
      const h = await createHierarchy();
      const { changes: before } = await chainChanges(h, h.leafID);
      const transactionID = before[0].transactionID;

      const newLeafID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/CkMid(region='${h.region}',seq=${h.seq})/leaves`, { ID: newLeafID, note: 'New leaf note' });

      const result = await chainChanges(h, newLeafID, transactionID);
      expect(result.changes.length).toEqual(3);
      expectLinkedChain(result, h, newLeafID);
      expect(result.leafChange).toMatchObject({ modification: 'create', valueChangedFrom: null, valueChangedTo: 'New leaf note' });
    });

    it('links changes through all levels when updating the leaf', async () => {
      const h = await createHierarchy();
      const { changes: before } = await chainChanges(h, h.leafID);
      const transactionID = before[0].transactionID;

      await PATCH(`/odata/v4/variant-testing/CkLeaf(ID=${h.leafID})`, { note: 'Leaf note updated' });

      const result = await chainChanges(h, h.leafID, transactionID);
      expect(result.changes.length).toEqual(3);
      expectLinkedChain(result, h, h.leafID);
      expect(result.leafChange).toMatchObject({ modification: 'update', valueChangedFrom: 'Leaf note', valueChangedTo: 'Leaf note updated' });
    });

    it('links changes through all levels when deleting the leaf', async () => {
      const h = await createHierarchy();
      const { changes: before } = await chainChanges(h, h.leafID);
      const transactionID = before[0].transactionID;

      await DELETE(`/odata/v4/variant-testing/CkLeaf(ID=${h.leafID})`);

      const result = await chainChanges(h, h.leafID, transactionID);
      expect(result.changes.length).toEqual(3);
      expectLinkedChain(result, h, h.leafID);
      expect(result.leafChange).toMatchObject({ modification: 'delete', valueChangedFrom: 'Leaf note', valueChangedTo: null });
    });

    it("exposes leaf changes through the root's changes association", async () => {
      const h = await createHierarchy();
      const newLeafID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/CkMid(region='${h.region}',seq=${h.seq})/leaves`, { ID: newLeafID, note: 'New leaf note' });
      await PATCH(`/odata/v4/variant-testing/CkLeaf(ID=${newLeafID})`, { note: 'New leaf note updated' });

      const {
        data: { value: changes }
      } = await GET(`/odata/v4/variant-testing/CkRoot(year=${h.year},code='${h.code}')/changes`);

      const leafNotes = changes.filter((c) => c.attribute === 'note' && c.entityKey === newLeafID);
      expect(leafNotes.map((c) => c.modification).sort()).toEqual(['create', 'update']);
      expect(changes.some((c) => c.attribute === 'title' && c.entityKey === h.rootKey)).toBe(true);
      expect(changes.some((c) => c.attribute === 'name' && c.entityKey === h.midKey)).toBe(true);
    });
  });

  describe('3-level composition hierarchy whose leaf backlink lists the composite key out of order (FkOrderRoot -> FkOrderMid -> FkOrderLeaf)', () => {
    // FkOrderLeaf.mid lists FkOrderMid's keys (region, seq) as { seq, region }. A sibling
    // mid under another root with the key values swapped must not be picked up instead.
    async function createSwappedMids() {
      const x = cds.utils.uuid().slice(0, 8);
      const y = cds.utils.uuid().slice(0, 4);
      const rootID = cds.utils.uuid();
      const otherRootID = cds.utils.uuid();
      const leafID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/FkOrderRoot`, { ID: rootID, title: 'Root', mids: [{ region: x, seq: y, name: 'Mid x-y', leaves: [{ ID: leafID, note: 'Leaf note' }] }] });
      await POST(`/odata/v4/variant-testing/FkOrderRoot`, { ID: otherRootID, title: 'Other root', mids: [{ region: y, seq: x, name: 'Mid y-x' }] });
      return { x, y, rootID, leafID, midKey: `${x.length},${x};${y.length},${y}` };
    }

    async function expectChainToRightRoot(noteChange, h) {
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      const midComp = await SELECT.one.from(ChangeView).where({ ID: noteChange.parent_ID });
      expect(midComp).toMatchObject({ entity: 'sap.change_tracking.FkOrderMid', attribute: 'leaves', valueDataType: 'cds.Composition', entityKey: h.midKey, objectID: 'Mid x-y' });
      const rootComp = await SELECT.one.from(ChangeView).where({ ID: midComp.parent_ID });
      // Ancestor composition entry shows the affected child (FkOrderMid objectID: [name])
      expect(rootComp).toMatchObject({ entity: 'sap.change_tracking.FkOrderRoot', attribute: 'mids', valueDataType: 'cds.Composition', entityKey: h.rootID, objectID: 'Mid x-y', parent_ID: null });
    }

    it('links a new leaf through its own mid to its own root', async () => {
      const h = await createSwappedMids();
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      const newLeafID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/FkOrderMid(region='${h.x}',seq='${h.y}')/leaves`, { ID: newLeafID, note: 'New leaf note' });

      const noteChange = await SELECT.one.from(ChangeView).where({ entityKey: newLeafID, attribute: 'note' });
      expect(noteChange).toMatchObject({ modification: 'create', valueChangedTo: 'New leaf note' });
      await expectChainToRightRoot(noteChange, h);
    });

    it('links an updated leaf through its own mid to its own root', async () => {
      const h = await createSwappedMids();
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      await PATCH(`/odata/v4/variant-testing/FkOrderLeaf(ID=${h.leafID})`, { note: 'Leaf note updated' });

      const noteChange = await SELECT.one.from(ChangeView).where({ entityKey: h.leafID, attribute: 'note', modification: 'update' });
      expect(noteChange).toMatchObject({ valueChangedFrom: 'Leaf note', valueChangedTo: 'Leaf note updated' });
      await expectChainToRightRoot(noteChange, h);
    });
  });

  describe('3-level composition hierarchy whose leaf backlink covers only part of the composite key (PkRoot -> PkMid -> PkLeaf)', () => {
    // PkLeaf.mid is `Association to PkMid { region }`: every PkMid of the region owns the leaf, so its
    // changes cannot be linked to the composition entry of one PkMid and are recorded without a parent.
    async function createLeafUnderTwoMids() {
      const region = cds.utils.uuid().slice(0, 8);
      const rootID = cds.utils.uuid();
      const leafID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/PkRoot`, {
        ID: rootID,
        title: 'Root',
        mids: [
          { region, seq: 1, name: 'Mid 1', leaves: [{ ID: leafID, note: 'Leaf note' }] },
          { region, seq: 2, name: 'Mid 2' }
        ]
      });
      return { region, rootID, leafID };
    }

    async function expectNoPkMidLeavesEntry({ region }) {
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      const midKeys = [region, `${region.length},${region};1,1`, `${region.length},${region};1,2`];
      const entries = await SELECT.from(ChangeView).where({ entity: 'sap.change_tracking.PkMid', attribute: 'leaves', entityKey: { in: midKeys } });
      expect(entries).toEqual([]);
    }

    it('records a created leaf without a parent and still links its mids to the root', async () => {
      const h = await createLeafUnderTwoMids();
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;

      const noteChange = await SELECT.one.from(ChangeView).where({ entityKey: h.leafID, attribute: 'note' });
      expect(noteChange).toMatchObject({ entity: 'sap.change_tracking.PkLeaf', modification: 'create', valueChangedTo: 'Leaf note', objectID: h.leafID, parent_ID: null });
      await expectNoPkMidLeavesEntry(h);

      // The mids' own backlink covers the root's key: their changes stay linked to the root
      const midNameChange = await SELECT.one.from(ChangeView).where({ entity: 'sap.change_tracking.PkMid', entityKey: `${h.region.length},${h.region};1,1`, attribute: 'name' });
      expect(midNameChange).toMatchObject({ modification: 'create', valueChangedTo: 'Mid 1', objectID: 'Mid 1' });
      const rootComp = await SELECT.one.from(ChangeView).where({ ID: midNameChange.parent_ID });
      expect(rootComp).toMatchObject({ entity: 'sap.change_tracking.PkRoot', attribute: 'mids', valueDataType: 'cds.Composition', entityKey: h.rootID, parent_ID: null });
    });

    it('records an updated leaf without a parent', async () => {
      const h = await createLeafUnderTwoMids();
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      await PATCH(`/odata/v4/variant-testing/PkLeaf(ID=${h.leafID})`, { note: 'Leaf note updated' });

      const noteChange = await SELECT.one.from(ChangeView).where({ entityKey: h.leafID, attribute: 'note', modification: 'update' });
      expect(noteChange).toMatchObject({ entity: 'sap.change_tracking.PkLeaf', valueChangedFrom: 'Leaf note', valueChangedTo: 'Leaf note updated', objectID: h.leafID, parent_ID: null });
      await expectNoPkMidLeavesEntry(h);
    });
  });

  describe('3-level composition hierarchy whose middle backlink covers only part of the composite key (PkTop -> PkMiddle -> PkBottom)', () => {
    // PkMiddle.top is `Association to PkTop { a }`: bottom changes are linked to their PkMiddle,
    // whose composition entry has no parent, as no single PkTop can be identified.
    it('links bottom changes to their middle and stops there', async () => {
      const { ChangeView } = (await cds.connect.to('AdminService')).entities;
      const a = cds.utils.uuid().slice(0, 8);
      const middleID = cds.utils.uuid();
      const bottomID = cds.utils.uuid();
      await POST(`/odata/v4/variant-testing/PkTop`, { a, b: '1', title: 'Top 1' });
      await POST(`/odata/v4/variant-testing/PkTop`, { a, b: '2', title: 'Top 2' });
      await POST(`/odata/v4/variant-testing/PkMiddle`, { ID: middleID, top_a: a, name: 'Middle', bottoms: [{ ID: bottomID, note: 'Bottom note' }] });

      const noteChange = await SELECT.one.from(ChangeView).where({ entityKey: bottomID, attribute: 'note' });
      expect(noteChange).toMatchObject({ entity: 'sap.change_tracking.PkBottom', modification: 'create', valueChangedTo: 'Bottom note' });
      const middleComp = await SELECT.one.from(ChangeView).where({ ID: noteChange.parent_ID });
      expect(middleComp).toMatchObject({ entity: 'sap.change_tracking.PkMiddle', attribute: 'bottoms', valueDataType: 'cds.Composition', entityKey: middleID, objectID: 'Middle', parent_ID: null });

      await PATCH(`/odata/v4/variant-testing/PkBottom(ID=${bottomID})`, { note: 'Bottom note updated' });
      const updateChange = await SELECT.one.from(ChangeView).where({ entityKey: bottomID, attribute: 'note', modification: 'update' });
      expect(updateChange).toMatchObject({ valueChangedFrom: 'Bottom note', valueChangedTo: 'Bottom note updated' });
      const updateMiddleComp = await SELECT.one.from(ChangeView).where({ ID: updateChange.parent_ID });
      expect(updateMiddleComp).toMatchObject({ entity: 'sap.change_tracking.PkMiddle', attribute: 'bottoms', entityKey: middleID, parent_ID: null });

      const topEntries = await SELECT.from(ChangeView).where({ entity: 'sap.change_tracking.PkTop', attribute: 'middles', entityKey: { in: [a, `${a.length},${a};1,1`, `${a.length},${a};1,2`] } });
      expect(topEntries).toEqual([]);
    });
  });

  it('tracks changes when custom actions modify entities in the composition hierarchy', async () => {
    const adminService = await cds.connect.to('AdminService');
    const { ChangeView } = adminService.entities;

    const rootID = cds.utils.uuid();
    const lvl1ID = cds.utils.uuid();
    const lvl2ID = cds.utils.uuid();

    await POST(`/odata/v4/variant-testing/RootSample`, {
      ID: rootID,
      title: 'RootSample title',
      children: [
        {
          ID: lvl1ID,
          title: 'Level1Sample title',
          children: [
            {
              ID: lvl2ID,
              title: 'Level2Sample title'
            }
          ]
        }
      ]
    });
    const orderID = cds.utils.uuid();
    const orderItemID = cds.utils.uuid();
    const noteID = cds.utils.uuid();

    await POST(`/odata/v4/admin/Order`, { ID: orderID, orderItems: [{ ID: orderItemID, notes: [{ ID: noteID }] }] });
    await POST(`/odata/v4/admin/Order(ID=${orderID})/orderItems(ID=${orderItemID})/notes(ID=${noteID})/AdminService.activate`, { ID: lvl2ID });

    let changes = await SELECT.from(ChangeView).where({
      entity: 'sap.capire.bookshop.OrderItemNote',
      entityKey: noteID,
      attribute: 'ActivationStatus'
    });
    expect(changes.length).toEqual(1);
    expect(changes[0].valueChangedFrom).toEqual(null);
    expect(changes[0].valueChangedTo).toEqual('VALID');
    expect(changes[0].parent_ID).not.toBeNull();
    expect(changes[0].parent_entityKey).toEqual(orderItemID);
    expect(changes[0].parent_entity).toEqual('sap.capire.bookshop.OrderItem');

    changes = await SELECT.from(ChangeView).where({
      entity: 'sap.change_tracking.Level2Sample',
      modification: 'update',
      entityKey: lvl2ID,
      attribute: 'title'
    });
    expect(changes.length).toEqual(1);
    expect(changes[0].valueChangedFrom).toEqual('Level2Sample title');
    expect(changes[0].valueChangedTo).toEqual('Game Science');
    expect(changes[0].parent_ID).not.toBeNull();
    expect(changes[0].parent_entityKey).toEqual(lvl1ID);
    expect(changes[0].parent_entity).toEqual('sap.change_tracking.Level1Sample');
  });
});
