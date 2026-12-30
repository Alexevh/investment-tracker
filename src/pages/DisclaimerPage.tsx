import { useState } from 'react';
import { List, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { PageHeader, Warn } from '../ui/components';
import { DISCLAIMER, type DisclaimerLang } from './disclaimerText';

export function DisclaimerPage() {
  const [lang, setLang] = useState<DisclaimerLang>(() => (navigator.language.toLowerCase().startsWith('en') ? 'en' : 'es'));
  const d = DISCLAIMER[lang];
  return (
    <Stack gap="md" maw={860} lang={lang}>
      <PageHeader
        title={d.title}
        description={d.updated}
        actions={
          <SegmentedControl
            size="xs"
            value={lang}
            onChange={(v) => setLang(v as DisclaimerLang)}
            data={[
              { value: 'es', label: 'Español' },
              { value: 'en', label: 'English' },
            ]}
            aria-label="Idioma / Language"
          />
        }
      />
      <Warn title={d.summaryTitle}>{d.summary}</Warn>
      {d.sections.map((s) => (
        <Stack gap={6} key={s.title}>
          <Title order={2} size="h4">{s.title}</Title>
          {s.text && <Text size="sm">{s.text}</Text>}
          {s.items && (
            <List size="sm" spacing={4}>
              {s.items.map((i) => (
                <List.Item key={i}>{i}</List.Item>
              ))}
            </List>
          )}
        </Stack>
      ))}
    </Stack>
  );
}
