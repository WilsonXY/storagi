import { test } from 'node:test';
import type * as cli from '../src/storagi.js';
import type * as contract from '../../server/src/contract.js';

// The CLI's copies of the shelf's answers must match the server's contract.
// `npm run typecheck` fails here when one side changes without the other.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same: [
  Same<cli.ShelfFile, contract.ShelfFile>,
  Same<cli.TextItem, contract.TextItem>,
  Same<cli.PairingStart, contract.PairingStart>,
  Same<cli.PairedAgent, contract.PairedAgent>,
] = [true, true, true, true];

test('the CLI reads the shapes the server contract states', () => {
  void same;
});
