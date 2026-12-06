import { rewriteSystemPath } from '@/lib/deep-link';
import { isShareExtensionLink } from '@/lib/enquiry-channels-view';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  // "Share to Detlio" on iOS (0089): the share extension's link is no screen. The share intake
  // reads what was shared and opens Add an enquiry; the router just goes to the start.
  if (isShareExtensionLink(path)) return '/';
  return rewriteSystemPath(path);
}
