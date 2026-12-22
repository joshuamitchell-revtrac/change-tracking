using from '../../../index.cds';

namespace tz;

entity Events {
  key ID : UUID;
      at : DateTime @changelog @Common.Timezone: 'Europe/Berlin';
}

service EventService {
  entity Events as projection on tz.Events;
}
