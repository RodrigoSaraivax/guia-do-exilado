import type { LiveListing } from '../background/bridge';
import type { GameTextService } from '../price-check/game-text.service';
import { toTip, type TipItem, type TradeItem } from '../price-check/trade/price-tip';

// Same item box as the price check tooltip, in the game language.
export function liveTip(row: LiveListing | undefined, game: GameTextService): TipItem | null {
  return row?.item ? game.tip(toTip(row.item as TradeItem)) : null;
}
