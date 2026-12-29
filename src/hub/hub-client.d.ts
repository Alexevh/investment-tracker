// Generado por tools/build-client.mjs. No editar a mano.
/** Tipos públicos del protocolo de Personal Hub. Sin dependencias: se copian tal cual a hub-client.d.ts. */

export interface HubGoal {
  id: string;
  name: string;
  current: number;
  target: number;
  unit: string;
  completed: boolean;
}

export interface HubEvent {
  /** Identificador estable: volver a publicar el mismo id corrige el evento, no lo duplica. */
  id: string;
  /** `YYYY-MM-DD` (día local) o fecha y hora ISO 8601. */
  date: string;
  description: string;
  /** Texto corto en minúsculas, por ejemplo `karate`. Las misiones pueden filtrar por categoría. */
  category?: string;
}

export interface HubAppManifest {
  appId: string;
  appName: string;
  appDescription: string;
  appUrl: string;
  /** Nombre de un icono de Lucide admitido por el hub (`dumbbell`) o un emoji. Nunca una URL. */
  icon: string;
  /** Color `#rrggbb`. */
  color?: string;
  protocolVersion: number;
  lastUpdated: string;
  lastActivity?: string;
  level?: number;
  xp?: number;
  /** Porcentaje de 0 a 100. */
  progress?: number;
  stats?: Record<string, number | string>;
  goals?: HubGoal[];
  recentEvents?: HubEvent[];
}

/** Lo que escribe cada app: la versión del protocolo y la fecha las completa la biblioteca. */
export type HubSummaryInput = Omit<HubAppManifest, 'protocolVersion' | 'lastUpdated'> & { lastUpdated?: string };

/** Constancia de un respaldo hecho por la app. Es solo el registro: el archivo nunca pasa por el hub. */
export interface HubBackupRecord {
  id: string;
  /** Fecha y hora ISO 8601. */
  date: string;
  /** Formato del archivo, por ejemplo `homefinance-json`. */
  format: string;
  formatVersion: string;
  fileName?: string;
  sizeBytes?: number;
  note?: string;
}

export type HubErrorCode =
  | 'unavailable' // El navegador no ofrece IndexedDB (modo privado, permisos).
  | 'invalid' // Los datos no cumplen el protocolo.
  | 'conflict' // Otra app ya publica con ese appId.
  | 'incompatible' // Hay un registro de una versión más nueva del protocolo.
  | 'quota' // No queda espacio.
  | 'storage'; // Cualquier otro error de la base.

export type HubResult<T> = { ok: true; value: T } | { ok: false; code: HubErrorCode; message: string };

/** Ninguna función lanza excepciones: una falla del hub nunca debe afectar a la app que publica. */
export interface HubClientApi {
  /** Crea o actualiza el resumen de una app. Los eventos incluidos se agregan al historial sin duplicarse. */
  /**
   * Con `replaceEvents: true`, `recentEvents` es la actividad completa de la app: lo que ya no está se quita del hub.
   * En ese modo se omiten los eventos inválidos y se conservan los 5000 más recientes.
   */
  publishHubSummary(summary: HubSummaryInput, options?: { takeover?: boolean; replaceEvents?: boolean }): Promise<HubResult<HubAppManifest>>;
  /**
   * La forma más simple de integrarse: llamala al abrir la app y tras cada cambio. Espera un momento a que terminen
   * los cambios (o a que la pestaña se oculte), arma el resumen con `build` y publica con `replaceEvents`.
   * Si `build` devuelve null, no publica. Nunca lanza: los errores van a la consola.
   */
  scheduleHubSync(build: () => HubSummaryInput | null, delayMs?: number): void;
  getHubSummary(appId: string): Promise<HubResult<HubAppManifest | null>>;
  /** Quita el resumen del hub. Con `events: true` también quita los eventos publicados. */
  removeHubSummary(appId: string, options?: { events?: boolean }): Promise<HubResult<void>>;
  /** Publica o corrige uno o varios eventos. */
  publishHubEvent(appId: string, event: HubEvent | HubEvent[]): Promise<HubResult<number>>;
  /** Quita un evento que se borró en la app. */
  removeHubEvent(appId: string, eventId: string): Promise<HubResult<void>>;
  /** Deja constancia de un respaldo. Nunca pisa uno anterior: si el id ya existe, no cambia nada. */
  publishHubBackup(appId: string, backup: HubBackupRecord): Promise<HubResult<void>>;
  /**
   * Atiende los pedidos de respaldo del hub mientras la app está abierta.
   * La app decide qué hacer (lo recomendable: mostrar un aviso y exportar cuando el usuario lo confirme).
   * Devuelve una función para dejar de escuchar.
   */
  onHubBackupRequest(appId: string, handler: () => void): () => void;
  /** Igual que `onHubBackupRequest`, con el aviso ya resuelto: muestra una barra y exporta solo si la persona acepta. */
  offerHubBackup(appId: string, onAccept: () => void): () => void;
}

export declare const publishHubSummary: HubClientApi['publishHubSummary'];
export declare const scheduleHubSync: HubClientApi['scheduleHubSync'];
export declare const getHubSummary: HubClientApi['getHubSummary'];
export declare const removeHubSummary: HubClientApi['removeHubSummary'];
export declare const publishHubEvent: HubClientApi['publishHubEvent'];
export declare const removeHubEvent: HubClientApi['removeHubEvent'];
export declare const publishHubBackup: HubClientApi['publishHubBackup'];
export declare const onHubBackupRequest: HubClientApi['onHubBackupRequest'];
export declare const offerHubBackup: HubClientApi['offerHubBackup'];
export declare const PROTOCOL_VERSION: 1;
export declare const MAX_EVENTS_PER_APP: number;
