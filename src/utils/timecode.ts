import { TIMELINE_FPS } from '../engine/model';

export { TIMELINE_FPS };

export function formatTimecode(seconds: number, baseHour = 1): string {
  const safeSeconds = Math.max(0, seconds);
  const totalFrames = Math.round(safeSeconds * TIMELINE_FPS);
  const frames = totalFrames % TIMELINE_FPS;
  const totalSec = Math.floor(totalFrames / TIMELINE_FPS);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hours = baseHour + Math.floor(totalMin / 60);

  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${secs}` : `${safe.toFixed(1)}s`;
}
