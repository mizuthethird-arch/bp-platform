import { dishDrawing, type Drawing } from './dish-drawing.ts';
import { ask, type Call } from './load-menu.ts';

type Tools = {
  call: Call;
  render: (svg: string) => Promise<Buffer>;
  upload: (url: string, photo: Buffer) => Promise<number>;
};

/** Gives an example picture to every demo dish that has no photo. Answers how many it added. */
export async function addDemoPhotos({ call, render, upload }: Tools, drawings: Record<string, Drawing>): Promise<number> {
  const { items } = (await ask(call, 'GET', '/admin/products')) as { items: { id: string; name: string; photo: object | null }[] };
  const missing = items.filter(({ name, photo }) => photo === null && name in drawings);
  for (const { id, name } of missing) {
    const photo = await render(dishDrawing(drawings[name] as Drawing));
    const ticket = await ask(call, 'POST', `/products/${id}/media`, { content_type: 'image/jpeg', bytes: photo.length });
    const status = await upload(ticket.upload_url, photo);
    if (status >= 300) throw new Error(`the photo of ${name} was not stored: ${status}`);
    await ask(call, 'POST', `/products/${id}/media/${ticket.media_id}/confirm`);
  }
  return missing.length;
}
