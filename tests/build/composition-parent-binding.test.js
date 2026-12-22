const cds = require('@sap/cds');
const { prepareCSNForTriggers } = require('../../lib/utils/trigger-utils.js');
const { getCompositionParentBinding } = require('../../lib/utils/change-tracking.js');

void cds.test;

describe('composition parent binding', () => {
  // Consumers bind the returned foreign key columns positionally against the parent's keys,
  // so they must come back in the parent's key order, whatever order the backlink lists them in.
  const { runtimeCSN } = prepareCSNForTriggers(
    cds.compile(`
      namespace my;
      entity Parent {
        key region   : String;
        key seq      : String;
            name     : String;
            children : Composition of many Child on children.parent = $self;
            aliased  : Composition of many AliasedChild on aliased.parent = $self;
            unmanaged : Composition of many UnmanagedChild on unmanaged.parent = $self;
      }
      entity Child { key ID : UUID; parent : Association to Parent { seq, region }; }
      // Aliased foreign keys get columns named after the alias (parent_s, parent_r)
      entity AliasedChild { key ID : UUID; parent : Association to Parent { seq as s, region as r }; }
      entity UnmanagedChild {
        key ID         : UUID;
            parent_seq : String;
            parent_reg : String;
            parent     : Association to Parent on parent.seq = parent_seq and parent.region = parent_reg;
      }
      entity ReversedChild {
        key ID         : UUID;
            parent_seq : String;
            parent_reg : String;
            parent     : Association to Parent on parent_reg = parent.region and parent.seq = parent_seq;
      }
      // Binds as many columns as Parent has keys, but name instead of the key seq
      entity NonKeyChild { key ID : UUID; parent : Association to Parent { region, name }; }
    `)
  );
  const parent = runtimeCSN.definitions['my.Parent'];

  it('returns the foreign keys in the order of the parent keys', () => {
    expect(getCompositionParentBinding(runtimeCSN.definitions['my.Child'], parent)).toEqual(['parent_region', 'parent_seq']);
  });

  it('returns aliased foreign keys in the order of the parent keys they point to', () => {
    expect(getCompositionParentBinding(runtimeCSN.definitions['my.AliasedChild'], parent)).toEqual(['parent_r', 'parent_s']);
  });

  it('returns the foreign keys of an unmanaged backlink in the order of the parent keys', () => {
    expect(getCompositionParentBinding(runtimeCSN.definitions['my.UnmanagedChild'], parent)).toEqual(['parent_reg', 'parent_seq']);
  });

  it('returns the foreign keys of an unmanaged backlink whose on condition lists the operands in either order', () => {
    expect(getCompositionParentBinding(runtimeCSN.definitions['my.ReversedChild'], parent)).toEqual(['parent_reg', 'parent_seq']);
  });

  it('returns no foreign keys for a backlink that does not bind every key of the parent', () => {
    expect(getCompositionParentBinding(runtimeCSN.definitions['my.NonKeyChild'], parent)).toEqual([]);
  });
});
