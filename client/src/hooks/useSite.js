import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api.js';

const HOUR = 3_600_000;

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: HOUR }).data ?? { gifsEnabled: false, captchaSiteKey: null, facePhotos: false };

/** The question of the day, or of another day. */
export const useQuestion = (day) => useQuery({ queryKey: ['question', day ?? 'today'], queryFn: () => api.question(day), staleTime: HOUR / 60 });

const NO_ADS = { feedFrequency: 6, placements: { feed: [], banner: [], sidebar: [] } };
// A failure here is silent: a missing advertisement is never a visitor's problem.
export const useAds = () => useQuery({ queryKey: ['ads'], queryFn: api.ads, staleTime: HOUR / 12, retry: false }).data ?? NO_ADS;
