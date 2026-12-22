import { SectionStack } from '@/components/nav/section-stack';
import { SECTION_SCREENS } from '@/lib/tab-screens';

/** The Customers page stack (P-01): its first page sits under any page opened into it. */
export const unstable_settings = { anchor: 'book/customers/index' };

export default function CustomersLayout() {
  return <SectionStack screens={SECTION_SCREENS['(customers)']} />;
}
