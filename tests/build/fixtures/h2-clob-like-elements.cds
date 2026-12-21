using from '../../../index.cds';

namespace my;

// H2 stores arrayed elements as NCLOB and Map elements as JSON.
// Kept out of the shared bookshop model, which is also deployed to HANA,
// where the generated update triggers would compare these NCLOB columns with `<>`.
entity Things {
  key ID    : UUID;
      title : String      @changelog;
      tags  : many String @changelog;
      meta  : Map         @changelog;
}
