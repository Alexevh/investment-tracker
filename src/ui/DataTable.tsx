import { useMemo, useState, type ReactNode } from 'react';
import { Group, ScrollArea, Table, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconSelector } from '@tabler/icons-react';
import { EmptyState } from './components';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Valor para ordenar; si se omite la columna no es ordenable. */
  sort?: (row: T) => number | string | null | undefined;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  footer?: ReactNode;
  rowStyle?: (row: T) => React.CSSProperties | undefined;
  maxHeight?: number;
}

/** Tabla ordenable por columna (clic en el encabezado). */
export function DataTable<T>({ rows, columns, rowKey, empty, initialSort, footer, rowStyle, maxHeight }: Props<T>) {
  const [sort, setSort] = useState(initialSort ?? null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const get = col.sort;
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      return sort.dir === 'asc' ? r : -r;
    });
  }, [rows, columns, sort]);

  if (rows.length === 0) return <EmptyState>{empty ?? 'Sin registros'}</EmptyState>;

  const table = (
    <Table striped highlightOnHover verticalSpacing={6} fz="sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
      <Table.Thead>
        <Table.Tr>
          {columns.map((c) => {
            const active = sort?.key === c.key;
            const Icon = active ? (sort!.dir === 'asc' ? IconChevronUp : IconChevronDown) : IconSelector;
            return (
              <Table.Th key={c.key} style={{ textAlign: c.align ?? 'left', width: c.width, whiteSpace: 'nowrap' }}>
                {c.sort ? (
                  <UnstyledButton
                    onClick={() => setSort(active ? { key: c.key, dir: sort!.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'desc' })}
                  >
                    <Group gap={2} justify={c.align === 'right' ? 'flex-end' : 'flex-start'} wrap="nowrap">
                      <Text size="xs" fw={600}>
                        {c.header}
                      </Text>
                      <Icon size={12} opacity={active ? 1 : 0.4} />
                    </Group>
                  </UnstyledButton>
                ) : (
                  <Text size="xs" fw={600}>
                    {c.header}
                  </Text>
                )}
              </Table.Th>
            );
          })}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {sorted.map((r) => (
          <Table.Tr key={rowKey(r)} style={rowStyle?.(r)}>
            {columns.map((c) => (
              <Table.Td key={c.key} style={{ textAlign: c.align ?? 'left', whiteSpace: 'nowrap' }}>
                {c.render(r)}
              </Table.Td>
            ))}
          </Table.Tr>
        ))}
      </Table.Tbody>
      {footer && <Table.Tfoot>{footer}</Table.Tfoot>}
    </Table>
  );

  return maxHeight ? <ScrollArea.Autosize mah={maxHeight}>{table}</ScrollArea.Autosize> : <ScrollArea>{table}</ScrollArea>;
}
