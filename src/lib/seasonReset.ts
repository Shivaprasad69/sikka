import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  type Firestore,
} from 'firebase/firestore';
import { stripUndefined } from './betSettlement';
import { DEFAULT_DEBT_FLOOR, roundINR } from './format';
import { getPrestigeTier } from './prestige';
import type { SeasonArchiveDoc, WalletDoc } from '../types/casino';

/**
 * Checks if `wallet.currentSeason < currentMonthKey` inside a Firestore transaction.
 * Archives the completed month to `users/{uid}/casinoSeasons/{oldSeason}` and resets wallet counters.
 */
export async function checkAndRunSeasonReset(
  db: Firestore,
  uid: string,
  currentMonthKey: string,
): Promise<SeasonArchiveDoc | null> {
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');

  return runTransaction(db, async (tx) => {
    const walletSnap = await tx.get(walletRef);
    if (!walletSnap.exists()) return null;

    const raw = walletSnap.data() as Partial<WalletDoc>;
    const oldSeason = typeof raw.currentSeason === 'string' ? raw.currentSeason : '';
    if (!oldSeason || oldSeason >= currentMonthKey) {
      return null;
    }

    const archiveRef = doc(db, 'users', uid, 'casinoSeasons', oldSeason);
    const archiveSnap = await tx.get(archiveRef);

    const endingActive = roundINR(Number(raw.activeBalance ?? 0));
    const endingVault = Math.max(0, roundINR(Number(raw.vaultBalance ?? 0)));
    const endingNetWorth = roundINR(endingActive + endingVault);
    const totalWagered = roundINR(Number(raw.totalWagered ?? 0));
    const totalWon = roundINR(Number(raw.totalWon ?? 0));
    const gamblingPnL = roundINR(totalWon - totalWagered);
    const totalClaimedVana = roundINR(Number(raw.totalClaimedVana ?? 0));
    const totalClaimedSolara = roundINR(Number(raw.totalClaimedSolara ?? 0));
    const totalPenalties = roundINR(Number(raw.totalPenalties ?? 0));
    const badgeTier = getPrestigeTier(endingNetWorth).id;
    const now = Date.now();

    const archiveDoc: SeasonArchiveDoc = {
      season: oldSeason,
      endingActive,
      endingVault,
      endingNetWorth,
      totalWagered,
      totalWon,
      gamblingPnL,
      totalClaimedVana,
      totalClaimedSolara,
      totalPenalties,
      badgeTier,
      archivedAt: now,
    };

    if (!archiveSnap.exists()) {
      tx.set(archiveRef, stripUndefined(archiveDoc));
    }

    tx.set(
      walletRef,
      stripUndefined({
        activeBalance: 0,
        vaultBalance: 0,
        debtFloor: Number(raw.debtFloor ?? DEFAULT_DEBT_FLOOR),
        totalWagered: 0,
        totalWon: 0,
        totalClaimedVana: 0,
        totalClaimedSolara: 0,
        totalPenalties: 0,
        currentSeason: currentMonthKey,
        updatedAt: now,
      }),
    );

    return archiveDoc;
  });
}

export async function fetchArchivedSeasons(
  db: Firestore,
  uid: string,
): Promise<SeasonArchiveDoc[]> {
  const seasonsRef = collection(db, 'users', uid, 'casinoSeasons');
  const q = query(seasonsRef, orderBy('season', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as Partial<SeasonArchiveDoc>;
    return {
      season: String(data.season || d.id),
      endingActive: roundINR(Number(data.endingActive ?? 0)),
      endingVault: roundINR(Number(data.endingVault ?? 0)),
      endingNetWorth: roundINR(Number(data.endingNetWorth ?? 0)),
      totalWagered: roundINR(Number(data.totalWagered ?? 0)),
      totalWon: roundINR(Number(data.totalWon ?? 0)),
      gamblingPnL: roundINR(Number(data.gamblingPnL ?? 0)),
      totalClaimedVana: roundINR(Number(data.totalClaimedVana ?? 0)),
      totalClaimedSolara: roundINR(Number(data.totalClaimedSolara ?? 0)),
      totalPenalties: roundINR(Number(data.totalPenalties ?? 0)),
      badgeTier: data.badgeTier || getPrestigeTier(Number(data.endingNetWorth ?? 0)).id,
      archivedAt: Number(data.archivedAt ?? 0),
    };
  });
}
