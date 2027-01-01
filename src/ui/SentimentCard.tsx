import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Anchor, Badge, Box, Group, SimpleGrid, Text, Tooltip } from '@mantine/core';
import { useData } from '../app/DataContext';
import { lastClosedSession } from '../domain/marketHours';
import { isSignalStale, sentimentIndex, sentimentLabel, type SentimentSignal, type SignalId } from '../domain/sentiment';
import { refreshSentiment, useSentiment } from '../services/sentiment/sentimentService';
import { SectionCard } from './components';
import { fmtDate, fmtNum, fmtPct } from './format';

const pp = (n: number) => `${n > 0 ? '+' : ''}${fmtNum(n, 1, 1)} pp`;

const SIGNALS: { id: SignalId; title: string; hint: string; value: (s: SentimentSignal) => string }[] = [
  { id: 'volatility', title: 'Volatilidad (VIX)', hint: 'VIX contra su promedio de 50 días. Cuanto más alto, más miedo.', value: (s) => `VIX ${fmtNum(s.level, 2, 2)} · ${fmtPct(s.value, { sign: true })} vs. promedio` },
  { id: 'momentum', title: 'Impulso del S&P 500', hint: 'SPY contra su promedio de 125 días.', value: (s) => `${fmtPct(s.value, { sign: true })} vs. promedio` },
  { id: 'haven', title: 'Acciones vs. bonos', hint: 'Rendimiento de 20 días de las acciones (SPY) menos el de los bonos del Tesoro (IEF). Si ganan los bonos, el mercado busca refugio.', value: (s) => `${pp(s.value)} en 20 días` },
  { id: 'risk', title: 'Apetito por riesgo', hint: 'Rendimiento de 20 días de los bonos de alto rendimiento (HYG) menos el de los bonos del Tesoro (IEF).', value: (s) => `${pp(s.value)} en 20 días` },
];

/** Escala de miedo (0) a codicia (100) con la posición actual. */
function Scale({ score, size }: { score: number; size: number }) {
  return (
    <Box
      pos="relative"
      h={size}
      role="img"
      aria-label={`${score} de 100: ${sentimentLabel(score).label}`}
      style={{ borderRadius: size, background: 'linear-gradient(90deg, var(--mantine-color-red-6), var(--mantine-color-orange-5), var(--mantine-color-yellow-5), var(--mantine-color-lime-5), var(--mantine-color-green-6))' }}
    >
      <Box
        pos="absolute"
        top={-3}
        h={size + 6}
        w={6}
        style={{ left: `calc(${score}% - ${(score / 100) * 6}px)`, borderRadius: 3, background: 'var(--mantine-color-text)', border: '1px solid var(--mantine-color-body)' }}
      />
    </Box>
  );
}

/** Índice propio de miedo y codicia del mercado estadounidense. */
export function SentimentCard() {
  const { settings } = useData();
  const { signals, errors } = useSentiment();
  const provider = settings.providers.find((p) => p.id === 'twelvedata');
  const hasKey = !!provider?.enabled && !!provider.apiKey.trim();

  useEffect(() => {
    const run = () => void (document.visibilityState === 'visible' && refreshSentiment());
    run();
    const id = setInterval(run, 15 * 60_000);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', run);
    };
  }, [hasKey]);

  const last = lastClosedSession(new Date());
  const score = sentimentIndex(signals, last);
  const shown = SIGNALS.filter((x) => signals[x.id]);
  const label = score === null ? null : sentimentLabel(score);

  return (
    <Box mb="md">
      <SectionCard
        title="Sentimiento del mercado (estimación propia)"
        description="De 0 (miedo) a 100 (codicia), comparado con el último año. No es el índice de CNN ni una recomendación."
        actions={
          label && (
            <Group gap="xs">
              <Text fz={28} fw={700} lh={1} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {score}
              </Text>
              <Badge color={label.color} variant="light" size="lg">
                {label.label}
              </Badge>
            </Group>
          )
        }
      >
        {score !== null && (
          <Box mb="md">
            <Scale score={score} size={10} />
          </Box>
        )}
        {shown.length > 0 ? (
          <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }}>
            {shown.map(({ id, title, hint, value }) => {
              const s = signals[id]!;
              const stale = isSignalStale(s, last);
              return (
                <div key={id}>
                  <Tooltip label={hint} multiline w={260} withArrow>
                    <Group justify="space-between" gap="xs" wrap="nowrap">
                      <Text size="sm" fw={600}>
                        {title}
                      </Text>
                      <Text size="sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {s.score}
                      </Text>
                    </Group>
                  </Tooltip>
                  <Box my={8} opacity={stale ? 0.35 : 1}>
                    <Scale score={s.score} size={5} />
                  </Box>
                  <Text size="xs" c="dimmed">
                    {sentimentLabel(s.score).label} · {value(s)}
                  </Text>
                  <Text size="xs" c={stale ? 'orange.7' : 'dimmed'}>
                    Cierre del {fmtDate(s.date)}
                    {stale && ': dato viejo, no se cuenta en el índice'}
                  </Text>
                </div>
              );
            })}
          </SimpleGrid>
        ) : (
          <Text size="sm" c="dimmed">
            {errors.vix ? 'No se pudieron obtener los datos.' : 'Cargando datos del mercado…'}
          </Text>
        )}
        {!hasKey && (
          <Text size="xs" c="dimmed" mt="sm">
            Para calcular el índice completo hace falta una API key gratuita de Twelve Data: <Anchor component={Link} to="/settings" size="xs">cargala en Configuración</Anchor>.
          </Text>
        )}
        {errors.vix && (
          <Text size="xs" c="orange.7" mt="sm">
            No se pudo actualizar el VIX: {errors.vix}
          </Text>
        )}
        {hasKey && errors.prices && (
          <Text size="xs" c="orange.7" mt="sm">
            No se pudieron actualizar los precios (Twelve Data): {errors.prices}
          </Text>
        )}
      </SectionCard>
    </Box>
  );
}
