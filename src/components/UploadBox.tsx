// src/components/UploadBox.tsx
'use client';

import { useState } from 'react';
import { downscaleToJpeg } from '@/lib/imageTools';

export function UploadBox({
  onAnalyze,
  loading,
}: {
  onAnalyze: (file: File, city: string, mode?: 'cloud' | 'local') => void | Promise<void>;
  loading: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [city, setCity] = useState('');
  const [mode, setMode] = useState<'cloud' | 'local'>('local');

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label className="btn" style={{ cursor: 'pointer' }}>
          <input
            type="file"
            accept="image/*" // no capture => iPhone lets you choose from Photos
            style={{ display: 'none' }}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          Upload Photo
        </label>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === 'local'}
              onChange={() => setMode('local')}
            />{' '}
            On-device
          </label>
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === 'cloud'}
              onChange={() => setMode('cloud')}
            />{' '}
            Cloud AI (better)
          </label>
        </div>
      </div>

      {file && (
        <div className="mt-2">
          <small>Photo: {file.name}</small>
        </div>
      )}

      <input
        className="card mt-2"
        placeholder="City (optional)"
        value={city}
        onChange={(e) => setCity(e.target.value)}
      />

      <button
        className="btn mt-3"
        disabled={!file || loading}
        onClick={async () => {
          if (!file) return;
          // compress before sending to keep body small
          const small = await downscaleToJpeg(file, 1280, 1280, 0.82);
          await onAnalyze(small, city, mode);
        }}
      >
        {loading ? 'Analyzing…' : 'Analyze'}
      </button>
    </div>
  );
}
