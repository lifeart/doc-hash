import { Component, tracked } from '@lifeart/gxt';
import { t } from '@/utils/t';
import { readCanvas } from '@/people/decode';
import type { RgbaImage } from '@/people/image';

const WIDTH = 900;
const HEIGHT = 300;
const INK = '#14246e';

// Холст для подписи мышью, пером или пальцем. Рисует на прозрачном фоне;
// «Готово» отдаёт RGBA, дальше та же обработка, что у загруженной картинки.
export class SignaturePad extends Component<{
  Args: {
    onDone: (image: RgbaImage) => void;
    onCancel: () => void;
  };
}> {
  @tracked hasInk = false;
  canvas: HTMLCanvasElement | null = null;

  setup = (canvas: HTMLCanvasElement) => {
    this.canvas = canvas;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return () => {};
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    let last: { x: number; y: number } | null = null;
    const point = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) * canvas.width) / rect.width,
        y: ((e.clientY - rect.top) * canvas.height) / rect.height,
      };
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      last = point(e);
      // точка от одного касания
      ctx.beginPath();
      ctx.arc(last.x, last.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      this.hasInk = true;
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      e.preventDefault();
      const p = point(e);
      // перо даёт нажим; у мыши pressure 0.5
      ctx.lineWidth = 3 + 4 * (e.pressure || 0.5);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    };
    const up = () => {
      last = null;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      this.canvas = null;
    };
  };
  clear = () => {
    const ctx = this.canvas?.getContext('2d');
    if (ctx && this.canvas) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.hasInk = false;
  };
  done = () => {
    if (!this.canvas || !this.hasInk) return;
    this.args.onDone(readCanvas(this.canvas));
  };
  get isEmpty() {
    return !this.hasInk;
  }
  <template>
    <div class='mt-2'>
      <p class='text-sm text-gray-600'>{{t.facsimile_draw_hint}}</p>
      <canvas
        class='mt-1 w-full rounded border-2 border-dashed border-gray-300 bg-white cursor-crosshair'
        style='touch-action: none; aspect-ratio: 3 / 1;'
        {{this.setup}}
      ></canvas>
      <div class='mt-2 flex gap-2'>
        <button
          type='button'
          class='rounded bg-indigo-600 px-3 py-1 text-sm font-semibold text-white disabled:opacity-50'
          disabled={{this.isEmpty}}
          {{on 'click' this.done}}
        >{{t.facsimile_draw_done}}</button>
        <button
          type='button'
          class='rounded bg-white px-3 py-1 text-sm ring-1 ring-gray-300'
          {{on 'click' this.clear}}
        >{{t.facsimile_draw_clear}}</button>
        <button
          type='button'
          class='rounded bg-white px-3 py-1 text-sm ring-1 ring-gray-300'
          {{on 'click' @onCancel}}
        >{{t.people_cancel}}</button>
      </div>
    </div>
  </template>
}
