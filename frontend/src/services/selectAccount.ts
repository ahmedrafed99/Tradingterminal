/**
 * The user picked an account: the selected chart moves to that broker with it.
 * The two change together, so they never point at different brokers (unless unlinked).
 */
import { brokerForContract, brokerIdOf, getBroker, type BrokerInfo } from '../constants/brokers';
import { selectActiveContract } from '../store/chartSelectors';
import { useStore } from '../store/useStore';
import { sameInstrument } from '../utils/accountFollow';
import { showToast } from '../utils/toast';
import { isViewOnlyContract } from '../utils/viewOnly';
import { marketDataService, type Contract } from './marketDataService';

/** The same instrument there, else the last chart on that broker, else its default symbol. */
async function contractOn(broker: BrokerInfo, current: Contract | null, accountId: string): Promise<Contract | undefined> {
  const search = (query: string) => marketDataService.searchContracts(query, false, { exchange: broker.id, accountId });
  if (current) {
    const same = sameInstrument(await search(current.base ?? current.name), current);
    if (same) return same;
  }
  const last = useStore.getState().lastContractByBroker[broker.id];
  if (last) return last;
  return (await search(broker.defaultSymbol)).find((c) => c.activeContract);
}

let latest = 0;

export async function selectAccount(accountId: string): Promise<void> {
  const request = ++latest;
  const s = useStore.getState();
  const account = s.accounts.find((a) => a.id === accountId);
  const broker = account && getBroker(brokerIdOf(account));
  if (!broker) return;
  if (!s.linkAccountChart) {
    s.setActiveAccountId(accountId);
    return;
  }

  const current = selectActiveContract(s);
  if (current && !isViewOnlyContract(current) && brokerForContract(String(current.id)).id === broker.id) {
    s.setActiveAccountId(accountId);
    return;
  }

  const contract = await contractOn(broker, current, accountId).catch(() => undefined);
  if (request !== latest) return; // another account was picked meanwhile
  if (!contract) {
    showToast('error', 'Account not switched', `Couldn't open a ${broker.label} chart. Try again.`);
    return;
  }
  const now = useStore.getState();
  now.setActiveAccountId(accountId);
  now.setChartContract(now.selectedChart, contract);
  now.setOrderContract(contract);
}
