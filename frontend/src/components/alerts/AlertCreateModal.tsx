import type { Contract } from '../../services/marketDataService';
import type { AlertConditionType } from '../../services/alertService';
import { Modal } from '../shared/Modal';
import { AlertCreateForm } from './AlertCreateForm';

/** "Create alert" dialog opened from the chart's right-click menu, prefilled with the clicked price. */
export function AlertCreateModal({ contract, chartTimeframe, initialPrice, initialCondition, onClose }: {
  contract: Contract;
  chartTimeframe: string;
  initialPrice: string;
  initialCondition: AlertConditionType;
  onClose: () => void;
}) {
  return (
    <Modal
      onClose={onClose}
      title={<>Create alert on <span className="text-(--color-text)">{contract.name}</span></>}
      className="flex flex-col rounded-xl bg-(--color-surface) border border-(--color-border) shadow-2xl"
      style={{ width: 380, maxWidth: '94vw' }}
    >
      <AlertCreateForm
        variant="modal"
        contract={contract}
        chartTimeframe={chartTimeframe}
        initialPrice={initialPrice}
        initialCondition={initialCondition}
        onDone={onClose}
      />
    </Modal>
  );
}
