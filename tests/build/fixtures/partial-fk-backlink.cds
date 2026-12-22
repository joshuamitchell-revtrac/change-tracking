using from '../../../index.cds';
using {cuid} from '@sap/cds/common';

namespace my;

entity Root : cuid {
  title : String @changelog;
  mids  : Composition of many Mid on mids.root = $self;
}

@changelog: [name]
entity Mid {
  key region : String;
  key seq    : Integer;
      root   : Association to Root;
      name   : String @changelog;
      leaves : Composition of many Leaf on leaves.mid = $self;
}

// The backlink covers only part of Mid's composite key
entity Leaf : cuid {
  mid  : Association to Mid { region };
  note : String @changelog;
}

// The backlink one level up covers only part of Top's composite key
entity Top {
  key a       : String;
  key b       : String;
      title   : String @changelog;
      middles : Composition of many Middle on middles.top = $self;
}

entity Middle : cuid {
  top     : Association to Top { a };
  name    : String @changelog;
  bottoms : Composition of many Bottom on bottoms.middle = $self;
}

entity Bottom : cuid {
  middle : Association to Middle;
  note   : String @changelog;
}

// The backlinks bind as many columns as Pair has keys, but not all of its keys
// (ByName binds `name` instead of `seq`), or all of its keys with the operands of
// the on condition in either order (Reversed)
@changelog: [name]
entity Pair {
  key region   : String;
  key seq      : Integer;
      name     : String;
      byName   : Composition of many ByName on byName.pair = $self;
      reversed : Composition of many Reversed on reversed.pair = $self;
}

entity ByName : cuid {
  pair : Association to Pair { region, name };
  note : String @changelog;
}

entity Reversed : cuid {
  pair_region : String;
  pair_seq    : Integer;
  pair        : Association to Pair on pair_region = pair.region and pair.seq = pair_seq;
  note        : String @changelog;
}
