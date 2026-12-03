/**
 * Brokers a user can connect. Settings, symbol search and the chart legend read this list,
 * so adding a broker to the app starts here.
 */
export interface BrokerInfo {
  id: string;
  label: string;
  logo: string;
  /** How the user signs in: typing an API key, or approving access on the broker's own site. */
  login: 'api-key' | 'oauth';
  /** Symbol put on the chart when this broker connects and nothing was picked yet. */
  defaultSymbol: string;
  /** Symbol search lists instruments before anything is typed. */
  listsOnEmptySearch: boolean;
}

export const PROJECTX_ID = 'projectx';
export const CTRADER_ID = 'ctrader';

export const BROKERS: BrokerInfo[] = [
  {
    id: PROJECTX_ID,
    label: 'TopstepX',
    logo: 'https://s2fassets.s3.us-east-1.amazonaws.com/projectx-login.png',
    login: 'api-key',
    defaultSymbol: 'NQ',
    listsOnEmptySearch: false,
  },
  {
    id: CTRADER_ID,
    label: 'cTrader',
    logo: 'https://www.google.com/s2/favicons?domain=ctrader.com&sz=64',
    login: 'oauth',
    defaultSymbol: 'EURUSD',
    listsOnEmptySearch: true,
  },
];

export function getBroker(id: string | undefined): BrokerInfo | undefined {
  return BROKERS.find((b) => b.id === id);
}

/** Connections saved before there was a choice of broker have none recorded: they are ProjectX. */
export function brokerIdOf(connection: { exchange?: string }): string {
  return connection.exchange ?? PROJECTX_ID;
}
