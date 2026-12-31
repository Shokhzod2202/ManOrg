import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  adjustSchema,
  type AppPriceInput,
  type ChatMessageInput,
  chatMessageSchema,
  type ChatPageQuery,
  chatPageSchema,
  appPriceSchema,
  groupPatchSchema,
  groupSchema,
  type HistoryQuery,
  historyQuerySchema,
  menuSchema,
  newProductSchema,
  offerPatchSchema,
  offerSchema,
  passCheckSchema,
  type PointsAdjustInput,
  pointsAdjustSchema,
  type PurchasesQuery,
  purchasesQuerySchema,
  reapproveSchema,
  type RefundDecisionInput,
  type PickupAnswerInput,
  pickupAnswerSchema,
  type PickupListQuery,
  pickupListSchema,
  pickupSwitchSchema,
  askSwitchSchema,
  type ItemRequestAnswerInput,
  itemRequestAnswerSchema,
  type ItemRequestListQuery,
  itemRequestListSchema,
  refundDecisionSchema,
  type RefundRequestsQuery,
  refundRequestsQuerySchema,
  refundSchema,
  type ReviewInput,
  reviewSchema,
  type SettingsInput,
  settingsSchema,
  type UnregisteredListQuery,
  unregisteredListSchema,
} from './checkout.schemas';
import { CheckoutService } from './checkout.service';
import {
  type CouponGlanceInput,
  couponGlanceSchema,
  type CouponOrdersQuery,
  couponOrdersQuerySchema,
} from './coupon-orders.schemas';
import { CouponOrdersService } from './coupon-orders.service';
import { AskStoreService } from './ask-store.service';
import { ClientChatService } from './client-chat.service';
import { PickupOrdersService } from './pickup-orders.service';
import { type SettlePayLaterInput, settlePayLaterSchema } from './pay-later.schemas';
import { PayLaterService } from './pay-later.service';
import { UnregisteredScansService } from './unregistered-scans.service';
import {
  type EndMembershipInput,
  endMembershipSchema,
  type GiveMembershipInput,
  giveMembershipSchema,
} from './membership.schemas';
import { MembershipService } from './membership.service';

const uuid = new ParseUUIDPipe();

/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md section 6): Handheld checkout in the store
 * app. Permissions from section 3.
 */
@Controller('checkout')
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly chat: ClientChatService,
    private readonly pickups: PickupOrdersService,
    private readonly ask: AskStoreService,
    private readonly unregistered: UnregisteredScansService,
    private readonly coupons: CouponOrdersService,
    private readonly payLater: PayLaterService,
    private readonly memberships: MembershipService,
  ) {}

  /** Decided 2026-12-30: purchases clients took to pay later. */
  @Get('pay-later')
  @RequireOrg('checkout.pay_later')
  listPayLater(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.payLater.list(user, org);
  }

  @Post('pay-later/:id/settle')
  @HttpCode(200)
  @RequireOrg('checkout.pay_later')
  settlePayLater(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(settlePayLaterSchema) body: SettlePayLaterInput,
  ) {
    return this.payLater.settle(user, org, id, body);
  }

  /** Decided 2026-12-24 (owner): coupon purchases apart, with day/week/month history. */
  @Get('coupon-orders')
  @RequireOrg('checkout.transfers.review')
  couponOrders(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(couponOrdersQuerySchema) q: CouponOrdersQuery,
  ) {
    return this.coupons.list(user, org, q);
  }

  /** "Looks right" or "Something's wrong" on a coupon a bank SMS approved; audited. */
  @Post('coupon-orders/:id/glance')
  @HttpCode(200)
  @RequireOrg('checkout.transfers.review')
  glanceCouponOrder(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(couponGlanceSchema) body: CouponGlanceInput,
  ) {
    return this.coupons.glance(user, org, id, body);
  }

  /** Decided 2026-12-12 (owner): barcodes shoppers scanned that the store has not registered. */
  @Get('unregistered-scans')
  @RequireOrg('checkout.catalog.manage')
  unregisteredScans(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(unregisteredListSchema) q: UnregisteredListQuery,
  ) {
    return this.unregistered.list(user, org, q.status);
  }

  @Post('unregistered-scans/:id/dismiss')
  @HttpCode(200)
  @RequireOrg('checkout.catalog.manage')
  dismissUnregistered(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.unregistered.dismiss(user, org, id);
  }

  @Get('summary')
  @RequireOrg('checkout.transfers.review')
  summary(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.summary(user, org);
  }

  @Get('settings')
  @RequireOrg('checkout.manage')
  settings(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.settings(user, org);
  }

  @Put('settings')
  @RequireOrg('checkout.manage')
  saveSettings(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(settingsSchema) body: SettingsInput,
  ) {
    return this.checkout.saveSettings(user, org, body);
  }

  @Get('link')
  @RequireOrg('checkout.manage')
  link(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.link(user, org);
  }

  @Post('link')
  @RequireOrg('checkout.manage')
  newLink(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.newLink(user, org);
  }

  @Post('link/revoke')
  @HttpCode(200)
  @RequireOrg('checkout.manage')
  revokeLink(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.revokeLink(user, org);
  }

  @Get('menu')
  @RequireOrg('checkout.catalog.manage')
  menu(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.menu(user, org);
  }

  @Put('menu')
  @RequireOrg('checkout.catalog.manage')
  saveMenu(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(menuSchema) body: { productIds: string[] },
  ) {
    return this.checkout.saveMenu(user, org, body.productIds);
  }

  @Get('app-prices')
  @RequireOrg('checkout.catalog.manage')
  appPrices(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.appPrices(user, org);
  }

  @Post('app-prices')
  @RequireOrg('checkout.catalog.manage')
  addAppPrice(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(appPriceSchema) body: AppPriceInput,
  ) {
    return this.checkout.addAppPrice(user, org, body);
  }

  @Post('app-prices/:id/end')
  @HttpCode(200)
  @RequireOrg('checkout.catalog.manage')
  endAppPrice(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.checkout.endAppPrice(user, org, id);
  }

  @Get('new-products')
  @RequireOrg('checkout.catalog.manage')
  newProducts(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.newProducts(user, org);
  }

  @Post('new-products')
  @RequireOrg('checkout.catalog.manage')
  addNewProduct(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(newProductSchema) body: { productId: string; until?: string | null },
  ) {
    return this.checkout.addNewProduct(user, org, body.productId, body.until);
  }

  @Post('new-products/:id/end')
  @HttpCode(200)
  @RequireOrg('checkout.catalog.manage')
  endNewProduct(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.checkout.endNewProduct(user, org, id);
  }

  @Get('clients')
  @RequireOrg('checkout.clients.read')
  clients(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.clients(user, org);
  }

  @Get('clients/:userId')
  @RequireOrg('checkout.clients.read')
  client(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
  ) {
    return this.checkout.client(user, org, userId);
  }

  /** Decided 2026-12-24 (owner): stop matching deposits from a remembered bank name. */
  @Post('clients/:userId/bank-names/:id/forget')
  @HttpCode(200)
  @RequireOrg('checkout.manage')
  forgetBankName(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @Param('id', uuid) id: string,
  ) {
    return this.checkout.forgetBankName(user, org, userId, id);
  }

  @Post('clients/:userId/coupon-adjust')
  @HttpCode(200)
  @RequireOrg('checkout.coupons.adjust')
  adjust(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @ZodBody(adjustSchema) body: { amount: number; reason: string },
  ) {
    return this.checkout.adjust(user, org, userId, body.amount, body.reason);
  }

  /** Decided 2026-12-10 (owner): add or take a client's points, with a reason. */
  /** Decided 2026-12-30: the store gives a membership, or ends one and gives the unused part back. */
  @Post('clients/:userId/membership')
  @HttpCode(200)
  @RequireOrg('checkout.membership.manage')
  giveMembership(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @ZodBody(giveMembershipSchema) body: GiveMembershipInput,
  ) {
    return this.memberships.give(user, org, userId, body);
  }

  @Post('clients/:userId/membership/end')
  @HttpCode(200)
  @RequireOrg('checkout.membership.manage')
  endMembership(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @ZodBody(endMembershipSchema) body: EndMembershipInput,
  ) {
    return this.memberships.end(user, org, userId, body);
  }

  @Post('clients/:userId/points-adjust')
  @HttpCode(200)
  @RequireOrg('checkout.points.adjust')
  adjustPoints(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @ZodBody(pointsAdjustSchema) body: PointsAdjustInput,
  ) {
    return this.checkout.adjustPoints(user, org, userId, body);
  }

  @Get('transfers')
  @RequireOrg('checkout.transfers.review')
  transfers(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.transfers(user, org);
  }

  /** Decided 2026-12-10 (owner): conversations with clients, newest first. */
  @Get('chats')
  @RequireOrg('checkout.chat')
  chats(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.chat.storeChats(user, org);
  }

  @Get('chats/:userId/messages')
  @RequireOrg('checkout.chat')
  chatMessages(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @ZodQuery(chatPageSchema) q: ChatPageQuery,
  ) {
    return this.chat.storeMessages(user, org, userId, q);
  }

  @Post('chats/:userId/messages')
  @RequireOrg('checkout.chat')
  chatSend(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
    @ZodBody(chatMessageSchema) body: ChatMessageInput,
  ) {
    return this.chat.storeSend(user, org, userId, body);
  }

  @Post('chats/:userId/read')
  @HttpCode(200)
  @RequireOrg('checkout.chat')
  chatRead(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('userId', uuid) userId: string,
  ) {
    return this.chat.storeRead(user, org, userId);
  }

  /** Roadmap "Pre-order and pickup": orders clients placed ahead. */
  @Get('pickup-orders')
  @RequireOrg('checkout.transfers.review')
  pickupOrders(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(pickupListSchema) q: PickupListQuery,
  ) {
    return this.pickups.list(user, org, q);
  }

  @Put('pickup-orders/switch')
  @RequireOrg('checkout.manage')
  turnPickup(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(pickupSwitchSchema) body: { enabled: boolean },
  ) {
    return this.pickups.turn(user, org, body.enabled);
  }

  @Post('pickup-orders/:id/answer')
  @HttpCode(200)
  @RequireOrg('checkout.transfers.review')
  answerPickup(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(pickupAnswerSchema) body: PickupAnswerInput,
  ) {
    return this.pickups.answer(user, org, id, body);
  }

  /** Roadmap "Store AI for shoppers": what clients asked the store to bring in. */
  @Get('item-requests')
  @RequireOrg('checkout.chat')
  itemRequests(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(itemRequestListSchema) q: ItemRequestListQuery,
  ) {
    return this.ask.list(user, org, q);
  }

  @Put('item-requests/switch')
  @RequireOrg('checkout.manage')
  turnAsk(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(askSwitchSchema) body: { enabled: boolean },
  ) {
    return this.ask.turn(user, org, body.enabled);
  }

  @Post('item-requests/answer')
  @HttpCode(200)
  @RequireOrg('checkout.chat')
  answerItemRequests(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(itemRequestAnswerSchema) body: ItemRequestAnswerInput,
  ) {
    return this.ask.answer(user, org, body);
  }

  /** Decided 2026-12-10 (owner): refunds clients asked for. */
  @Get('refund-requests')
  @RequireOrg('checkout.refund')
  refundRequests(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(refundRequestsQuerySchema) q: RefundRequestsQuery,
  ) {
    return this.checkout.refundRequests(user, org, q);
  }

  @Post('refund-requests/:id/decide')
  @HttpCode(200)
  @RequireOrg('checkout.refund')
  decideRefund(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(refundDecisionSchema) body: RefundDecisionInput,
  ) {
    return this.checkout.decideRefund(user, org, id, body);
  }

  /** Decided 2026-12-10 (owner): Transfers → History, one day at a time. */
  @Get('transfers/history')
  @RequireOrg('checkout.transfers.review')
  history(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(historyQuerySchema) q: HistoryQuery,
  ) {
    return this.checkout.history(user, org, q);
  }

  /** Decided 2026-12-10 (owner): approve a transfer rejected by mistake; admins only. */
  @Post('purchases/:id/reapprove')
  @HttpCode(200)
  @RequireOrg('checkout.transfers.reapprove')
  reapprovePurchase(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(reapproveSchema) body: { reason: string },
  ) {
    return this.checkout.reapprovePurchase(user, org, id, body.reason);
  }

  @Post('coupon-orders/:id/reapprove')
  @HttpCode(200)
  @RequireOrg('checkout.transfers.reapprove')
  reapproveCouponOrder(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(reapproveSchema) body: { reason: string },
  ) {
    return this.checkout.reapproveCouponOrder(user, org, id, body.reason);
  }

  @Post('purchases/:id/review')
  @HttpCode(200)
  @RequireOrg('checkout.transfers.review')
  reviewPurchase(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(reviewSchema) body: ReviewInput,
  ) {
    return this.checkout.reviewPurchase(user, org, id, body);
  }

  @Post('coupon-orders/:id/review')
  @HttpCode(200)
  @RequireOrg('checkout.transfers.review')
  reviewCouponOrder(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(reviewSchema) body: ReviewInput,
  ) {
    return this.checkout.reviewCouponOrder(user, org, id, body);
  }

  @Get('purchases')
  @RequireOrg('checkout.purchases.read')
  purchases(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(purchasesQuerySchema) q: PurchasesQuery,
  ) {
    return this.checkout.purchases(user, org, q);
  }

  @Get('purchases/:id')
  @RequireOrg('checkout.purchases.read')
  purchase(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
  ) {
    return this.checkout.purchase(user, org, id);
  }

  @Post('purchases/:id/refund')
  @HttpCode(200)
  @RequireOrg('checkout.refund')
  refund(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(refundSchema) body: { reason: string },
  ) {
    return this.checkout.refund(user, org, id, body.reason);
  }

  @Get('coupon-offers')
  @RequireOrg('checkout.manage')
  offers(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.offers(user, org);
  }

  @Post('coupon-offers')
  @RequireOrg('checkout.manage')
  addOffer(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(offerSchema) body: { price: number; value: number },
  ) {
    return this.checkout.addOffer(user, org, body.price, body.value);
  }

  @Patch('coupon-offers/:id')
  @RequireOrg('checkout.manage')
  setOffer(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(offerPatchSchema) body: { active: boolean },
  ) {
    return this.checkout.setOffer(user, org, id, body.active);
  }

  @Get('coupon-groups')
  @RequireOrg('checkout.coupon_groups.manage')
  groups(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.checkout.groups(user, org);
  }

  @Get('owned-stores')
  @RequireOrg('checkout.coupon_groups.manage')
  ownedStores(@CurrentUser() user: AuthUser) {
    return this.checkout.ownedStores(user);
  }

  @Post('coupon-groups')
  @RequireOrg('checkout.coupon_groups.manage')
  createGroup(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(groupSchema) body: { name: string; storeIds: string[] },
  ) {
    return this.checkout.createGroup(user, org, body.name, body.storeIds);
  }

  @Patch('coupon-groups/:id')
  @RequireOrg('checkout.coupon_groups.manage')
  updateGroup(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', uuid) id: string,
    @ZodBody(groupPatchSchema) body: { name?: string; storeIds?: string[] },
  ) {
    return this.checkout.updateGroup(user, org, id, body);
  }

  /** PASS-4: store staff check a client's QR pass with the store app's Scan tab. */
  @Post('passes/check')
  @HttpCode(200)
  @RequireOrg('checkout.passes.check')
  checkPass(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(passCheckSchema) body: { code: string },
  ) {
    return this.checkout.checkPass(user, org, body.code);
  }
}
