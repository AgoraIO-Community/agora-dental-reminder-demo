import { snapshot, type BrowserSession } from './state';
import { visitsOwnedBy, visitView } from './calendar';

/** Everything this browser may see: its own campaigns and the fictional visits it started. */
export function dentalSnapshot(s: BrowserSession) {
    return { ...snapshot(s), visits: visitsOwnedBy(s.id).map(visitView) };
}
