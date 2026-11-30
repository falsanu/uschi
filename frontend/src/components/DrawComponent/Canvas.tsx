import { useEffect, useRef, useState } from 'react';

// the canvas always renders at its 192x128 attribute size; the drawing
// state below is constant, so the setup effect runs exactly once
const CANVAS_WIDTH = 192;
const CANVAS_HEIGHT = 128;
const LINE_WIDTH = 5;
const LINE_COLOR = 'blue';
const LINE_OPACITY = 0.1;

const Canvas = ({ socket }: any) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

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
    ctx.strokeStyle = LINE_COLOR;
    ctx.lineWidth = LINE_WIDTH;
    ctxRef.current! = ctx;
  }, []);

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

  // Function for starting the drawing
  const startDrawing = (e: any) => {
    if (!ctxRef.current) {
      return;
    }

    const pos = getPosition(e);

    ctxRef.current!.beginPath();
    ctxRef.current!.moveTo(pos.x, pos.y);
    setIsDrawing(true);
  };

  // Function for ending the drawing
  const endDrawing = () => {
    ctxRef.current!.closePath();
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

    socket.emit('data', { type: 'draw', data: pos });
    ctxRef.current!.lineTo(pos.x, pos.y);

    ctxRef.current!.stroke();
  };

  return (
    <canvas
      ref={canvasRef}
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
};
export default Canvas;
