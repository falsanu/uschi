import { useEffect, useRef, useState } from 'react';
import {
  IconMicrophone,
  IconMicrophoneOff,
  IconPlayerStop,
  IconSend,
  IconUpload,
  IconVolume,
} from '@tabler/icons-react';
import {
  Alert,
  Button,
  FileButton,
  Group,
  Slider,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { client } from '@/api';

/** GET /api/voice: what the Pi can do right now. */
interface VoiceStatus {
  configured: boolean;
  playbackDevice: string | null;
  captureDevice: string | null;
  micProcess: boolean;
  muted: boolean;
  /** 1 (only loud calls) to 10 (also quiet ones) */
  sensitivity: number;
  wakeword: string | null;
}

interface VoiceAnswer {
  transcript?: string;
  reply?: string;
  error?: string;
}

/** Browsers only grant the microphone on https or localhost. */
export function browserMicAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined'
  );
}

/**
 * Voice (#2): make Uschi speak (TTS), give her a command by text, by
 * voice through the browser (push-to-talk) or through the Pi's own mic.
 * Every answer is spoken on the Pi and shown on the LED matrix.
 */
export function VoicePanel() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [sayText, setSayText] = useState('');
  const [command, setCommand] = useState('');
  const [answer, setAnswer] = useState<VoiceAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    client
      .get('/api/voice')
      .then((res) => setStatus(res.data))
      .catch(() => {});
  }, []);

  const run = async (key: string, action: () => Promise<VoiceAnswer | void>) => {
    setBusy(key);
    setError(null);
    try {
      const result = await action();
      if (result) {
        setAnswer(result);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error ?? 'Uschi ist nicht erreichbar');
    } finally {
      setBusy(null);
    }
  };

  const say = () =>
    run('say', async () => {
      await client.post('/api/say', { text: sayText });
      setSayText('');
    });

  const sendCommand = () =>
    run('command', async () => {
      const res = await client.post('/api/voice/text', { text: command });
      setCommand('');
      return res.data;
    });

  const sendAudio = (blob: Blob) =>
    run('audio', async () => {
      const res = await client.post('/api/voice', blob, {
        headers: { 'Content-Type': blob.type || 'audio/webm' },
      });
      return res.data;
    });

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        sendAudio(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      rec.start();
      recorder.current = rec;
      setRecording(true);
    } catch {
      setError('Kein Zugriff aufs Mikrofon');
    }
  };

  const stopRecording = () => {
    recorder.current?.stop();
    recorder.current = null;
    setRecording(false);
  };

  const listenOnPi = () =>
    run('listen', async () => {
      await client.post('/api/listen');
    });

  const setMuted = (muted: boolean) =>
    run('mute', async () => {
      const res = await client.post('/api/voice/mute', { muted });
      setStatus(res.data);
    });

  const saveSensitivity = (sensitivity: number) =>
    run('sensitivity', async () => {
      const res = await client.post('/api/voice/sensitivity', { sensitivity });
      setStatus(res.data);
    });

  return (
    <Stack gap="xs">
      {status?.captureDevice && (
        <>
          <Button
            size="md"
            color={status.muted ? 'green' : 'red'}
            loading={busy === 'mute'}
            onClick={() => setMuted(!status.muted)}
            leftSection={
              status.muted ? <IconMicrophone size={18} /> : <IconMicrophoneOff size={18} />
            }
          >
            {status.muted ? 'Wieder zuhören' : 'Nicht zuhören'}
          </Button>
          <Text size="sm" c="dimmed">
            {status.muted
              ? 'Das Mikrofon am Pi ist aus. Uschi reagiert nicht auf „Hey Uschi“.'
              : status.micProcess
                ? 'Das Mikrofon am Pi ist an.'
                : 'Das Mikrofon am Pi läuft gerade nicht.'}
          </Text>
          {status.wakeword && (
            <>
              <Text size="sm" fw={500} mt="xs" id="sensitivity-label">
                Empfindlichkeit für „Hey Uschi“: {status.sensitivity}
              </Text>
              <Slider
                aria-labelledby="sensitivity-label"
                min={1}
                max={10}
                step={1}
                label={null}
                value={status.sensitivity}
                onChange={(sensitivity) => setStatus({ ...status, sensitivity })}
                onChangeEnd={saveSensitivity}
              />
              <Group justify="space-between">
                <Text size="xs" c="dimmed">
                  Nur lautes Rufen
                </Text>
                <Text size="xs" c="dimmed">
                  Auch leises Rufen
                </Text>
              </Group>
            </>
          )}
        </>
      )}
      <Title order={4} mt="md">
        Uschi spricht
      </Title>
      {status && !status.playbackDevice && (
        <Alert color="orange" p="xs">
          Keine USB-Soundkarte am Pi gefunden.
        </Alert>
      )}
      {status && !status.configured && (
        <Alert color="orange" p="xs">
          Ohne MISTRAL_API_KEY kann Uschi weder sprechen noch zuhören.
        </Alert>
      )}
      <Textarea
        placeholder="Was soll Uschi sagen?"
        autosize
        minRows={2}
        value={sayText}
        onChange={(e) => setSayText(e.currentTarget.value)}
      />
      <Group gap="xs">
        <Button
          loading={busy === 'say'}
          disabled={!sayText.trim()}
          onClick={say}
          leftSection={<IconVolume size={16} />}
        >
          Sagen
        </Button>
      </Group>

      <Title order={4} mt="md">
        Befehl an Uschi
      </Title>
      <Text size="sm">
        Zum Beispiel „starte Lagerfeuer“ oder „füge Milch zu Jans Todo-Liste hinzu“.
      </Text>
      <TextInput
        placeholder="Befehl tippen"
        value={command}
        onChange={(e) => setCommand(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && command.trim() && sendCommand()}
        rightSection={
          <Button
            variant="subtle"
            px={6}
            loading={busy === 'command'}
            disabled={!command.trim()}
            onClick={sendCommand}
            aria-label="Befehl senden"
          >
            <IconSend size={16} />
          </Button>
        }
      />
      <Group gap="xs">
        {browserMicAvailable() ? (
          recording ? (
            <Button color="red" onClick={stopRecording} leftSection={<IconPlayerStop size={16} />}>
              Fertig
            </Button>
          ) : (
            <Button
              loading={busy === 'audio'}
              onClick={startRecording}
              leftSection={<IconMicrophone size={16} />}
            >
              Sprechen
            </Button>
          )
        ) : (
          <FileButton onChange={(file) => file && sendAudio(file)} accept="audio/*" capture="user">
            {(props) => (
              <Button {...props} loading={busy === 'audio'} leftSection={<IconUpload size={16} />}>
                Sprachaufnahme senden
              </Button>
            )}
          </FileButton>
        )}
        <Button
          variant="default"
          loading={busy === 'listen'}
          disabled={!status?.micProcess}
          onClick={listenOnPi}
          leftSection={<IconMicrophone size={16} />}
        >
          Am Pi zuhören
        </Button>
      </Group>
      {!browserMicAvailable() && (
        <Text size="xs" c="dimmed">
          Der Browser gibt das Mikrofon nur über https frei – hier geht eine Aufnahme als Datei.
        </Text>
      )}
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {answer && (
        <Stack gap={2}>
          {answer.transcript && (
            <Text size="sm" c="dimmed">
              Gehört: {answer.transcript}
            </Text>
          )}
          {answer.reply && <Text size="sm">Uschi: {answer.reply}</Text>}
          {answer.error && !answer.reply && (
            <Text size="sm" c="red">
              {answer.error}
            </Text>
          )}
        </Stack>
      )}
    </Stack>
  );
}
