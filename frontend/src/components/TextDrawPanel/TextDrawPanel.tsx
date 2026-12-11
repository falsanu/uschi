import { useEffect, useState } from 'react';
import { IconEraser, IconX } from '@tabler/icons-react';
import { Button, ColorInput, Group, SegmentedControl, Stack, Textarea } from '@mantine/core';
import { client } from '@/api';
import { DrawComponent } from '../DrawComponent/DrawComponent';

// debounce: one POST after typing paused, not one per keystroke
const MESSAGE_DEBOUNCE_MS = 500;

const FONT_DATA = [
  { label: '5x8', value: '5x8' },
  { label: '6x12', value: '6x12' },
  { label: '8x16', value: '8x16' },
];

const ALIGN_DATA = [
  { label: 'Links', value: 'left' },
  { label: 'Mitte', value: 'center' },
  { label: 'Rechts', value: 'right' },
];

const COLOR_SWATCHES = [
  '#FFFFFF',
  '#FF0000',
  '#00FF00',
  '#0000FF',
  '#FFFF00',
  '#FF00FF',
  '#00FFFF',
];

/** Text and freehand drawing straight onto the matrix. */
export function TextDrawPanel() {
  const [value, setValue] = useState('');
  const [font, setFont] = useState('5x8');
  const [align, setAlign] = useState('left');
  const [color, setColor] = useState('#FFFFFF');
  const [penColor, setPenColor] = useState('#FF0000');
  // bumped by the clear-drawing button; the Canvas wipes itself on change
  const [drawingClearSignal, setDrawingClearSignal] = useState(0);

  // styling and text both re-send, so the display previews live while
  // typing or when a style control changes (empty text sends nothing)
  useEffect(() => {
    if (value === '') {
      return;
    }
    const timer = setTimeout(() => {
      client
        .post('/message', { type: 'message', data: value, font, align, color })
        .catch((error) => console.error('message POST failed:', error));
    }, MESSAGE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, font, align, color]);

  const clearText = () => {
    setValue('');
    client
      .post('/message', { type: 'clear', data: 'text' })
      .catch((error) => console.error('clear text failed:', error));
  };

  const clearDrawing = () => {
    setDrawingClearSignal((count) => count + 1);
    client
      .post('/message', { type: 'clear', data: 'drawing' })
      .catch((error) => console.error('clear drawing failed:', error));
  };

  return (
    <>
      <Textarea
        label="Text"
        placeholder="Schreib etwas …"
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
      />

      <Stack gap="xs" mt="xs">
        <SegmentedControl data={FONT_DATA} value={font} onChange={setFont} fullWidth />
        <SegmentedControl data={ALIGN_DATA} value={align} onChange={setAlign} fullWidth />
        <Group grow gap="xs">
          <ColorInput
            label="Textfarbe"
            value={color}
            onChange={setColor}
            swatches={COLOR_SWATCHES}
            swatchesPerRow={7}
          />
          <ColorInput
            label="Stiftfarbe"
            value={penColor}
            onChange={setPenColor}
            swatches={COLOR_SWATCHES}
            swatchesPerRow={7}
          />
        </Group>
      </Stack>

      <Group grow mt="xs">
        <Button variant="default" onClick={clearText} leftSection={<IconX size={16} />}>
          Text löschen
        </Button>
        <Button variant="default" onClick={clearDrawing} leftSection={<IconEraser size={16} />}>
          Zeichnung löschen
        </Button>
      </Group>
      <DrawComponent clearSignal={drawingClearSignal} penColor={penColor} />
    </>
  );
}
