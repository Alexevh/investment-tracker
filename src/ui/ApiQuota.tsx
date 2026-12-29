import { useEffect, useState } from 'react';
import { Badge, Group, Progress, SimpleGrid, Text } from '@mantine/core';
import dayjs from 'dayjs';
import { useData } from '../app/DataContext';
import { PROVIDERS } from '../services/quotes/providers';
import { providerQuota, type QuotaStatus } from '../services/quotes/quota';
import { useQuoteStatus } from '../store/quoteStore';
import { SectionCard } from './components';

/** Hora local con el día y cuánto falta: "hoy 21:00 (en 3 h 20 min)". */
function when(t: number, now: number): string {
  const d = dayjs(t);
  const days = d.startOf('day').diff(dayjs(now).startOf('day'), 'day');
  const mins = Math.max(1, Math.ceil((t - now) / 60_000));
  const left = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  return `${days === 0 ? 'hoy' : days === 1 ? 'mañana' : d.format('DD/MM')} ${d.format('HH:mm')} (en ${left})`;
}

function ResetText({ q, now }: { q: QuotaStatus; now: number }) {
  if (q.nextResetAt === null || q.fullResetAt === null) return <>Cupo completo</>;
  if (q.exact) return <>Se reinicia {when(q.fullResetAt, now)}</>;
  if (q.nextResetAt === q.fullResetAt) return <>Cupo completo a más tardar {when(q.fullResetAt, now)}</>;
  return (
    <>
      Empieza a liberarse a más tardar {when(q.nextResetAt, now)}
      <br />
      Cupo completo a más tardar {when(q.fullResetAt, now)}
    </>
  );
}

/** Uso y reinicio del cupo de los proveedores activos. */
export function ApiQuotaSection() {
  const { settings } = useData();
  const status = useQuoteStatus((s) => s.providerStatus);
  const [now, setNow] = useState(() => Date.now());
  // El uso vive en localStorage: se relee seguido para reflejar las consultas hechas desde esta pantalla.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const active = settings.providers.filter((p) => p.enabled && p.apiKey.trim());
  if (!active.length) return null;
  const quotas = active.map((p) => ({ meta: PROVIDERS[p.id], st: status[p.id], q: providerQuota(p.id, now) }));

  return (
    <SectionCard title="Cupo de las APIs" description="Llamadas hechas desde este navegador, en tu hora local. Las consultas con la misma clave desde otro lugar no se cuentan.">
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
        {quotas.map(({ meta, st, q }) => (
          <div key={meta.id}>
            <Group justify="space-between" gap="xs" wrap="nowrap">
              <Text size="sm" fw={600}>{meta.label}</Text>
              {q && <Text size="sm" c={q.remaining === 0 ? 'red.7' : undefined}>quedan {q.remaining} de {q.limit}</Text>}
            </Group>
            {q && <Progress my={6} size="sm" value={(q.used / q.limit) * 100} color={q.remaining === 0 ? 'red' : q.used / q.limit >= 0.8 ? 'orange' : 'blue'} aria-label={`Cupo usado de ${meta.label}`} />}
            <Text size="xs" c="dimmed">
              {q ? <ResetText q={q} now={now} /> : `Sin límite diario: hasta ${meta.perMinute} llamadas por minuto`}
            </Text>
            {st && !st.ok && st.until && st.until > now && (
              <Badge mt={4} color="red" variant="light" size="sm" title={st.message}>En pausa hasta las {dayjs(st.until).format('HH:mm')}</Badge>
            )}
          </div>
        ))}
      </SimpleGrid>
      {quotas.some(({ q }) => q && !q.exact) && (
        <Text size="xs" c="dimmed" mt="sm">
          “A más tardar”: el proveedor no publica un horario de reinicio, así que se cuentan 24 h desde cada llamada. El cupo puede volver antes.
        </Text>
      )}
    </SectionCard>
  );
}
