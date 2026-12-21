import { useCallback, useEffect, useState } from 'react';
import { IconBus, IconMapPin, IconRoute, IconSearch, IconTrash } from '@tabler/icons-react';
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { client } from '@/api';

/** A destination from the BVG search (webserver /api/commute/search). */
export interface CommuteTarget {
  type: 'stop' | 'address' | 'poi';
  id?: string;
  name: string;
  latitude?: number;
  longitude?: number;
}

interface CommutePerson {
  target: CommuteTarget;
  school: boolean;
}

interface CommuteState {
  persons: string[];
  people: Record<string, CommutePerson>;
  onDemand: CommuteTarget | null;
  recent: CommuteTarget[];
}

const errorText = (e: any, fallback: string) => e?.response?.data?.error ?? fallback;

/** „U Spittelmarkt (Berlin)“ -> „U Spittelmarkt“ for the lists. */
export const shortName = (name: string) => name.replace(/\s*\(Berlin\)/g, '');

const TYPE_ICON = { stop: IconBus, address: IconMapPin, poi: IconMapPin };

/**
 * Searches stops, addresses and places as you type (debounced) and hands
 * the chosen one to onPick. Used for on-demand rides and per person.
 */
function TargetSearch({
  placeholder,
  onPick,
  autoFocus,
}: {
  placeholder: string;
  onPick: (target: CommuteTarget) => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CommuteTarget[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setSearching(true);
      client
        .get('/api/commute/search', { params: { q } })
        .then((res) => {
          setResults(res.data.results ?? []);
          setError(null);
        })
        .catch((e) => setError(errorText(e, 'Suche fehlgeschlagen')))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const pick = (target: CommuteTarget) => {
    setQuery('');
    setResults([]);
    onPick(target);
  };

  return (
    <Stack gap={4}>
      <TextInput
        placeholder={placeholder}
        value={query}
        error={error}
        autoFocus={autoFocus}
        leftSection={<IconSearch size={16} />}
        rightSection={searching ? <Loader size="xs" /> : null}
        onChange={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && results[0] && pick(results[0])}
      />
      {results.map((target) => {
        const Icon = TYPE_ICON[target.type];
        return (
          <UnstyledButton
            key={`${target.type}-${target.id}-${target.name}`}
            onClick={() => pick(target)}
          >
            <Group gap="xs" wrap="nowrap">
              <Icon size={16} />
              <Text size="sm" truncate="end">
                {shortName(target.name)}
              </Text>
            </Group>
          </UnstyledButton>
        );
      })}
    </Stack>
  );
}

/**
 * Commute (#110): the on-demand destination (shown at once, stays until
 * something else is chosen) and one destination per family member, each
 * its own view `commute/<person>`, optionally in the School HUD. Home is
 * always the start (COMMUTE_FROM on the Pi).
 */
export function CommutePanel() {
  const [state, setState] = useState<CommuteState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(() => {
    client
      .get<CommuteState>('/api/commute')
      .then((res) => setState(res.data))
      .catch((e) => setError(errorText(e, 'Uschi nicht erreichbar')));
  }, []);
  useEffect(load, [load]);

  const go = async (target: CommuteTarget) => {
    setBusy(true);
    setError(null);
    try {
      setState((await client.post<CommuteState>('/api/commute/go', { target })).data);
    } catch (e) {
      setError(errorText(e, 'Fahrt konnte nicht starten'));
    } finally {
      setBusy(false);
    }
  };

  const setPerson = async (name: string, target: CommuteTarget | null, school: boolean) => {
    setError(null);
    try {
      const res = await client.put<CommuteState>(
        `/api/commute/people/${encodeURIComponent(name)}`,
        {
          target,
          school,
        }
      );
      setState(res.data);
      setEditing(null);
    } catch (e) {
      setError(errorText(e, 'Ziel konnte nicht gespeichert werden'));
    }
  };

  const show = (route: string) =>
    client
      .get(`/startservice/${route}`)
      .catch((e) => setError(errorText(e, 'Ansicht konnte nicht starten')));

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Title order={4}>Fahrt anzeigen</Title>
        <Text size="sm">
          Ziel suchen (Haltestelle, Adresse oder Ort). Uschi zeigt sofort die Fahrt von zu Hause
          dorthin und bleibt dabei, bis du etwas anderes wählst.
        </Text>
        <TargetSearch placeholder="Wohin? z. B. Alexanderplatz" onPick={go} />
        {busy && <Loader size="sm" />}
        {state?.onDemand && (
          <Group gap="xs">
            <Text size="sm" c="dimmed">
              Gerade:
            </Text>
            <Text size="sm">{shortName(state.onDemand.name)}</Text>
            <Button size="compact-sm" variant="default" onClick={() => show('commute')}>
              Anzeigen
            </Button>
          </Group>
        )}
        {state && state.recent.length > 0 && (
          <Stack gap={2}>
            <Text size="xs" c="dimmed">
              Zuletzt
            </Text>
            <Group gap="xs">
              {state.recent.map((target) => (
                <Button
                  key={`${target.type}-${target.id}-${target.name}`}
                  size="compact-sm"
                  variant="light"
                  leftSection={<IconRoute size={14} />}
                  onClick={() => go(target)}
                >
                  {shortName(target.name)}
                </Button>
              ))}
            </Group>
          </Stack>
        )}
      </Stack>

      <Stack gap="xs">
        <Title order={4}>Familie</Title>
        <Text size="sm">
          Pro Person ein festes Ziel. Jede Person mit Ziel hat ihre eigene Ansicht.
        </Text>
        {state?.persons.map((name) => {
          const person = state.people[name];
          return (
            <Paper key={name} withBorder p="sm" radius="md">
              <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap">
                  <Stack gap={0} style={{ minWidth: 0 }}>
                    <Text fw={600}>{name}</Text>
                    <Text size="sm" c={person ? undefined : 'dimmed'} truncate="end">
                      {person ? shortName(person.target.name) : 'kein Ziel'}
                    </Text>
                  </Stack>
                  <Group gap="xs" wrap="nowrap">
                    {person && (
                      <Button
                        size="compact-sm"
                        onClick={() => show(`commute/${name.trim().toLowerCase()}`)}
                      >
                        Anzeigen
                      </Button>
                    )}
                    <Button
                      size="compact-sm"
                      variant="default"
                      onClick={() => setEditing(editing === name ? null : name)}
                    >
                      {person ? 'Ändern' : 'Ziel eintragen'}
                    </Button>
                    {person && (
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        aria-label={`Ziel von ${name} löschen`}
                        onClick={() => setPerson(name, null, false)}
                      >
                        <IconTrash size={16} />
                      </ActionIcon>
                    )}
                  </Group>
                </Group>
                {person && (
                  <Checkbox
                    label="im School-HUD"
                    checked={person.school}
                    onChange={(e) => setPerson(name, person.target, e.currentTarget.checked)}
                  />
                )}
                {editing === name && (
                  <TargetSearch
                    autoFocus
                    placeholder={`Ziel von ${name}`}
                    onPick={(target) => setPerson(name, target, person?.school ?? false)}
                  />
                )}
              </Stack>
            </Paper>
          );
        })}
      </Stack>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
    </Stack>
  );
}
