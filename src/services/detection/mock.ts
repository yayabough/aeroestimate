import { DetectionResult } from '@/types/domain';

export async function detectMock(_image: Buffer, opts: { width: number; height: number }): Promise<DetectionResult> {
  // Simple demo rectangle roughly centered
  const w = Math.round(opts.width * 0.3);
  const h = Math.round(opts.height * 0.2);
  const x = Math.round((opts.width - w) / 2);
  const y = Math.round((opts.height - h) / 2);

  return {
    width: opts.width,
    height: opts.height,
    detections: [
      { label: 'scratch', box: { x, y, w, h, confidence: 0.85 } }
    ]
  };
}
