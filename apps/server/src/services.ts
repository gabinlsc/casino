import type { ServerEnv } from '@casino/shared';
import type { Db } from './db/pool';
import { PrivacyService } from './users/privacy';
import { UserService } from './users/service';

/** Services métier, assemblés une fois (au démarrage, ou par test). */
export interface Services {
  users: UserService;
  privacy: PrivacyService;
}

export function createServices(_env: ServerEnv, db: Db): Services {
  const privacy = new PrivacyService(db);
  const users = new UserService(db);
  return { users, privacy };
}
