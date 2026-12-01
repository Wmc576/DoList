import { desktopCapturer } from 'electron';
import type { NativeImage } from 'electron';

export async function captureDisplay(display: Electron.Display): Promise<NativeImage | null> {
  const sf = display.scaleFactor;
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(display.bounds.width * sf), height: Math.round(display.bounds.height * sf) },
  });
  const source = sources.find(s => s.display_id === String(display.id)) || sources[0];
  return source ? source.thumbnail : null;
}
