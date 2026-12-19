import { useState, useRef, useEffect } from 'react';
import { Volume2, VolumeX, Snowflake, SlidersHorizontal, Check } from 'lucide-react';
import { SOUNDSCAPE_LABELS, type SoundscapeId } from '../lib/atmosphere.ts';

interface SoundControlProps {
  muted: boolean;
  onToggleMute: () => void;
  soundscape: SoundscapeId;
  onSelectSoundscape: (id: SoundscapeId) => void;
  volume: number;
  onChangeVolume: (v: number) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  placement?: 'up' | 'down';
}

export function SoundControl({
  muted,
  onToggleMute,
  soundscape,
  onSelectSoundscape,
  volume,
  onChangeVolume,
  reducedMotion,
  onToggleReducedMotion,
  placement = 'up',
}: SoundControlProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleMute}
        aria-pressed={!muted}
        aria-label={muted ? 'Unmute holiday soundscape' : 'Mute holiday soundscape'}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#e8be6b]/20 bg-[#0e1d2d]/90 px-3 text-xs font-medium text-[#f4efe6] transition-colors hover:border-[#e8be6b]/45 hover:text-[#f4d38c] whitespace-nowrap shrink-0"
      >
        {muted ? <VolumeX className="h-3.5 w-3.5 text-[#9fb0c0]" /> : <Volume2 className="h-3.5 w-3.5 text-[#e8be6b]" />}
        <span>{muted ? 'Sound off' : 'Sound on'}</span>
      </button>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Soundscape and motion settings"
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#e8be6b]/20 bg-[#0e1d2d]/90 text-[#b7c2cc] transition-colors hover:border-[#e8be6b]/45 hover:text-[#f4efe6] shrink-0"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          className={`absolute right-0 z-50 w-64 rounded-xl border border-[#e8be6b]/25 bg-[#0c1a29]/95 p-4 shadow-2xl backdrop-blur-md ${
            placement === 'up' ? 'bottom-11 left-0 right-auto' : 'top-11'
          }`}
        >
          <p className="text-xs font-semibold text-[#f4efe6]">Holiday soundscape</p>
          <p className="mt-0.5 text-xs text-[#9fb0c0]">Moves gently in step with the snowfall.</p>

          <div className="mt-3 space-y-1">
            {(Object.keys(SOUNDSCAPE_LABELS) as SoundscapeId[]).map((id) => {
              const active = soundscape === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelectSoundscape(id);
                    if (muted) onToggleMute();
                  }}
                  className={`flex w-full items-start justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
                    active ? 'bg-[#173047] text-[#f4d38c]' : 'text-[#d8dfe6] hover:bg-[#112436]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-medium">{SOUNDSCAPE_LABELS[id].name}</div>
                    <div className="text-[11px] text-[#9fb0c0]">{SOUNDSCAPE_LABELS[id].caption}</div>
                  </div>
                  {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#e8be6b]" />}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-[#e8be6b]/15 pt-3">
            <label className="flex items-center justify-between text-xs text-[#b7c2cc]">
              <span>Volume</span>
              <span className="tabular-nums text-[#f4efe6]">{Math.round(volume * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#e8be6b]"
            />
          </div>

          <div className="mt-3 border-t border-[#e8be6b]/15 pt-3">
            <button
              type="button"
              onClick={onToggleReducedMotion}
              aria-pressed={reducedMotion}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-[#f4efe6] transition-colors hover:bg-[#112436]"
            >
              <span className="inline-flex items-center gap-2">
                <Snowflake className="h-3.5 w-3.5 text-[#b7c2cc]" />
                <span>Calm motion</span>
              </span>
              <span className={reducedMotion ? 'font-semibold text-[#e8be6b]' : 'text-[#9fb0c0]'}>
                {reducedMotion ? 'On' : 'Off'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
