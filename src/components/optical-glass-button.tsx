import type React from 'react';
import { forwardRef } from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

function Lens() {
  return <span aria-hidden="true" className="optical-lens"><span className="optical-rim" /></span>;
}

export const OpticalGlassButton = forwardRef<HTMLButtonElement, ButtonProps>(function OpticalGlassButton({ children, className, ...props }, ref) {
  return <Button {...props} ref={ref} variant="ghost" className={cn('optical-button', className)}>
    <span aria-hidden="true" className="optical-rail" />
    <Lens />
    <span className="optical-label">{children}</span>
  </Button>;
});

// Straight 14 px stripe enters each glass edge, pinches to 11.5 px within 2.5 px and widens to 17.5 px across the bubble.
function refractionPath(w: number) {
  const r = w - 11;
  return `M0 11 L1 11 C2 11 2.5 12.25 3.5 12.25 C6 12.25 7 9.25 11 9.25 L${r} 9.25 C${r + 4} 9.25 ${r + 5} 12.25 ${r + 7.5} 12.25 C${r + 8.5} 12.25 ${r + 9} 11 ${r + 10} 11 L${w} 11 L${w} 25 L${r + 10} 25 C${r + 9} 25 ${r + 8.5} 23.75 ${r + 7.5} 23.75 C${r + 5} 23.75 ${r + 4} 26.75 ${r} 26.75 L11 26.75 C7 26.75 6 23.75 3.5 23.75 C2.5 23.75 2 25 1 25 L0 25 Z`;
}

type SegmentOption = { key: string; label: string };
/** One blue rail with one sliding clear lens; `span` is the fixed width of each option in px. */
export function OpticalSegmented({ label, options, active, onSelect, span = 86 }: { label: string; options: readonly SegmentOption[]; active: number; onSelect: (index: number) => void; span?: number }) {
  const width = span + 10;
  const style = { '--optical-span': `${span}px`, '--optical-count': options.length, '--lens-progress': active } as React.CSSProperties;
  return <div role="group" aria-label={label} className="optical-density" style={style}>
    <span aria-hidden="true" className="optical-density-track">
      <span className="optical-density-rail" />
      <svg className="optical-density-refraction" viewBox={`0 0 ${width} 36`}><path d={refractionPath(width)} /></svg>
    </span>
    <span aria-hidden="true" className="optical-lens" />
    {options.map((option, index) =>
      <Button key={option.key} type="button" variant="ghost" className="optical-density-choice" aria-pressed={active === index} onClick={() => onSelect(index)}><span>{option.label}</span></Button>
    )}
  </div>;
}

