import { SectionStack } from '@/components/nav/section-stack';
import { SECTION_SCREENS } from '@/lib/tab-screens';

/** Business's page stack (P-01): its first page sits under any page opened into it. */
export const unstable_settings = { anchor: 'book/business' };

export default function BusinessLayout() {
  return <SectionStack screens={SECTION_SCREENS['(business)']} />;
}
