import { useApp } from '../store/app';
import { toggle } from './filters';

/** Whether a floating panel is hidden; kept per screen and panel ("veri.left") across visits. */
export function usePanel(key: string): [boolean, () => void] {
  const hidden = useApp(s => s.hidden.includes(key));
  const set = useApp(s => s.set);
  return [hidden, () => set({ hidden: toggle(useApp.getState().hidden, key) })];
}
