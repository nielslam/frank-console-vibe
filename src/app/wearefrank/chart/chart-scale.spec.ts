import { compact, formatValue, niceMax, share, tickLabel, ticks } from './chart-scale';
import { pipeBars, metrics } from '../../adapter-status';

describe('chart scale', () => {
  it('rounds the axis up to 1, 2, 2.5 or 5 × 10ⁿ', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-3)).toBe(1);
    expect(niceMax(Number.NaN)).toBe(1);
    expect(niceMax(1)).toBe(1);
    expect(niceMax(4)).toBe(5);
    expect(niceMax(12.8)).toBe(20);
    expect(niceMax(21)).toBe(25);
    expect(niceMax(105)).toBe(200);
    expect(niceMax(999)).toBe(1000);
  });

  it('makes evenly spaced ticks from zero', () => {
    expect(ticks(47)).toEqual([0, 25, 50]);
    expect(ticks(8, 4)).toEqual([0, 2.5, 5, 7.5, 10]);
  });

  it('clamps positions to 0–100%', () => {
    expect(share(5, 10)).toBe(50);
    expect(share(20, 10)).toBe(100);
    expect(share(-1, 10)).toBe(0);
    expect(share(5, 0)).toBe(0);
  });

  it('formats English numbers with units', () => {
    expect(formatValue(1284)).toBe('1,284');
    expect(formatValue(12.84, 'ms')).toBe('12.8 ms');
    expect(formatValue(1500, 'ms')).toBe('1.5 s');
    expect(formatValue(512, 'bytes')).toBe('512 B');
    expect(formatValue(2_500_000, 'bytes')).toBe('2.5 MB');
    expect(formatValue(undefined)).toBe('—');
    expect(compact(1284)).toBe('1,284');
    expect(compact(12_900)).toBe('12.9k');
    expect(compact(4_200_000)).toBe('4.2M');
    expect(tickLabel(2000, 'bytes')).toBe('2 kB');
    expect(tickLabel(25, 'ms')).toBe('25');
    expect(tickLabel(2.5, 'count')).toBe('2.5');
  });

  it('turns upstream per-pipe metrics (list or object) into bars without empty pipes', () => {
    const list = metrics([
      { name: 'A', count: 2, avg: 5, min: 1, max: 9 },
      { name: 'B', count: 0, avg: 0 },
      { name: 'C', count: 1, avg: 50, min: 50, max: 50 },
    ]);
    expect(pipeBars(list).map((bar) => bar.label)).toEqual(['A', 'C']);
    expect(pipeBars(list, true).map((bar) => bar.label)).toEqual(['C', 'A']);
    expect(pipeBars(list)[0]).toMatchObject({ value: 5, min: 1, max: 9, detail: '2 measurements' });
    expect(metrics({ X: { count: 1, avg: 2 } })).toEqual([{ name: 'X', count: 1, avg: 2 }]);
    expect(pipeBars(metrics([]))).toEqual([]);
  });
});
