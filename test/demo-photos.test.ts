import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { addDemoPhotos } from '../scripts/demo-photos.ts';
import { dishDrawing, type Drawing } from '../scripts/dish-drawing.ts';
import type { Call } from '../scripts/load-menu.ts';
import { parseMenu } from '../scripts/menu-file.ts';

const drawings = JSON.parse(readFileSync('seed/demo/photos.json', 'utf8')) as Record<string, Drawing>;

describe('dishDrawing', () => {
  it('has a drawing for every dish of the demo menu, each one different and marked as an example', () => {
    const names = parseMenu(readFileSync('seed/demo/menu.csv', 'utf8')).map(({ name }) => name);
    expect(Object.keys(drawings).sort()).toEqual([...names].sort());
    const pictures = Object.values(drawings).map(dishDrawing);
    expect(new Set(pictures).size).toBe(names.length);
    for (const picture of pictures) {
      expect(picture).toContain('Imagen de ejemplo');
      expect(picture).not.toMatch(/undefined|NaN/);
    }
  });

  it('names a place to serve that it does not know, and leaves the plate empty without a shape', () => {
    expect(() => dishDrawing({ on: 'hat', colors: ['#fff'] })).toThrow('a dish cannot be drawn on "hat"');
    expect(dishDrawing({ on: 'plate', colors: ['#fff'] })).toContain('<circle r="235"');
  });
});

describe('addDemoPhotos', () => {
  const items = [
    { id: 'p1', name: 'Torrija', photo: null },
    { id: 'p2', name: 'Café', photo: { url: '/media/x' } },
    { id: 'p3', name: 'Plato del bar', photo: null },
  ];
  const call = vi.fn<Call>(async (_, path) => ({ status: 200, body: path === '/admin/products' ? { items } : { media_id: 'm1', upload_url: 'https://media/x' } }));
  const render = async () => Buffer.from('jpeg');

  it('uploads and confirms a picture only for a demo dish without a photo', async () => {
    const upload = vi.fn().mockResolvedValue(200);
    expect(await addDemoPhotos({ call, render, upload }, drawings)).toBe(1);
    expect(call).toHaveBeenCalledWith('POST', '/products/p1/media', { content_type: 'image/jpeg', bytes: 4 });
    expect(upload).toHaveBeenCalledWith('https://media/x', Buffer.from('jpeg'));
    expect(call).toHaveBeenLastCalledWith('POST', '/products/p1/media/m1/confirm', undefined);
  });

  it('stops when the storage refuses the file', async () => {
    await expect(addDemoPhotos({ call, render, upload: async () => 403 }, drawings)).rejects.toThrow('the photo of Torrija was not stored: 403');
  });
});
