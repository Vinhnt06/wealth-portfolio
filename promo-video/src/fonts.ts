import { loadFont as loadInterTight } from '@remotion/google-fonts/InterTight';
import { loadFont as loadSerif } from '@remotion/google-fonts/InstrumentSerif';
import { loadFont as loadMono } from '@remotion/google-fonts/JetBrainsMono';

export const { fontFamily: DISPLAY } = loadInterTight('normal', {
  weights: ['500', '600', '700', '800', '900'],
  subsets: ['latin'],
});

export const { fontFamily: SERIF } = loadSerif('italic', {
  weights: ['400'],
  subsets: ['latin'],
});

export const { fontFamily: MONO } = loadMono('normal', {
  weights: ['400', '500', '700'],
  subsets: ['latin'],
});

// Bảng màu khoá theo art-director (cấm tím)
export const C = {
  obsidian: '#09090b',
  slate: '#18181b',
  emerald: '#10b981',
  amber: '#eab308',
  rose: '#f43f5e',
  cyan: '#06b6d4',
  ink: '#fafafa',
  dim: 'rgba(250,250,250,0.55)',
} as const;
