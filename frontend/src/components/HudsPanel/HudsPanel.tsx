import { useCallback, useEffect, useState } from 'react';
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconPlayerPlay,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import axios from 'axios';
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Group,
  NumberInput,
  Paper,
  Radio,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';

// same-origin by default: the frontend is served by the uschi webserver
// itself; VITE_API_BASE retargets every request for local development
const client = axios.create({ baseURL: import.meta.env.VITE_API_BASE });

// ---- the API shapes (issue #58) ----

interface HudModuleEntry {
  module: string;
  seconds: number;
}

type HudFooter =
  { kind: 'kids' } | { kind: 'feed'; url: string } | { kind: 'status'; sources: string[] };

interface HudEntry {
  id: string;
  name: string;
  modules: HudModuleEntry[];
  footer?: HudFooter;
}

interface HudsData {
  startup: string | null;
  huds: HudEntry[];
}

// ---- the fixed module catalog (webserver HUD_MODULES, #58) ----

const CATALOG: Array<{ module: string; label: string }> = [
  { module: 'weather', label: 'Wetter' },
  { module: 'weatherweek', label: 'Wetterwoche' },
  { module: 'calendar', label: 'Kalender' },
  { module: 'bvg', label: 'BVG' },
  { module: 'commute', label: 'Arbeitsweg' },
  { module: 'fluidd', label: 'Fluidd' },
  { module: 'spotify', label: 'Spotify' },
  { module: 'washing', label: 'Waschmaschine' },
  { module: 'unifi', label: 'Netz (UniFi)' },
  { module: 'unifidetail', label: 'Netz-Details (UniFi)' },
  { module: 'soccer', label: 'Soccer' },
  { module: 'soccer-bl1', label: 'Soccer: Spiele 1. BL (live)' },
  { module: 'soccer-bl2', label: 'Soccer: Spiele 2. BL (live)' },
  { module: 'soccer-table-bl1', label: 'Soccer: Tabelle 1. BL' },
  { module: 'soccer-table-bl2', label: 'Soccer: Tabelle 2. BL' },
  { module: 'soccer-scorers-bl1', label: 'Soccer: Torschützen 1. BL' },
  { module: 'soccer-scorers-bl2', label: 'Soccer: Torschützen 2. BL' },
  { module: 'school', label: 'School' },
  { module: 'untis', label: 'Untis (alles)' },
  { module: 'untis-plan', label: 'Untis: Stundenplan' },
  { module: 'untis-homework', label: 'Untis: Hausaufgaben' },
  { module: 'untis-exams', label: 'Untis: Arbeiten & Tests' },
  { module: 'newsticker', label: 'News' },
  { module: 'kidsnews', label: 'Kids-News' },
  { module: 'wordoftheday', label: 'Wort des Tages' },
  { module: 'tasks', label: 'Tasks' },
  { module: 'imageslider', label: 'Images' },
  { module: 'pixelgifs', label: 'GIFs' },
  { module: 'watchfaces', label: 'Uhr' },
  { module: 'schimpfolino', label: 'Schimpfolino' },
  { module: 'jokeoftheday', label: 'Witz des Tages' },
  { module: 'status', label: 'Status' },
];

const CATALOG_LABEL = new Map(CATALOG.map(({ module, label }) => [module, label]));

// every route the startup display may show: the built-in frontend routes
// plus the custom HUDs (hud/<id>, filled in at runtime)
const BUILTIN_ROUTES = [
  'hud',
  'hudschool',
  'untis',
  'untis-plan',
  'untis-homework',
  'untis-exams',
  'soccer',
  'bvg',
  'commute',
  'fluidd',
  'webcam',
  'spotify',
  'washing',
  'unifi',
  'unifidetail',
  'lava',
  'campfire',
  'newsticker',
  'kidsnews',
  'wordoftheday',
  'tasks',
  'imageslider',
  'pixelgifs',
  'weatherweek',
  'watchfaces',
  'screensaver',
  'video',
  'schimpfolino',
  'jokeoftheday',
  'draw',
  'status',
];

const DEFAULT_SECONDS = 5;
const SECONDS_MIN = 2;
const SECONDS_MAX = 60;

// the editor draft: a HUD under the cursor, saved or brand new
interface Draft {
  id: string | null;
  name: string;
  slots: HudModuleEntry[];
  footerKind: 'none' | 'kids' | 'feed' | 'status';
  feedUrl: string;
  statusSources: string[];
}

const EMPTY_DRAFT: Draft = {
  id: null,
  name: '',
  slots: [],
  footerKind: 'none',
  feedUrl: '',
  statusSources: [],
};

function draftOf(hud: HudEntry): Draft {
  return {
    id: hud.id,
    name: hud.name,
    slots: hud.modules.map((slot) => ({ ...slot })),
    footerKind: hud.footer?.kind ?? 'none',
    feedUrl: hud.footer?.kind === 'feed' ? hud.footer.url : '',
    statusSources: hud.footer?.kind === 'status' ? [...hud.footer.sources] : [],
  };
}

function footerOf(draft: Draft): HudFooter | undefined {
  switch (draft.footerKind) {
    case 'kids':
      return { kind: 'kids' };
    case 'feed':
      return { kind: 'feed', url: draft.feedUrl };
    case 'status':
      return { kind: 'status', sources: draft.statusSources };
    default:
      return undefined;
  }
}

export function HudsPanel() {
  const [huds, setHuds] = useState<HudEntry[]>([]);
  const [startup, setStartup] = useState<string | null>(null);
  /** The edit mode: null = the list only, a draft = the form below it. */
  const [draft, setDraft] = useState<Draft | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  // the delete button asks twice: the first click arms it ("Wirklich?"),
  // the second deletes; any selection change disarms it again
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // #110: every family member with a destination is a module too
  const [commuteEntries, setCommuteEntries] = useState<Array<{ module: string; label: string }>>(
    []
  );
  useEffect(() => {
    client
      .get('/api/commute')
      .then((res) =>
        setCommuteEntries(
          Object.keys(res.data.people ?? {}).map((name) => ({
            module: `commute/${name.trim().toLowerCase()}`,
            label: `Weg: ${name}`,
          }))
        )
      )
      .catch(() => {});
  }, []);
  const catalog = [...CATALOG, ...commuteEntries];
  const catalogLabel = new Map([
    ...CATALOG_LABEL,
    ...commuteEntries.map(({ module, label }) => [module, label] as const),
  ]);

  /** Mutates the draft while editing; a no-op outside the edit mode. */
  const updateDraft = (updater: (current: Draft) => Draft) => {
    setDraft((current) => (current ? updater(current) : current));
  };

  const load = useCallback(async (selectId?: string | null) => {
    try {
      const response = await client.get<HudsData>('/api/huds');
      setHuds(response.data.huds);
      setStartup(response.data.startup);
      // selectId re-enters the edit mode with fresh data (after a save);
      // without one the panel stays in the list view
      const select = selectId ? response.data.huds.find((hud) => hud.id === selectId) : undefined;
      setDraft(select ? draftOf(select) : null);
    } catch (error) {
      console.error('huds GET failed:', error);
      setFeedback({ ok: false, text: 'HUDs konnten nicht geladen werden.' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectHud = (hud: HudEntry) => {
    setDraft(draftOf(hud));
    setFeedback(null);
    setConfirmingDelete(false);
  };

  const newHud = () => {
    setDraft(EMPTY_DRAFT);
    setFeedback(null);
    setConfirmingDelete(false);
  };

  /** Leaves the edit mode; unsaved changes are gone, like the web grilling decided (#58). */
  const back = () => {
    setDraft(null);
    setFeedback(null);
    setConfirmingDelete(false);
  };

  // checking a catalog module appends a slot, unchecking removes it - the
  // checkbox group is the ordered list's gatekeeper (#58 grilling: single use)
  const toggleModule = (module: string, checked: boolean) => {
    updateDraft((current) => ({
      ...current,
      slots: checked
        ? [...current.slots, { module, seconds: DEFAULT_SECONDS }]
        : current.slots.filter((slot) => slot.module !== module),
    }));
  };

  const setSeconds = (module: string, seconds: number) => {
    updateDraft((current) => ({
      ...current,
      slots: current.slots.map((slot) =>
        slot.module === module
          ? { ...slot, seconds: Math.min(SECONDS_MAX, Math.max(SECONDS_MIN, seconds)) }
          : slot
      ),
    }));
  };

  const moveSlot = (index: number, direction: -1 | 1) => {
    updateDraft((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.slots.length) {
        return current;
      }
      const slots = [...current.slots];
      [slots[index], slots[target]] = [slots[target], slots[index]];
      return { ...current, slots };
    });
  };

  const save = async () => {
    if (!draft) {
      return;
    }
    const payload = {
      name: draft.name.trim(),
      modules: draft.slots,
      footer: footerOf(draft),
    };
    try {
      if (draft.id) {
        await client.put(`/api/huds/${draft.id}`, payload);
        await load(draft.id);
        setFeedback({ ok: true, text: `„${payload.name}" gespeichert.` });
      } else {
        const response = await client.post<HudEntry>('/api/huds', payload);
        await load(response.data.id);
        setFeedback({ ok: true, text: `„${payload.name}" angelegt.` });
      }
    } catch (error: any) {
      setFeedback({
        ok: false,
        text: error?.response?.data?.error ?? 'Speichern fehlgeschlagen.',
      });
    }
  };

  const activate = async () => {
    if (!draft?.id) {
      return;
    }
    try {
      await client.get(`/startservice/${`hud/${draft.id}`}`);
      setFeedback({ ok: true, text: `„${draft.name}" gestartet.` });
    } catch (error: any) {
      setFeedback({
        ok: false,
        text: error?.response?.data?.error ?? 'Starten fehlgeschlagen.',
      });
    }
  };

  const remove = async () => {
    if (!draft?.id) {
      return;
    }
    if (!confirmingDelete) {
      setConfirmingDelete(true); // arm the button; the second click deletes
      return;
    }
    setConfirmingDelete(false);
    try {
      await client.delete(`/api/huds/${draft.id}`);
      await load(null);
      setFeedback({ ok: true, text: 'HUD gelöscht.' });
    } catch (error: any) {
      setFeedback({
        ok: false,
        text: error?.response?.data?.error ?? 'Löschen fehlgeschlagen.',
      });
    }
  };

  const saveStartup = async (route: string) => {
    try {
      await client.put('/api/startup', { route: route || null });
      setStartup(route || null);
    } catch (error) {
      console.error('startup PUT failed:', error);
      setFeedback({ ok: false, text: 'Startanzeige konnte nicht gespeichert werden.' });
    }
  };

  const canSave = draft !== null && draft.name.trim() !== '' && draft.slots.length > 0;

  return (
    <Box maw={560} p="md" mx="auto" mt="md">
      <Group justify="space-between" mb="xs">
        <Title order={3}>Eigene HUDs</Title>
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={newHud}>
          Neu
        </Button>
      </Group>

      <Stack gap="xs" mb="md">
        {huds.length === 0 && (
          <Text size="sm" c="dimmed">
            Noch keine eigenen HUDs - leg eines an.
          </Text>
        )}
        {huds.map((hud) => (
          <Group key={hud.id} gap="xs">
            <Button
              variant={draft?.id === hud.id ? 'filled' : 'default'}
              onClick={() => selectHud(hud)}
              style={{ flex: 1 }}
              justify="flex-start"
            >
              {hud.name}
            </Button>
            <Badge variant="light" size="lg">
              {hud.modules.length} Module
            </Badge>
            {startup === `hud/${hud.id}` && (
              <Badge variant="dot" color="teal" size="lg">
                Start
              </Badge>
            )}
          </Group>
        ))}
      </Stack>

      <Select
        label="Startanzeige (nach dem Boot; leer = START_SERVICE)"
        placeholder="START_SERVICE"
        data={[
          { value: '', label: '(START_SERVICE entscheidet)' },
          ...BUILTIN_ROUTES.map((route) => ({ value: route, label: route })),
          ...huds.map((hud) => ({ value: `hud/${hud.id}`, label: `hud/${hud.id}` })),
        ]}
        value={startup ?? ''}
        onChange={(value) => void saveStartup(value ?? '')}
        allowDeselect={false}
        mb="md"
      />

      {draft && (
        <Paper withBorder p="md">
          <Group justify="space-between" mb="xs" wrap="nowrap">
            <Title order={4} style={{ flex: 1 }}>
              {draft.id ? `HUD „${draft.name}" (hud/${draft.id})` : 'Neues HUD'}
            </Title>
            <Button variant="default" leftSection={<IconArrowLeft size={16} />} onClick={back}>
              Zurück
            </Button>
          </Group>

          <Stack gap="sm">
            <TextInput
              label="Name"
              placeholder="z.B. Wochenende"
              value={draft.name}
              onChange={(event) =>
                updateDraft((current) => ({ ...current, name: event.currentTarget.value }))
              }
            />

            <Checkbox.Group
              label="Module (Reihenfolge unten)"
              value={draft.slots.map((slot) => slot.module)}
              onChange={(values) => {
                for (const { module } of catalog) {
                  const nowChecked = values.includes(module);
                  const wasChecked = draft.slots.some((slot) => slot.module === module);
                  if (nowChecked !== wasChecked) {
                    toggleModule(module, nowChecked);
                  }
                }
              }}
            >
              <Group mt="xs" gap="xs">
                {catalog.map(({ module, label }) => (
                  <Checkbox key={module} value={module} label={label} />
                ))}
              </Group>
            </Checkbox.Group>

            {draft.slots.length > 0 && (
              <Stack gap="xs" mt="xs">
                {draft.slots.map((slot, index) => (
                  <Group key={slot.module} gap="xs" wrap="nowrap">
                    <Text size="sm" style={{ flex: 1 }}>
                      {index + 1}. {catalogLabel.get(slot.module) ?? slot.module}
                    </Text>
                    <NumberInput
                      value={slot.seconds}
                      min={SECONDS_MIN}
                      max={SECONDS_MAX}
                      w={90}
                      suffix=" s"
                      onChange={(value) => setSeconds(slot.module, Number(value))}
                    />
                    <ActionIcon
                      variant="default"
                      disabled={index === 0}
                      onClick={() => moveSlot(index, -1)}
                      aria-label={`${slot.module} nach oben`}
                    >
                      <IconArrowUp size={16} />
                    </ActionIcon>
                    <ActionIcon
                      variant="default"
                      disabled={index === draft.slots.length - 1}
                      onClick={() => moveSlot(index, 1)}
                      aria-label={`${slot.module} nach unten`}
                    >
                      <IconArrowDown size={16} />
                    </ActionIcon>
                  </Group>
                ))}
              </Stack>
            )}

            <Divider my="xs" />

            <Radio.Group
              name="footer"
              label="Footer"
              value={draft.footerKind}
              onChange={(kind) =>
                updateDraft((current) => ({ ...current, footerKind: kind as Draft['footerKind'] }))
              }
            >
              <Group mt="xs" gap="lg">
                <Radio value="none" label="keiner" />
                <Radio value="feed" label="News-Feed" />
                <Radio value="kids" label="Kids-News" />
                <Radio value="status" label="Status" />
              </Group>
            </Radio.Group>

            {draft.footerKind === 'feed' && (
              <TextInput
                label="Feed-URL"
                placeholder="https://www.tagesschau.de/xml/rss2/"
                value={draft.feedUrl}
                onChange={(event) =>
                  updateDraft((current) => ({ ...current, feedUrl: event.currentTarget.value }))
                }
              />
            )}

            {draft.footerKind === 'status' && (
              <Checkbox.Group
                label="Status-Quellen"
                value={draft.statusSources}
                onChange={(sources) =>
                  updateDraft((current) => ({ ...current, statusSources: sources }))
                }
              >
                <Group mt="xs">
                  <Checkbox value="fluidd" label="Fluidd (3D-Druck)" />
                  <Checkbox value="washing" label="Waschmaschine" />
                  <Checkbox value="unifi" label="Netz (UniFi)" />
                  <Checkbox value="team" label="Livescore Lieblingsverein" />
                </Group>
              </Checkbox.Group>
            )}

            <Group mt="xs">
              <Button disabled={!canSave} onClick={() => void save()}>
                Speichern
              </Button>
              <Button
                variant="light"
                color="teal"
                disabled={!draft.id}
                onClick={() => void activate()}
                leftSection={<IconPlayerPlay size={16} />}
              >
                Aktivieren
              </Button>
              <Button
                variant="light"
                color={confirmingDelete ? 'red' : undefined}
                disabled={!draft.id}
                onClick={() => void remove()}
                leftSection={<IconTrash size={16} />}
              >
                {confirmingDelete ? 'Wirklich löschen?' : 'Löschen'}
              </Button>
            </Group>

            {feedback && (
              <Text size="sm" c={feedback.ok ? 'teal' : 'red'}>
                {feedback.text}
              </Text>
            )}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
