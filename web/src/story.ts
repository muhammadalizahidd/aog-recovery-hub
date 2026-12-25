import { useNavigate } from 'react-router';
import { api, useHub } from './api';

/** Start the Dallas story from the beginning, as the person who acts first. */
export async function openStory() {
  await api('POST', '/auth/demo', { role: 'coordinator' });
  await api('POST', '/sim/chapter', { chapter: 'start' });
}
export function useStory() {
  const { run } = useHub();
  const navigate = useNavigate();
  return async () => {
    if (await run(async () => { await openStory(); return true; })) navigate('/new?sample=1');
  };
}
