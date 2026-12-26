/** Which way an entry was written. Stored in `entry_changes.via`. */
export type ChangeVia =
  | 'app'
  | 'duplicate'
  | 'recurring'
  | 'chat'
  | 'capture'
  | 'api'
  | 'agent';
