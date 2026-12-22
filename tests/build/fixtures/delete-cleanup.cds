using from '../../../index.cds';

namespace delcleanup;

entity Orders {
  key ID    : UUID;
      title : String @changelog;
}

service DeleteCleanupService {
  entity Orders as projection on delcleanup.Orders;
}
