import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Errors } from '../common/errors';
import { type AuthUser, CurrentUser, Public } from '../common/request-context';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type AddLineInput,
  addLineSchema,
  couponOrderSchema,
  joinSchema,
  type HereInput,
  hereSchema,
  lineQuantitySchema,
  paySchema,
  purchasesQuerySchema,
  type RefundRequestInput,
  refundRequestSchema,
  type SentInput,
  sentSchema,
  type SignUpInput,
  signUpSchema,
  phoneSignInSchema,
  type PhoneSignInInput,
  type StartShoppingInput,
  startShoppingSchema,
  type UpdateMeInput,
  updateMeSchema,
} from './client.schemas';
import {
  type ChatMessageInput,
  chatMessageSchema,
  type ChatPageQuery,
  chatPageSchema,
  type PickupOrderInput,
  pickupOrderSchema,
  type AskQuery,
  askSchema,
  type ItemRequestInput,
  itemRequestSchema,
  type UnregisteredScanInput,
  unregisteredScanSchema,
} from '../checkout/checkout.schemas';
import { AskStoreService } from '../checkout/ask-store.service';
import { ClientChatService } from '../checkout/client-chat.service';
import { PickupOrdersService } from '../checkout/pickup-orders.service';
import {
  MAX_SCAN_PHOTO_BYTES,
  UnregisteredScansService,
} from '../checkout/unregistered-scans.service';
import { ClientService, MAX_TRANSFER_PROOF_BYTES } from './client.service';
import { type JoinMembershipInput, joinMembershipSchema } from '../checkout/membership.schemas';

const uuid = new ParseUUIDPipe();

/** Decided 2026-12-09: client sign-up is rate-limited like the store app's (spec section 12). */
@Public()
@UseGuards(ThrottlerGuard)
@Controller('client/auth')
export class ClientAuthController {
  constructor(private readonly clients: ClientService) {}

  /** AUTH-1. Email sign-in, refresh, sign-out and forgot password use /auth/… as the store app does. */
  @Post('sign-up')
  signUp(@ZodBody(signUpSchema) body: SignUpInput) {
    return this.clients.signUp(body);
  }

  /** Decided 2026-12-18 (owner): sign in with the mobile number and password. */
  @Post('sign-in')
  @HttpCode(200)
  signIn(@ZodBody(phoneSignInSchema) body: PhoneSignInInput) {
    return this.clients.phoneSignIn(body);
  }
}

/** What a client's join link shows before signing in. */
@Public()
@Controller('client/join')
export class ClientJoinPreviewController {
  constructor(private readonly clients: ClientService) {}

  @Get(':storeId/:token')
  preview(@Param('storeId', uuid) storeId: string, @Param('token') token: string) {
    return this.clients.preview(storeId, token);
  }
}

/**
 * Decided 2026-12-15 (owner): guest mode. Anyone can open a store that takes clients, see its
 * prices (sales included) and scan without an account; paying needs one. Read only, apart from
 * reporting an unknown barcode. No account, no personal data, and rate-limited per network
 * address. A store that does not take clients, or any other organization, is 404.
 */
@Public()
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller('client/guest/stores')
export class ClientGuestController {
  constructor(
    private readonly clients: ClientService,
    private readonly unregistered: UnregisteredScansService,
  ) {}

  @Get(':storeId')
  store(@Param('storeId', uuid) storeId: string) {
    return this.clients.guestStore(storeId);
  }

  @Get(':storeId/scan-catalog')
  scanCatalog(@Param('storeId', uuid) storeId: string) {
    return this.clients.guestScanCatalog(storeId);
  }

  @Get(':storeId/barcodes/:code')
  lookup(@Param('storeId', uuid) storeId: string, @Param('code') code: string) {
    return this.clients.guestLookup(storeId, code.slice(0, 64));
  }

  /** Same as a client's report, kept without a person and marked as a guest's. Always 202. */
  @Post(':storeId/unregistered-scans')
  @HttpCode(202)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('photo', { limits: { fileSize: MAX_SCAN_PHOTO_BYTES + 1, files: 1 } }),
  )
  reportUnregistered(
    @Param('storeId', uuid) storeId: string,
    @UploadedFile() photo: Express.Multer.File | undefined,
    @ZodBody(unregisteredScanSchema) body: UnregisteredScanInput,
  ) {
    return this.unregistered.report(null, storeId, body, photo);
  }
}

/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md section 6): the client app. Signed in as a
 * client (an account with a client profile); there is no organization header.
 */
@Controller('client')
export class ClientController {
  constructor(
    private readonly clients: ClientService,
    private readonly chat: ClientChatService,
    private readonly pickups: PickupOrdersService,
    private readonly ask: AskStoreService,
    private readonly unregistered: UnregisteredScansService,
  ) {}

  /**
   * Decided 2026-12-12 (owner): a scanned barcode the store has not registered, reported by the
   * phone by itself (multipart; an optional photo of the barcode in `photo`). Always 202.
   */
  @Post('stores/:storeId/unregistered-scans')
  @HttpCode(202)
  @UseInterceptors(
    FileInterceptor('photo', { limits: { fileSize: MAX_SCAN_PHOTO_BYTES + 1, files: 1 } }),
  )
  reportUnregistered(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @UploadedFile() photo: Express.Multer.File | undefined,
    @ZodBody(unregisteredScanSchema) body: UnregisteredScanInput,
  ) {
    return this.unregistered.report(user.userId, storeId, body, photo);
  }

  /** Decided 2026-12-10 (owner): the client's conversations with their stores. */
  @Get('chats')
  chats(@CurrentUser() user: AuthUser) {
    return this.chat.clientChats(user.userId);
  }

  /** Roadmap "Store AI for shoppers": does the store have it, what does it cost, what else. */
  @Get('stores/:storeId/ask')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  askStore(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodQuery(askSchema) q: AskQuery,
  ) {
    return this.ask.ask(user.userId, storeId, q.q);
  }

  @Get('stores/:storeId/item-requests')
  itemRequests(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    return this.ask.mine(user.userId, storeId);
  }

  @Post('stores/:storeId/item-requests')
  requestItem(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(itemRequestSchema) body: ItemRequestInput,
  ) {
    return this.ask.request(user.userId, storeId, body);
  }

  @Get('stores/:storeId/messages')
  messages(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodQuery(chatPageSchema) q: ChatPageQuery,
  ) {
    return this.chat.clientMessages(user.userId, storeId, q);
  }

  @Post('stores/:storeId/messages')
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(chatMessageSchema) body: ChatMessageInput,
  ) {
    return this.chat.clientSend(user.userId, storeId, body);
  }

  @Post('stores/:storeId/messages/read')
  @HttpCode(200)
  readMessages(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    return this.chat.clientRead(user.userId, storeId);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.clients.me(user.userId);
  }

  /** Decided 2026-12-10 (owner): a store or bakery account adds shopping (mobile number). */
  @Post('me/start-shopping')
  @HttpCode(200)
  startShopping(
    @CurrentUser() user: AuthUser,
    @ZodBody(startShoppingSchema) body: StartShoppingInput,
  ) {
    return this.clients.startShopping(user.userId, body);
  }

  @Patch('me')
  updateMe(@CurrentUser() user: AuthUser, @ZodBody(updateMeSchema) body: UpdateMeInput) {
    return this.clients.updateMe(user.userId, body);
  }

  @Post('join/:storeId/:token')
  @HttpCode(200)
  join(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @Param('token') token: string,
    @ZodBody(joinSchema) body: { source: 'link' | 'qr' },
  ) {
    return this.clients.join(user.userId, storeId, token, body.source);
  }

  @Get('stores')
  stores(@CurrentUser() user: AuthUser) {
    return this.clients.stores(user.userId);
  }

  /** Decided 2026-12-16 (owner): every store on HayPay's map, joined or not. */
  @Get('map')
  map(@CurrentUser() user: AuthUser) {
    return this.clients.map(user.userId);
  }

  /** Decided 2026-12-16 (owner): the store the client is in, from Scan or the Map tab (2026-12-21: the store's own radius, 40 m by default). */
  @Post('here')
  @HttpCode(200)
  here(@CurrentUser() user: AuthUser, @ZodBody(hereSchema) body: HereInput) {
    return this.clients.here(user.userId, body);
  }

  @Get('stores/:storeId')
  store(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    return this.clients.store(user.userId, storeId);
  }

  /** Decided 2026-12-30: buys the store's membership with coupon money, as it was shown. */
  @Post('stores/:storeId/membership')
  @HttpCode(200)
  joinMembership(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(joinMembershipSchema) body: JoinMembershipInput,
  ) {
    return this.clients.joinMembership(user.userId, storeId, body);
  }

  @Delete('stores/:storeId')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    await this.clients.leave(user.userId, storeId);
  }

  @Get('stores/:storeId/barcodes/:code')
  lookup(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @Param('code') code: string,
  ) {
    return this.clients.lookup(user.userId, storeId, code.slice(0, 64));
  }

  /** Barcodes and client prices, for matching scans on the phone (decided 2026-12-12). */
  @Get('stores/:storeId/scan-catalog')
  scanCatalog(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    return this.clients.scanCatalog(user.userId, storeId);
  }

  @Get('stores/:storeId/basket')
  basket(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    return this.clients.basket(user.userId, storeId);
  }

  /** Decided 2026-12-12: an Idempotency-Key the basket already took adds nothing again. */
  @Post('stores/:storeId/basket/lines')
  addLine(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(addLineSchema) body: AddLineInput,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    if (key !== undefined && (key.length < 8 || key.length > 100)) {
      throw Errors.badRequest(
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key must be 8 to 100 characters.',
      );
    }
    return this.clients.addLine(user.userId, storeId, body, key);
  }

  /** Cancel all: empties the open basket (decided 2026-12-12). */
  @Delete('stores/:storeId/basket/lines')
  clearBasket(@CurrentUser() user: AuthUser, @Param('storeId', uuid) storeId: string) {
    return this.clients.clearBasket(user.userId, storeId);
  }

  @Patch('stores/:storeId/basket/lines/:lineId')
  setQuantity(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @Param('lineId', uuid) lineId: string,
    @ZodBody(lineQuantitySchema) body: { quantity: number },
  ) {
    return this.clients.setQuantity(user.userId, storeId, lineId, body.quantity);
  }

  @Delete('stores/:storeId/basket/lines/:lineId')
  removeLine(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @Param('lineId', uuid) lineId: string,
  ) {
    return this.clients.removeLine(user.userId, storeId, lineId);
  }

  @Post('stores/:storeId/basket/pay')
  @HttpCode(200)
  pay(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(paySchema) body: { couponAmount: number; payLater: boolean },
  ) {
    return this.clients.pay(user.userId, storeId, body.couponAmount, body.payLater);
  }

  @Get('purchases')
  purchases(@CurrentUser() user: AuthUser, @ZodQuery(purchasesQuerySchema) q: { status?: string }) {
    return this.clients.purchases(user.userId, q.status);
  }

  @Get('purchases/:id')
  purchase(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.clients.purchase(user.userId, id);
  }

  /**
   * Decided 2026-12-10 (owner): multipart with the transfer proof in `proof`; required.
   * Decided 2026-12-16 (owner): optional when the store confirms transfers from its bank SMS.
   */
  @Post('purchases/:id/sent')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('proof', { limits: { fileSize: MAX_TRANSFER_PROOF_BYTES + 1, files: 1 } }),
  )
  sent(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ZodBody(sentSchema) body: SentInput,
  ) {
    return this.clients.sent(user.userId, id, proof, body.senderName);
  }

  /**
   * Decided 2026-12-16 (owner): bank SMS has not confirmed the transfer; the client corrects the
   * sender name and the received deposits are matched again.
   */
  @Post('purchases/:id/sender-name')
  @HttpCode(200)
  correctSender(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @ZodBody(sentSchema) body: SentInput,
  ) {
    return this.clients.correctSender(user.userId, id, body.senderName);
  }

  /**
   * Decided 2026-12-16 (owner): SMS confirmation failed; multipart with the transfer screenshot in
   * `proof`, required. The store checks it by hand and the client may take a waiting pass.
   */
  @Post('purchases/:id/manual-check')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('proof', { limits: { fileSize: MAX_TRANSFER_PROOF_BYTES + 1, files: 1 } }),
  )
  manualCheck(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
  ) {
    return this.clients.manualCheck(user.userId, id, proof);
  }

  @Post('purchases/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.clients.cancel(user.userId, id);
  }

  /** Decided 2026-12-10 (owner): ask the store for a refund of a paid purchase. */
  @Post('purchases/:id/refund-request')
  @HttpCode(200)
  requestRefund(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @ZodBody(refundRequestSchema) body: RefundRequestInput,
  ) {
    return this.clients.requestRefund(user.userId, id, body);
  }

  @Post('purchases/:id/refund-request/cancel')
  @HttpCode(200)
  cancelRefund(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.clients.cancelRefund(user.userId, id);
  }

  @Post('purchases/:id/again')
  @HttpCode(200)
  again(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.clients.again(user.userId, id);
  }

  @Post('purchases/:id/pass')
  @HttpCode(200)
  pass(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.clients.pass(user.userId, id);
  }

  /** Roadmap "Pre-order and pickup": order ahead, pay when picking up. */
  @Get('pickup-orders')
  pickupOrders(@CurrentUser() user: AuthUser) {
    return this.pickups.mine(user.userId);
  }

  @Post('stores/:storeId/pickup-orders')
  placePickup(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(pickupOrderSchema) body: PickupOrderInput,
  ) {
    return this.pickups.place(user.userId, storeId, body);
  }

  @Post('pickup-orders/:id/cancel')
  @HttpCode(200)
  cancelPickup(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.pickups.cancel(user.userId, id);
  }

  @Post('pickup-orders/:id/basket')
  @HttpCode(200)
  async pickupToBasket(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    const o = await this.pickups.forBasket(user.userId, id);
    return this.clients.addOrdered(user.userId, o.storeId, o.lines);
  }

  @Get('coupons')
  coupons(@CurrentUser() user: AuthUser) {
    return this.clients.coupons(user.userId);
  }

  @Post('stores/:storeId/coupon-orders')
  orderCoupon(
    @CurrentUser() user: AuthUser,
    @Param('storeId', uuid) storeId: string,
    @ZodBody(couponOrderSchema) body: { offerId: string },
  ) {
    return this.clients.orderCoupon(user.userId, storeId, body.offerId);
  }

  /** Decided 2026-12-10 (owner): multipart with the transfer proof in `proof`; required. */
  @Post('coupon-orders/:id/sent')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('proof', { limits: { fileSize: MAX_TRANSFER_PROOF_BYTES + 1, files: 1 } }),
  )
  couponSent(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @ZodBody(sentSchema) body: SentInput,
  ) {
    return this.clients.couponSent(user.userId, id, proof, body.senderName);
  }

  @Post('coupon-orders/:id/cancel')
  @HttpCode(200)
  couponCancel(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.clients.couponCancel(user.userId, id);
  }
}
