// The demo build (vite --mode demo) only: the parts of the normal screens that behave differently in the demo.
export const DEMO = import.meta.env.VITE_DEMO === '1';
let snapFn: (gridId: string, cell: number) => number = (_g, i) => i;
if (DEMO) import('./engine').then(m => { snapFn = m.snapCell; });
/** A picked kare -> the nearest kare whose answers were recorded (identity outside the demo). */
export const snapCell = (gridId: string, cell: number) => snapFn(gridId, cell);
