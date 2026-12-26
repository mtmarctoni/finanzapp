/** Which way an entry was written. Stored in `entry_changes.via`. */
export type ChangeVia =
  | 'app'
  | 'duplicate'
  | 'recurring'
  | 'chat'
  | 'capture'
  | 'api'
  | 'agent';

/** What a line about an entry says happened. */
type ChangeAction = 'created' | 'changed' | 'confirmed' | 'deleted';

/**
 * An entry as it was stored at that moment. A line holds the whole row; these
 * are the columns that the window reads.
 */
export interface EntrySnapshot {
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  /** What is stored: on the shared account, the half of the owner. */
  cantidad: number;
  detalle1: string | null;
  detalle2: string | null;
  quien: string | null;
  tags: string[];
  dato_valor: number | null;
  dato_unidad: string | null;
  origen: string;
}

export interface EntryChange {
  id: string;
  created_at: string;
  action: ChangeAction;
  via: ChangeVia;
  /** The name of the key. Null when it was the owner or the Asistente. */
  actor_name: string | null;
  before: EntrySnapshot | null;
  after: EntrySnapshot | null;
  /** The text of the request, only from an agent. */
  sent: string | null;
}

export interface EntryHistory {
  /** When the entry itself was made, also for one without lines. */
  created_at: string | null;
  /** Oldest first. */
  lines: EntryChange[];
}
