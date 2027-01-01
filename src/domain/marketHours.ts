/**
 * Horario regular del NYSE/Nasdaq (9:30 a 16:00 de Nueva York), con feriados y cierres anticipados (13:00).
 * Los feriados se calculan con las reglas del NYSE, así no hay una lista que actualizar cada año.
 * No contempla cierres extraordinarios (duelo nacional, clima, etc.).
 */
const OPEN = 9 * 60 + 30;
const CLOSE = 16 * 60;
const EARLY_CLOSE = 13 * 60;
const DAY = 86_400_000;

// Las fechas de calendario se manejan como medianoche UTC para no depender de la zona horaria del navegador.
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

/** n-ésimo día de la semana del mes (0 = domingo). */
const nthWeekday = (y: number, m: number, weekday: number, n: number) => {
  const first = utc(y, m, 1);
  return addDays(first, ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7);
};

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
const easter = (y: number) => {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(y, Math.floor(n / 31), (n % 31) + 1);
};

/** Feriado de fecha fija: sábado pasa al viernes, domingo al lunes. */
const observed = (d: Date) => addDays(d, d.getUTCDay() === 6 ? -1 : d.getUTCDay() === 0 ? 1 : 0);

/** Feriados del año: fecha → nombre. */
export function marketHolidays(year: number): Record<string, string> {
  const out: Record<string, string> = {};
  const newYear = utc(year, 1, 1);
  // Si el 1/1 cae sábado, el NYSE no lo traslada al viernes 31/12.
  if (newYear.getUTCDay() !== 6) out[iso(observed(newYear))] = 'Año Nuevo';
  out[iso(nthWeekday(year, 1, 1, 3))] = 'Día de Martin Luther King';
  out[iso(nthWeekday(year, 2, 1, 3))] = 'Día de los Presidentes';
  out[iso(addDays(easter(year), -2))] = 'Viernes Santo';
  const may31 = utc(year, 5, 31);
  out[iso(addDays(may31, -((may31.getUTCDay() + 6) % 7)))] = 'Memorial Day';
  out[iso(observed(utc(year, 6, 19)))] = 'Juneteenth';
  out[iso(observed(utc(year, 7, 4)))] = 'Día de la Independencia';
  out[iso(nthWeekday(year, 9, 1, 1))] = 'Día del Trabajo';
  out[iso(nthWeekday(year, 11, 4, 4))] = 'Acción de Gracias';
  out[iso(observed(utc(year, 12, 25)))] = 'Navidad';
  return out;
}

/** Días que cierran a las 13:00: 3/7 y 24/12 (si son hábiles) y el viernes posterior a Acción de Gracias. */
export function marketEarlyCloses(year: number): string[] {
  const holidays = marketHolidays(year);
  return [utc(year, 7, 3), addDays(nthWeekday(year, 11, 4, 4), 1), utc(year, 12, 24)]
    .filter((d) => d.getUTCDay() % 6 !== 0 && !holidays[iso(d)])
    .map(iso);
}

const nyFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

const nyParts = (at: Date) => {
  const p = Object.fromEntries(nyFormat.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { day: utc(p.year, p.month, p.day), minutes: p.hour * 60 + p.minute };
};

/** Instante real de una hora de Nueva York, con o sin horario de verano (UTC−4 / UTC−5). */
const nyInstant = (day: Date, minutes: number) => {
  const summer = new Date(day.getTime() + (minutes + 4 * 60) * 60_000);
  return nyParts(summer).minutes === minutes ? summer : new Date(summer.getTime() + 3_600_000);
};

const session = (day: Date) => {
  const year = day.getUTCFullYear();
  if (day.getUTCDay() % 6 === 0 || marketHolidays(year)[iso(day)]) return null;
  const early = marketEarlyCloses(year).includes(iso(day));
  return { open: nyInstant(day, OPEN), close: nyInstant(day, early ? EARLY_CLOSE : CLOSE), early };
};

export interface MarketStatus {
  open: boolean;
  /** Próximo cambio: el cierre si está abierto, la apertura si está cerrado. */
  next: Date;
  /** La rueda de hoy cierra a las 13:00 de Nueva York. */
  earlyClose: boolean;
  /** Feriado de hoy en Nueva York, si lo hay. */
  holiday?: string;
}

export function marketStatus(now: Date): MarketStatus {
  const today = nyParts(now).day;
  const holiday = marketHolidays(today.getUTCFullYear())[iso(today)];
  for (let i = 0; ; i++) {
    const s = session(addDays(today, i));
    if (!s || now >= s.close) continue;
    const open = now >= s.open;
    return { open, next: open ? s.close : s.open, earlyClose: i === 0 && s.early, holiday };
  }
}

/** Fecha (de Nueva York) de la última rueda que ya cerró. */
export function lastClosedSession(now: Date): string {
  const today = nyParts(now).day;
  for (let i = 0; ; i--) {
    const day = addDays(today, i);
    const s = session(day);
    if (s && now >= s.close) return iso(day);
  }
}

/** "2 d 15 h 04 min" o, si falta menos de un día, "3 h 05 min 09 s". */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d) return `${d} d ${h} h ${pad(m)} min`;
  return `${h ? `${h} h ` : ''}${pad(m)} min ${pad(total % 60)} s`;
}
