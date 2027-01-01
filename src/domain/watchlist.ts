import { D, toNum } from './money';
import type { WatchItem } from './types';

export type AlertState = 'TRIGGERED' | 'WAITING' | 'NO_PRICE' | 'NO_TARGET';
/** Posición del precio respecto del objetivo. */
export type PricePosition = 'REACHED' | 'BELOW' | 'ABOVE';

export interface WatchEvaluation {
  price: number | null;
  /** (precio − objetivo) / objetivo × 100. Negativo = por debajo del objetivo. */
  diffPct: number | null;
  position: PricePosition | null;
  state: AlertState;
  message: string;
}

/** (precio − objetivo) / objetivo × 100; null si falta alguno de los dos. */
export function targetDiffPct(price: number | null | undefined, target: number | null | undefined): number | null {
  if (price === null || price === undefined || !target || !(target > 0)) return null;
  return toNum(D(price).minus(target).div(target).times(100), 6);
}

export function evaluateWatch(item: Pick<WatchItem, 'targetPrice' | 'alertType' | 'tolerancePct'>, price: number | null | undefined): WatchEvaluation {
  if (!(item.targetPrice > 0)) {
    return { price: price ?? null, diffPct: null, position: null, state: 'NO_TARGET', message: 'Sin precio objetivo' };
  }
  const diffPct = targetDiffPct(price, item.targetPrice);
  if (price === null || price === undefined || diffPct === null) {
    return { price: price ?? null, diffPct: null, position: null, state: 'NO_PRICE', message: 'Sin cotización' };
  }
  const tol = Math.max(0, item.tolerancePct ?? 0);
  const position: PricePosition = Math.abs(diffPct) <= tol ? 'REACHED' : diffPct < 0 ? 'BELOW' : 'ABOVE';
  let triggered: boolean;
  switch (item.alertType) {
    case 'BELOW':
      triggered = price <= item.targetPrice || position === 'REACHED';
      break;
    case 'ABOVE':
      triggered = price >= item.targetPrice || position === 'REACHED';
      break;
    default:
      triggered = position === 'REACHED';
  }
  const message =
    position === 'REACHED'
      ? 'Precio objetivo alcanzado'
      : position === 'BELOW'
        ? 'Cotización por debajo del objetivo'
        : 'Cotización por encima del objetivo';
  return { price, diffPct, position, state: triggered ? 'TRIGGERED' : 'WAITING', message };
}

/** Grupo por distancia al objetivo: en objetivo (verde), cerca (amarillo), lejos (rojo) o sin objetivo/cotización. */
export type WatchZone = 'HIT' | 'NEAR' | 'FAR' | 'NONE';

/**
 * HIT: el precio está en el objetivo o por debajo. NEAR: le falta hasta `nearPct` %. FAR: le falta más.
 * En las alertas "sube a/por encima" el sentido se invierte: lo buscado es un precio mayor o igual al objetivo.
 */
export function watchZone(alertType: WatchItem['alertType'], diffPct: number | null, nearPct: number): WatchZone {
  if (diffPct === null) return 'NONE';
  const missing = alertType === 'ABOVE' ? -diffPct : diffPct;
  return missing <= 0 ? 'HIT' : missing <= nearPct ? 'NEAR' : 'FAR';
}

export const ALERT_TYPE_LABEL: Record<WatchItem['alertType'], string> = {
  BELOW: 'Avisar si cae a/por debajo del objetivo',
  ABOVE: 'Avisar si sube a/por encima del objetivo',
  REACH: 'Avisar al alcanzar el objetivo (± tolerancia)',
};
