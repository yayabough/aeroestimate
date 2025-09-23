import { detectMock } from './mock';
import { detectWithHF } from './hf';
import type { DetectionResult } from '@/types/domain';

export async function detect(image: Buffer, dims: { width: number; height: number }): Promise<DetectionResult> {
  const provider = (process.env.DETECTION_PROVIDER || 'mock').toLowerCase();
  return provider === 'hf' ? detectWithHF(image, dims) : detectMock(image, dims);
}
