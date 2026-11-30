import { useEffect, useRef, useState } from 'react';
import { socket } from '../../socket';

// the canvas always renders the 192x128 matrix; the drawing constants
// below are fixed, the stroke color comes in as the penColor prop
const CANVAS_WIDTH = 192;
const CANVAS_HEIGHT = 128;
const LINE_WIDTH = 5;
const LINE_OPACITY = 0.1;

// the canvas is displayed larger than its attribute size; the LED look
// is preserved with pixelated rendering
const CANVAS_STYLE = {
  width: '100%',
  imageRendering: 'pixelated' as const,
  touchAction: 'none',
  border: '1px solid var(--mantine-color-dimmed)',
  display: 'block',
};

export default function Canvas({
  clearSignal = 0,
  penColor = '#FF0000',
}: {
  clearSignal?: number;
  penColor?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const lastClearSignal = useRef(0);

  useEffect(() => {
    const canvas: HTMLCanvasElement = canvasRef.current!;
    const ctx: CanvasRenderingContext2D = canvas.getContext('2d')!;
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = LINE_OPACITY;
    ctx.lineWidth = LINE_WIDTH;
    ctx.strokeStyle = penColor;
    ctxRef.current = ctx;
    // the setup runs exactly once; the pen color applies live below
  }, []);

  // the pen color applies live without wiping the canvas
  useEffect(() => {
    if (ctxRef.current) {
      ctxRef.current.strokeStyle = penColor;
    }
  }, [penColor]);

  // wipe the local canvas whenever the clear signal bumps
  useEffect(() => {
    if (clearSignal === lastClearSignal.current) {
      return;
    }
    lastClearSignal.current = clearSignal;
    const ctx = ctxRef.current;
    if (ctx) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }
  }, [clearSignal]);

  // CSS-pixel position -> integer matrix pixel, independent of the
  // CSS size the canvas is displayed at
  const getPosition = (event: any) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    let clientX: number;
    let clientY: number;
    if (event.touches) {
      const touch = event.touches[0]; // first touch point
      clientX = touch.clientX;
      clientY = touch.clientY;
    } else {
      clientX = event.nativeEvent.offsetX + rect.left;
      clientY = event.nativeEvent.offsetY + rect.top;
    }
    return {
      x: Math.floor((clientX - rect.left) * scaleX),
      y: Math.floor((clientY - rect.top) * scaleY),
    };
  };

  const startDrawing = (e: any) => {
    if (!ctxRef.current) {
      return;
    }

    const pos = getPosition(e);

    ctxRef.current.beginPath();
    ctxRef.current.moveTo(pos.x, pos.y);
    setIsDrawing(true);
  };

  const endDrawing = () => {
    if (!ctxRef.current) {
      return;
    }
    ctxRef.current.closePath();
    setIsDrawing(false);
  };

  const draw = (e: any) => {
    if (!isDrawing) {
      return;
    }

    if (!ctxRef.current) {
      return;
    }

    const pos = getPosition(e);

    socket.emit('data', { type: 'draw', data: pos, color: penColor });
    ctxRef.current.lineTo(pos.x, pos.y);
    ctxRef.current.stroke();
  };

  return (
    <canvas
      ref={canvasRef}
      style={CANVAS_STYLE}
      onMouseDown={startDrawing}
      onTouchStart={startDrawing}
      onMouseUp={endDrawing}
      onTouchEnd={endDrawing}
      onMouseLeave={endDrawing}
      onTouchCancel={endDrawing}
      onMouseMove={draw}
      onTouchMove={draw}
    />
  );
}
