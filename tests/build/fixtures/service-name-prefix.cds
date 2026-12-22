using from '../../../index.cds';

namespace prefix;

entity Status {
  key code  : String;
      descr : localized String;
}

entity Orders {
  key ID     : UUID;
      status : Association to Status @changelog: [status.descr];
}

entity Items {
  key ID   : UUID;
      text : String @changelog;
}

// Defined before `Shop`, whose name is a prefix of this one
service ShopAdmin {
  entity Orders as projection on prefix.Orders;
}

service Shop {
  entity Items as projection on prefix.Items;
}
