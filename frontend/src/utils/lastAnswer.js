import { LAST_ANSWERS_KEY, getAccountKey, getScoring } from './auth.js';

// The last good answer from a page's API, kept on this device to show during an outage. Only for data
// that needs an account: it belongs to that account and its fantasy scoring, and logging out removes it.
const owner = () => {
  const account = getAccountKey();
  return account && JSON.stringify([account, getScoring()?.weights ?? null]);
};

const readAnswers = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_ANSWERS_KEY));
    return saved?.owner && saved.owner === owner() ? saved.answers || {} : {};
  } catch {
    return {};
  }
};

export function saveAnswer(name, data, now = new Date()) {
  const key = owner();
  if (!key) return;
  const answers = { ...readAnswers(), [name]: { data, savedAt: now.toISOString() } };
  try {
    localStorage.setItem(LAST_ANSWERS_KEY, JSON.stringify({ owner: key, answers }));
  } catch { /* Full or blocked storage: an outage will have nothing older to show. */ }
}

// { data, savedAt } or null.
export function getSavedAnswer(name) {
  const answer = readAnswers()[name];
  return answer?.data && answer.savedAt ? answer : null;
}

// "Dec 27, 8:14 PM", in the reader's own time zone.
export function formatSavedAt(savedAt) {
  return new Date(savedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
