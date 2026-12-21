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
