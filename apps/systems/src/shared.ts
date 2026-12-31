/**
 * Menus and wording the two websites already have, used as they are, so the app and the websites
 * never disagree. Only files with no page or browser code in them.
 */
export {
  litPath,
  type Nav,
  type NavItem,
  navFor as storeMenu,
  type OrgType,
} from '../../market-web/src/lib/nav';
export { navFor as producerMenu } from '../../web/src/lib/nav';
export * from '../../web/src/lib/ingredient-form';
export * from '../../web/src/lib/ingredient-list';
export { ingredientBoard, remindFrom } from '../../web/src/lib/ingredient-orders';
export * from '../../web/src/lib/my-output';
export * from '../../web/src/lib/order-board';
export {
  monthRange as outputRange,
  nightShiftDay,
  oneDecimal,
  outputMonth,
  pace,
  paceText,
  perHour,
  shiftMonth,
  teamCooking,
} from '../../web/src/lib/output-days';
export * from '../../web/src/lib/producer-today';
export {
  emojiOf,
  REACTIONS,
  repeatText,
  ruleEnded,
  taskDraft,
  type TaskDraft,
  taskReady,
  taskRequest,
  withRepeat,
} from '../../web/src/lib/task-rules';
export { type ProductSort, sortProducts } from '../../web/src/lib/product-order';
export {
  type Notice,
  noticeWords as storeNotice,
  pageOf as storeNoticePage,
  TEXT as STORE_NOTICES,
} from '../../market-web/src/lib/notice-words';
export {
  noticePage as producerNoticePage,
  noticeWords as producerNotice,
} from '../../web/src/lib/notice-words';
export { mark } from '../../market-web/src/lib/mark';
export * from '../../market-web/src/lib/offers';
export * from '../../market-web/src/lib/own-items';
export { parseDay } from '../../market-web/src/lib/parse-day';
export {
  barcodeToSave,
  parseScaleBarcode,
  type ScaleLabel,
  scaleItemBarcodes,
} from '../../market-web/src/lib/scale-barcode';
export { scanConfirmCopy } from '../../market-web/src/lib/scan-confirm';
export { STOCK_PROMPT } from '../../market-web/src/lib/ai-prompts';
export { matchesSearch } from '../../market-web/src/lib/search';
export {
  COVERS,
  showsInList,
  type StatusItem,
  STOCK_TILES,
  type StockFilter,
  type StockStatus,
  tileCount,
} from '../../market-web/src/lib/stock-lists';
export { ORDER_PROMPT } from '../../market-web/src/lib/ai-prompts';
export { categoriesOf, keyOf } from '../../market-web/src/lib/order-lines';
export * from '../../market-web/src/lib/sell-unit';
export { move, sortSuppliers } from '../../market-web/src/lib/supplier-sort';
export * from '../../market-web/src/lib/checkout-lists';
export * from '../../market-web/src/lib/coupon-lists';
export { phoneText } from '../../market-web/src/lib/phone-text';
export * from '../../market-web/src/lib/checkout-clients';
export * from '../../market-web/src/lib/invoice-rules';
export * from '../../market-web/src/lib/finance-rules';
export * from '../../market-web/src/lib/delivery-rules';
export * from '../../market-web/src/lib/take-in';
export { posWarning } from '../../market-web/src/lib/pos-words';
export * from '../../market-web/src/lib/own-order';
export { type CatFilter, inCategory } from '../../market-web/src/lib/supplier-categories';
export * from '../../market-web/src/lib/partner-docs';
export * from '../../market-web/src/lib/shift-rules';
export * from '../../market-web/src/lib/pick-copy';
export * from '../../market-web/src/lib/seller-rules';
export * from '../../market-web/src/lib/today-rules';
export {
  byDue,
  type Customer,
  inStoreSet,
  type StoreFilter,
  type StoreGroup,
  storeMatches,
} from '../../market-web/src/lib/stores';
export * from '../../market-web/src/lib/store-terms';
