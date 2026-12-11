import type * as cli from '../src/storagi.js';
import type * as contract from '../../server/src/contract.js';

type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
export const same: [
  Same<cli.ShelfFile, contract.ShelfFile>,
  Same<cli.FileListing, Pick<contract.FileListing, 'files'>>,
  Same<cli.TextItem, contract.TextItem>,
  Same<cli.TextListing, contract.TextListing>,
  Same<cli.PairingStart, contract.PairingStart>,
  Same<cli.PairedAgent, contract.PairedAgent>,
  Same<cli.PairingApproved, contract.PairingApproved>,
] = [true, true, true, true, true, true, true];
