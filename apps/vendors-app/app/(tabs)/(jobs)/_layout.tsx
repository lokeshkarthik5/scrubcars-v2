import { SectionStack } from '@/components/nav/section-stack';
import { SECTION_SCREENS } from '@/lib/tab-screens';

/** Jobs's page stack (P-01): its first page sits under any page opened into it. */
export const unstable_settings = { anchor: 'book/jobs' };

export default function JobsLayout() {
  return <SectionStack screens={SECTION_SCREENS['(jobs)']} />;
}
