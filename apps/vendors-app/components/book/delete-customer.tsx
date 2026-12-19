import { useDeleteGarageCustomer } from '@repo/core/api/hooks/use-garage-book';
import { useT } from '@repo/core/i18n';
import { useState } from 'react';

import { ConfirmSheet } from '@repo/native-ui/sheet';
import { toast } from '@repo/native-ui/toast';

import { deleteCustomerError } from '@/lib/customer-delete';

/**
 * "Delete Ravi Kumar?" (P-11): the app's firm confirm sheet before one of the garage's own
 * customers is deleted. Their old jobs and bills stay. A refusal (they owe money, a plan is
 * running) stays in the sheet in plain words, so the owner knows what to do first.
 */
export function DeleteCustomerSheet({
  target,
  onClose,
  onDeleted,
}: {
  target: { id: string; name: string } | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const t = useT();
  const remove = useDeleteGarageCustomer();
  const [error, setError] = useState<string | undefined>(undefined);
  const close = () => {
    setError(undefined);
    onClose();
  };
  return (
    <ConfirmSheet
      open={target !== null}
      onClose={close}
      level="firm"
      title={target ? t('Delete {name}?', { name: target.name }) : t('Delete this customer?')}
      body={t('Their old jobs and bills stay. You can add their number again later.')}
      confirmLabel={t('Delete customer')}
      error={error}
      onConfirm={async () => {
        if (!target) return;
        setError(undefined);
        try {
          await remove.mutateAsync(target.id);
          toast.success(t('{name} deleted', { name: target.name }));
          close();
          onDeleted?.();
        } catch (failure) {
          setError(deleteCustomerError(failure, target.name));
        }
      }}
    />
  );
}
