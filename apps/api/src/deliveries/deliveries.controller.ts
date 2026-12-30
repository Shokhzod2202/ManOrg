import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { Errors } from '../common/errors';
import {
  type AuthUser,
  CurrentOrg,
  CurrentUser,
  type OrgContext,
  RequireOrg,
} from '../common/request-context';
import { isoDate } from '../common/time';
import { ZodBody, ZodQuery } from '../common/zod';
import {
  type ApproxTimeInput,
  approxTimeSchema,
  type StoreApprovalInput,
  storeApprovalSchema,
  decisionSchema,
  type DeliveryChangeInput,
  deliveryChangeSchema,
  type ListDeliveriesInput,
  listDeliveriesSchema,
  type SaveDeliveryInput,
  saveDeliverySchema,
} from './deliveries.schemas';
import { DeliveriesService } from './deliveries.service';
import {
  arrangeRouteSchema,
  deliveryRouteQuery,
  DeliveryRouteService,
} from './delivery-route.service';
import { DueNextService } from './due-next.service';

const contractorQuery = z.object({
  contractor_id: z.uuid().optional(),
  // Decided 2026-12-03: one delivery day's orders instead of the ones due next.
  date: z.iso.date().optional(),
});
const dateQuery = z.object({ date: z.iso.date().optional() });
/** Tick a product made for every contractor in the orders due next, or for one. */
const markMadeSchema = z.strictObject({
  productId: z.uuid(),
  contractorId: z.uuid().optional(),
  made: z.boolean(),
  date: z.iso.date().optional(),
});

function dateParam(date: string): string {
  if (!isoDate.safeParse(date).success) throw Errors.validation({ date: ['Use YYYY-MM-DD.'] });
  return date;
}

@Controller()
export class DeliveriesController {
  constructor(
    private readonly deliveries: DeliveriesService,
    private readonly dueNext: DueNextService,
    private readonly routes: DeliveryRouteService,
  ) {}

  @Get('contractors')
  @RequireOrg('deliveries.record')
  contractors(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    return this.deliveries.contractors(user, org);
  }

  @Put('contractors/:id/approx-time')
  @RequireOrg('deliveries.record')
  setApproxTime(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(approxTimeSchema) body: ApproxTimeInput,
  ) {
    return this.deliveries.setApproxTime(user, org, id, body);
  }

  /** Decided 2026-12-07: whether this store approves each delivery. */
  @Put('contractors/:id/store-approval')
  @RequireOrg('deliveries.record')
  setStoreApproval(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(storeApprovalSchema) body: StoreApprovalInput,
  ) {
    return this.deliveries.setStoreApproval(user, org, id, body.on);
  }

  @Get('deliveries')
  @RequireOrg('deliveries.read')
  list(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(listDeliveriesSchema) query: ListDeliveriesInput,
  ) {
    return this.deliveries.list(user, org, query);
  }

  @Get('deliveries/:id')
  @RequireOrg('deliveries.read')
  get(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.deliveries.get(user, org, id);
  }

  /** Decided 2026-11-29: the provider's products, to add one to a correction. */
  @Get('deliveries/:id/products')
  @RequireOrg('deliveries.requestChange')
  products(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.deliveries.products(user, org, id);
  }

  @Get('deliveries/:contractorId/:date')
  @RequireOrg('deliveries.record')
  getForDay(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('contractorId', new ParseUUIDPipe()) contractorId: string,
    @Param('date') date: string,
  ) {
    return this.deliveries.getForDay(user, org, contractorId, dateParam(date));
  }

  @Put('deliveries/:contractorId/:date')
  @RequireOrg('deliveries.record')
  save(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('contractorId', new ParseUUIDPipe()) contractorId: string,
    @Param('date') date: string,
    @ZodBody(saveDeliverySchema) body: SaveDeliveryInput,
  ) {
    return this.deliveries.save(user, org, contractorId, dateParam(date), body);
  }

  @Post('deliveries/:id/complete')
  @HttpCode(200)
  @RequireOrg('deliveries.record')
  complete(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.deliveries.complete(user, org, id);
  }

  @Post('deliveries/:id/confirm')
  @HttpCode(200)
  @RequireOrg('deliveries.confirm')
  confirm(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.deliveries.confirm(user, org, id);
  }

  @Post('deliveries/:id/change-requests')
  @RequireOrg('deliveries.requestChange')
  requestChange(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(deliveryChangeSchema) body: DeliveryChangeInput,
  ) {
    return this.deliveries.requestChange(user, org, id, body);
  }

  @Post('deliveries/:id/change-requests/:requestId/decision')
  @HttpCode(200)
  @RequireOrg('deliveries.decideChange')
  decide(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @ZodBody(decisionSchema) body: z.infer<typeof decisionSchema>,
  ) {
    return this.deliveries.decideChange(user, org, id, requestId, body.decision === 'approve');
  }

  @Get('orders/due-next')
  @RequireOrg('orders.readDueNext')
  dueNextOrders(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(contractorQuery) query: z.infer<typeof contractorQuery>,
  ) {
    return this.dueNext.dueNext(user, org, query.contractor_id, query.date);
  }

  // Decided 2026-12-30: a day's deliveries in the order to drive them.
  @Get('orders/route')
  @RequireOrg('orders.readDueNext')
  route(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodQuery(deliveryRouteQuery) query: z.infer<typeof deliveryRouteQuery>,
  ) {
    return this.routes.route(user, org, query);
  }

  // Admins arrange any order; a driver only the orders they drive (checked in the service).
  @Put('orders/route')
  @RequireOrg('orders.readDueNext')
  arrangeRoute(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(arrangeRouteSchema) body: z.infer<typeof arrangeRouteSchema>,
  ) {
    return this.routes.arrange(user, org, body);
  }

  @Post('orders/due-next/made')
  @HttpCode(200)
  @RequireOrg('orders.markMade')
  markMade(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @ZodBody(markMadeSchema) body: z.infer<typeof markMadeSchema>,
  ) {
    return this.dueNext.markMade(user, org, body);
  }

  @Get('employees/:id/orders/due-next')
  @RequireOrg('orders.readDueNext')
  employeeDueNext(
    @CurrentUser() user: AuthUser,
    @CurrentOrg() org: OrgContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(dateQuery) query: z.infer<typeof dateQuery>,
  ) {
    return this.dueNext.forEmployee(user, org, id, query.date);
  }
}
