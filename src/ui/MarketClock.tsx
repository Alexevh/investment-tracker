import { useEffect, useState } from 'react';
import { Badge, Group, Paper, Text } from '@mantine/core';
import { formatCountdown, marketStatus } from '../domain/marketHours';

const localTime = new Intl.DateTimeFormat('es-UY', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const nyTime = new Intl.DateTimeFormat('es-UY', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Cuenta regresiva al cierre o a la próxima apertura de Wall Street. */
export function MarketClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = marketStatus(now);

  return (
    <Paper withBorder radius="md" px="md" py="xs" mb="md">
      <Group gap="sm" wrap="wrap">
        <Badge color={s.open ? 'green' : 'gray'} variant="light">
          Wall Street {s.open ? 'abierto' : 'cerrado'}
        </Badge>
        <Text size="sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {s.open ? 'Cierra en ' : 'Abre en '}
          <b>{formatCountdown(s.next.getTime() - now.getTime())}</b>
        </Text>
        <Text size="xs" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {localTime.format(s.next)} (tu hora) · En Nueva York son las {nyTime.format(now)}
          {s.holiday && ` · Hoy es feriado: ${s.holiday}`}
          {s.earlyClose && ' · Hoy cierra antes, a las 13:00 de Nueva York'}
        </Text>
      </Group>
    </Paper>
  );
}
