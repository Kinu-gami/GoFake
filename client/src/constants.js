// Rules the browser and the API share live in shared/rules.json.
import rules from '../../shared/rules.json';

export const APP_NAME = rules.appName;
export const DEFAULT_DISPLAY_NAME = rules.defaultDisplayName;
export const LIMITS = rules.limits;
export const AVATAR = rules.avatar; // how many choices Face.jsx draws for each part
export const REACTIONS = rules.reactions;
export const SELF_HARM_PHRASES = rules.selfHarmPhrases;
export const REPORT_REASONS = rules.reportReasons;
export const ADMIN_ROLES = { ADMIN: 'admin', MODERATOR: 'moderator' };

// Counts what a person sees as characters, so a family emoji is one. Falls back to code
// points where Segmenter is missing.
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const countCharacters = (text = '') => (segmenter ? [...segmenter.segment(text)] : [...text]).length;
