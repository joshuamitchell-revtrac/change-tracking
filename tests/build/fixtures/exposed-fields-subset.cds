using from '../../../index.cds';

namespace my;

entity Scoped {
  key ID          : UUID;
      publicField : String @changelog;
      secret      : String @changelog;
}

service MyService {
  entity ScopedNarrow as projection on my.Scoped excluding { secret };
}
