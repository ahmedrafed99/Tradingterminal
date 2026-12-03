import type { Contract } from '../../services/marketDataService';
import { contractSymbol } from '../../utils/contractSymbol';
import { InstrumentLogo } from './InstrumentLogo';

const LOGO_SIZE = 16;

/** Instrument cell of a table row: logo + symbol. */
export function ContractSymbol({ contract, contractId }: { contract: Contract | null; contractId: string }) {
  return (
    <span className="inline-flex items-center justify-center gap-1.5 max-w-full align-middle">
      {contract && <InstrumentLogo contract={contract} size={LOGO_SIZE} />}
      <span className="truncate">{contractSymbol(contract, contractId)}</span>
    </span>
  );
}
