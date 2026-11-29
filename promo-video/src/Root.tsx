import React from 'react';
import { Composition } from 'remotion';
import { PromoVideo } from './PromoVideo';
import { FPS, H, TOTAL, W } from './timeline';

export const RemotionRoot: React.FC = () => (
  <Composition id="PromoVideo" component={PromoVideo} durationInFrames={TOTAL} fps={FPS} width={W} height={H} />
);
