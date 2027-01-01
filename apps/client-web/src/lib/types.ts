/** What the client API returns (packages/contracts: ClientBasket, ClientPurchase, …). */
export interface StoreRow {
  id: string;
  name: string;
  address: string | null;
  joinedAt: string;
  lastVisitAt: string | null;
  basketCount: number;
  /** Decided 2026-12-10 (owner): the store's logo, shown at the very top of the app. */
  logoUrl?: string | null;
  /** Decided 2026-12-15 (owner): the place the store saved, for the Stores tab map. */
  latitude?: number | null;
  longitude?: number | null;
}

export interface Card {
  productId: string;
  name: string;
  imageUrl: string | null;
  pack: string | null;
  price: number | null;
  priceSource: 'app' | 'sale' | 'member' | 'shelf' | 'scale' | null;
  was: number | null;
  priced: boolean;
}

export interface Bank {
  bankName: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  /**
   * Decided 2026-12-16 (owner): the store confirms transfers from its bank SMS, so the name is
   * enough and a screenshot is asked for only if that fails.
   */
  smsConfirms?: boolean;
}

export interface StorePage {
  store: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    /** Owner, 2027-01-01: the store's Telegram name for shoppers, without the @. */
    telegram?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  /** Issue 146: the store lets this client scan now (from anywhere, or found inside lately). */
  canScan?: boolean;
  /** Decided 2026-12-18 (owner): percent off the transfer part of each purchase (0 = off). */
  transferDiscount?: number;
  /** Roadmap "Pre-order and pickup": the store takes orders ahead. */
  pickup?: boolean;
  /** Roadmap "Store AI for shoppers": the store answers what it has. */
  ask?: boolean;
  /** Decided 2026-12-30: take the items now and pay by a date; null while the store has it off. */
  payLater?: {
    max: number;
    payBy: string;
    blocked: 'first' | 'owing' | null;
    owingId: string | null;
  } | null;
  /** Decided 2026-12-30: the store's membership as this client sees it; null when it has none. */
  membership?: {
    on: boolean;
    price: number;
    days: number;
    discount: number;
    until: string | null;
    myDiscount: number;
    wouldHaveSaved: number;
  } | null;
  menu: Card[];
  newProducts: Card[];
  appSales: Card[];
  couponOffers: { id: string; price: number; value: number }[];
  bank: Bank | null;
  coupon: { balance: number; couponGroupId: string | null };
  /** Decided 2026-12-10 (owner): points collected at this store. */
  points?: {
    enabled: boolean;
    rate: number;
    balance: number;
    history: {
      id: string;
      amount: number;
      kind: string;
      reason: string | null;
      createdAt: string;
    }[];
  };
}

export interface PickupOrder {
  id: string;
  status: 'placed' | 'ready' | 'collected' | 'declined' | 'cancelled';
  pickupAt: string;
  note: string | null;
  total: number;
  declineReason: string | null;
  answeredAt: string | null;
  createdAt: string;
  store: { id: string; name: string; address: string | null };
  lines: { id: string; name: string; quantity: number; unitPrice: number; lineTotal: number }[];
}

export interface Line {
  id: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  priceSource: string;
  scaleLabel: string | null;
  lineTotal: number;
  imageUrl?: string | null;
}

export interface Basket {
  id: string | null;
  storeId: string;
  total: number;
  itemCount: number;
  /** Decided 2026-12-18 (owner): percent the store takes off the transfer part at Pay (0 = off). */
  transferDiscount?: number;
  lines: Line[];
}

export type PurchaseStatus =
  'pending_payment' | 'paid' | 'checked' | 'rejected' | 'cancelled' | 'refunded';

export interface Purchase {
  id: string;
  receiptNo: string;
  store: { id: string; name: string };
  status: PurchaseStatus;
  total: number;
  itemCount: number;
  couponAmount: number;
  /** What the client sends by transfer, after any transfer discount. */
  transferAmount: number;
  /** Decided 2026-12-18 (owner): won the transfer discount took off, and its percent. */
  transferDiscount?: number;
  transferDiscountRate?: number;
  orderedAt: string;
  sentAt: string | null;
  paidAt: string | null;
  checkedAt: string | null;
  /** The name given with "I have sent it". */
  senderName?: string | null;
  /** Decided 2026-12-16 (owner): the client asked the store to check the transfer by hand. */
  manualCheckAt?: string | null;
  /** Decided 2026-12-30: taken to pay later, and the last day to pay (Seoul). */
  payLaterAt?: string | null;
  payBy?: string | null;
  rejectReason: string | null;
  refundedAt: string | null;
  refundReason: string | null;
  cancelledAt: string | null;
  lines: Line[];
  pass: { usedAt: string | null; expiresAt: string } | null;
  bank: Bank | null;
  /** Decided 2026-12-10: the transfer proof the client sent; a short-lived private link. */
  proof?: { url: string; type: string } | null;
  /** Decided 2026-12-10: the client's latest refund request on this purchase, if any. */
  refundRequest?: RefundRequest | null;
  /** Decided 2026-12-10 (owner): points this purchase gave, after any refund. */
  points?: number;
}

export interface RefundRequest {
  id: string;
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
  reason: string;
  refundAccount: string | null;
  declineReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface Coupons {
  balances: {
    couponGroupId: string | null;
    groupName: string | null;
    stores: { id: string; name: string }[];
    balance: number;
  }[];
  orders: {
    id: string;
    store: { id: string; name: string };
    price: number;
    value: number;
    status: 'pending_payment' | 'approved' | 'rejected' | 'cancelled';
    sentAt: string | null;
    reviewedAt: string | null;
    rejectReason: string | null;
    createdAt: string;
  }[];
  history: {
    id: string;
    store: { id: string; name: string };
    amount: number;
    kind: string;
    reason: string | null;
    purchaseId: string | null;
    at: string;
  }[];
}

/** Roadmap "Store AI for shoppers": a product in an answer, and what a client asked for. */
export interface AskedProduct {
  productId: string;
  name: string;
  imageUrl: string | null;
  price: number | null;
  was: number | null;
  /** Where it stands (A1), when the store keeps its shelves. */
  shelf?: string | null;
  availability: 'in_stock' | 'out' | 'ask_staff';
}
export interface AskAnswer {
  match: 'found' | 'close' | 'none';
  more: number;
  items: AskedProduct[];
  instead: AskedProduct[];
  together: AskedProduct[];
}
export interface ItemRequest {
  id: string;
  text: string;
  productId: string | null;
  status: 'open' | 'arrived' | 'declined';
  note: string | null;
}
