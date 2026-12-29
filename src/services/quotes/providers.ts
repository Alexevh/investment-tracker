import type { QuoteProviderId } from '../../domain/types';

/**
 * Abstracción de proveedor de cotizaciones. Agregar un proveedor = implementar esta interfaz
 * y registrarlo en PROVIDERS. Todas las llamadas salen directo del navegador al proveedor
 * (sin backend); solo se envía el ticker y la API key del usuario.
 */
export interface ProviderQuote {
  price: number;
  currency?: string;
  previousClose?: number;
  change?: number;
  changePct?: number;
  marketTime?: string;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    /** auth: clave inválida · rate: límite alcanzado · notfound: ticker desconocido · network: conexión/CORS · other */
    public kind: 'auth' | 'rate' | 'notfound' | 'network' | 'other',
  ) {
    super(message);
  }
}

export interface QuoteProvider {
  id: QuoteProviderId;
  label: string;
  website: string;
  /** Límite de llamadas por minuto del plan gratuito (para el limitador). */
  perMinute: number;
  /** Límite diario del plan gratuito (informativo, null si no tiene). */
  perDay: number | null;
  /** Cómo se reinicia el límite diario (ver quota.ts). Sin definir si no hay límite diario. */
  dailyReset?: 'utc-day' | 'rolling-24h';
  notes: string;
  fetchQuote(symbol: string, apiKey: string, signal?: AbortSignal): Promise<ProviderQuote>;
}

export async function getJson(url: string, signal?: AbortSignal): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await fetch(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ProviderError('Error de red o bloqueo CORS', 'network');
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError('API key inválida o sin permiso para este dato', 'auth');
  if (res.status === 429) throw new ProviderError('Límite de consultas alcanzado', 'rate');
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    throw new ProviderError(`Respuesta no válida (HTTP ${res.status})`, 'other');
  }
  return { status: res.status, body };
}

export const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const enc = encodeURIComponent;

// Finnhub — https://finnhub.io/docs/api/quote
const finnhub: QuoteProvider = {
  id: 'finnhub',
  label: 'Finnhub',
  website: 'https://finnhub.io/register',
  perMinute: 55,
  perDay: null,
  notes: 'Plan gratuito: ~60 llamadas/min, cotización en tiempo real de EE. UU. No informa la moneda. Permite CORS.',
  async fetchQuote(symbol, key, signal) {
    const { body } = await getJson(`https://finnhub.io/api/v1/quote?symbol=${enc(symbol)}&token=${enc(key)}`, signal);
    const b = body as Record<string, unknown>;
    if (b?.error) throw new ProviderError(String(b.error), /key/i.test(String(b.error)) ? 'auth' : 'other');
    const price = num(b?.c);
    // Finnhub devuelve c=0 y t=0 para símbolos desconocidos.
    if (!price || !num(b?.t)) throw new ProviderError(`Ticker ${symbol} no encontrado`, 'notfound');
    return {
      price,
      previousClose: num(b.pc),
      change: num(b.d),
      changePct: num(b.dp),
      marketTime: new Date(num(b.t)! * 1000).toISOString(),
    };
  },
};

// Twelve Data — https://twelvedata.com/docs#quote
const twelvedata: QuoteProvider = {
  id: 'twelvedata',
  label: 'Twelve Data',
  website: 'https://twelvedata.com/register',
  perMinute: 8,
  perDay: 800,
  // Documentado: https://twelvedata.com/docs/advanced/api-usage
  dailyReset: 'utc-day',
  notes: 'Plan gratuito: 8 créditos/min y 800/día (1 crédito por símbolo). Cobertura global e informa la moneda. Permite CORS.',
  async fetchQuote(symbol, key, signal) {
    const { body } = await getJson(`https://api.twelvedata.com/quote?symbol=${enc(symbol)}&apikey=${enc(key)}`, signal);
    const b = body as Record<string, unknown>;
    if (b?.status === 'error' || b?.code) {
      const code = num(b.code);
      const msg = String(b.message ?? 'Error');
      throw new ProviderError(msg, code === 401 || code === 403 ? 'auth' : code === 429 ? 'rate' : code === 404 || code === 400 ? 'notfound' : 'other');
    }
    const price = num(b?.close);
    if (!price) throw new ProviderError(`Sin precio para ${symbol}`, 'notfound');
    const ts = num(b.last_quote_at) ?? num(b.timestamp);
    return {
      price,
      currency: typeof b.currency === 'string' ? b.currency : undefined,
      previousClose: num(b.previous_close),
      change: num(b.change),
      changePct: num(b.percent_change),
      marketTime: ts ? new Date(ts * 1000).toISOString() : undefined,
    };
  },
};

// Alpha Vantage — https://www.alphavantage.co/documentation/#latestprice
const alphavantage: QuoteProvider = {
  id: 'alphavantage',
  label: 'Alpha Vantage',
  website: 'https://www.alphavantage.co/support/#api-key',
  perMinute: 5,
  perDay: 25,
  // Alpha Vantage no publica a qué hora reinicia.
  dailyReset: 'rolling-24h',
  notes: 'Plan gratuito: 25 llamadas/día y 5/min. Útil solo como último recurso. Permite CORS.',
  async fetchQuote(symbol, key, signal) {
    const { body } = await getJson(`https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${enc(symbol)}&apikey=${enc(key)}`, signal);
    const b = body as Record<string, unknown>;
    const info = (b?.Note ?? b?.Information ?? b?.['Error Message']) as string | undefined;
    if (info) throw new ProviderError(info, /rate|limit|frequency|per day/i.test(info) ? 'rate' : /apikey|api key/i.test(info) ? 'auth' : 'other');
    const q = b?.['Global Quote'] as Record<string, string> | undefined;
    const price = num(q?.['05. price']);
    if (!q || !price) throw new ProviderError(`Ticker ${symbol} no encontrado`, 'notfound');
    const day = q['07. latest trading day'];
    return {
      price,
      previousClose: num(q['08. previous close']),
      change: num(q['09. change']),
      changePct: num(String(q['10. change percent'] ?? '').replace('%', '')),
      marketTime: day ? new Date(`${day}T21:00:00Z`).toISOString() : undefined,
    };
  },
};

// Financial Modeling Prep — https://site.financialmodelingprep.com/developer/docs/stable/quote
const fmp: QuoteProvider = {
  id: 'fmp',
  label: 'Financial Modeling Prep',
  website: 'https://site.financialmodelingprep.com/register',
  perMinute: 10,
  perDay: 250,
  // FMP informa "cada 24 horas", sin hora fija.
  dailyReset: 'rolling-24h',
  notes: 'Plan gratuito: 250 llamadas/día, cobertura principalmente EE. UU. (endpoint /stable). Permite CORS.',
  async fetchQuote(symbol, key, signal) {
    const { status, body } = await getJson(`https://financialmodelingprep.com/stable/quote?symbol=${enc(symbol)}&apikey=${enc(key)}`, signal);
    if (!Array.isArray(body)) {
      const msg = String((body as Record<string, unknown>)?.['Error Message'] ?? `HTTP ${status}`);
      throw new ProviderError(msg, /limit/i.test(msg) ? 'rate' : /key|premium|subscription/i.test(msg) ? 'auth' : 'other');
    }
    const q = body[0] as Record<string, unknown> | undefined;
    const price = num(q?.price);
    if (!q || !price) throw new ProviderError(`Ticker ${symbol} no encontrado`, 'notfound');
    const ts = num(q.timestamp);
    return {
      price,
      previousClose: num(q.previousClose),
      change: num(q.change),
      changePct: num(q.changePercentage),
      marketTime: ts ? new Date(ts * 1000).toISOString() : undefined,
    };
  },
};

export const PROVIDERS: Record<QuoteProviderId, QuoteProvider> = { finnhub, twelvedata, alphavantage, fmp };
