import { asOwner, ownerDb } from './db';

export interface TenantFixture {
  bakeryId: string;
  contractorId: string;
  adminId: string;
  employeeId: string;
  contractorAdminId: string;
  productId: string;
  ingredientId: string;
  taskId: string;
  orderId: string;
  deliveryId: string;
}

let counter = 0;

/**
 * Creates a bakery and a linked contractor with at least one row in every org-scoped table,
 * so isolation tests have something to leak.
 */
export async function createTenantWithEveryTable(label: string): Promise<TenantFixture> {
  counter += 1;
  const tag = `${label.toLowerCase()}${counter}`;
  const db = ownerDb();
  const [admin, employee, contractorAdmin] = await Promise.all(
    ['admin', 'employee', 'buyer'].map((role) =>
      db.user.create({
        data: { name: `${label} ${role}`, email: `${role}.${tag}@test.local`, passwordHash: 'x' },
      }),
    ),
  );

  const bakery = await asOwner({ organizationId: null, userId: admin!.id }, (tx) =>
    tx.organization.create({
      data: { name: `${label} Bakery`, type: 'provider', createdById: admin!.id },
    }),
  );
  const contractor = await asOwner({ organizationId: null, userId: contractorAdmin!.id }, (tx) =>
    tx.organization.create({
      data: { name: `${label} Cafe`, type: 'contractor', createdById: contractorAdmin!.id },
    }),
  );

  // Decided 2026-12-09 (docs/client/MANUAL.md): a client who buys with their phone.
  const client = await db.user.create({
    data: { name: `${label} client`, email: `client.${tag}@test.local`, passwordHash: 'x' },
  });

  const ids = await asOwner({ organizationId: bakery.id, userId: admin!.id }, async (tx) => {
    const org = { organizationId: bakery.id };
    await tx.membership.createMany({
      data: [
        { ...org, userId: admin!.id, role: 'admin', status: 'active' },
        { ...org, userId: employee!.id, role: 'employee', status: 'active' },
      ],
    });
    await tx.contractorLink.create({
      data: {
        ...org,
        contractorOrgId: contractor.id,
        status: 'approved',
        requestedById: contractorAdmin!.id,
      },
    });
    await tx.shift.create({
      data: {
        ...org,
        employeeId: employee!.id,
        weekday: 1,
        startTime: new Date('1970-01-01T06:00:00Z'),
        endTime: new Date('1970-01-01T14:00:00Z'),
      },
    });
    await tx.punchEvent.create({
      data: { ...org, employeeId: employee!.id, eventType: 'start', source: 'self' },
    });
    await tx.punchChangeRequest.create({
      data: { ...org, employeeId: employee!.id, shiftDate: new Date('2026-11-02') },
    });
    await tx.wallLink.create({
      data: {
        ...org,
        name: 'Kitchen TV',
        tokenHash: `fixture-${org.organizationId}`,
        createdById: employee!.id,
      },
    });
    // Decided 2026-12-07: a seller's join link for stores.
    await tx.storeJoinLink.create({
      data: { ...org, token: `fixture-${org.organizationId}`, createdById: employee!.id },
    });
    // Decided 2026-12-12 (owner): an emailed invite for someone with no account yet.
    await tx.organizationInvite.create({
      data: {
        ...org,
        email: `invitee.${tag}@test.local`,
        role: 'employee',
        tokenHash: `fixture-${org.organizationId}`,
        invitedById: admin!.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    // Decided 2026-12-08 (MCP connector): a consent screen's one-time code.
    const oauthClient = await tx.oAuthClient.create({
      data: { name: 'Fixture app', redirectUris: ['https://example.com/cb'] },
    });
    await tx.oAuthCode.create({
      data: {
        ...org,
        clientId: oauthClient.id,
        userId: employee!.id,
        codeHash: `fixture-${org.organizationId}`,
        redirectUri: 'https://example.com/cb',
        codeChallenge: 'x'.repeat(43),
        access: 'read',
        expiresAt: new Date('2026-11-03T00:00:00Z'),
      },
    });
    // Decided 2026-12-03: Telegram groups and topics.
    const chatLink = await tx.telegramChatLink.create({
      data: { ...org, chatId: BigInt(-1000), title: 'Orders', linkedById: employee!.id },
    });
    await tx.telegramChatCode.create({
      data: {
        ...org,
        codeHash: `fixture-${org.organizationId}`,
        expiresAt: new Date('2026-11-03T00:00:00Z'),
        createdById: employee!.id,
      },
    });
    await tx.telegramOrderDraft.create({
      data: {
        ...org,
        contractorOrgId: org.organizationId,
        linkId: chatLink.id,
        userId: employee!.id,
        chatId: BigInt(-1000),
        deliveryDate: new Date('2026-11-03'),
        lines: [],
        expiresAt: new Date('2026-11-03T00:00:00Z'),
      },
    });
    await tx.telegramChatPost.create({
      data: { ...org, linkId: chatLink.id, event: 'delivery.completed', text: 'Fixture' },
    });
    await tx.ingredientSource.create({ data: { ...org, name: 'Market', color: '#2563eb' } });
    await tx.outputDispute.create({
      data: {
        ...org,
        loggedById: employee!.id,
        workDate: new Date('2026-11-02'),
        productId: employee!.id,
        teamId: employee!.id,
        loggedQuantity: 20,
        raisedById: employee!.id,
        quantity: 19,
      },
    });
    await tx.agentKey.create({
      data: {
        ...org,
        name: 'Grok',
        access: 'read',
        tokenHash: `fixture-agent-${org.organizationId}`,
        hint: 'abcd',
        createdById: employee!.id,
      },
    });
    await tx.hourlyRate.create({
      data: { ...org, employeeId: employee!.id, hourlyRate: 10_000, createdById: employee!.id },
    });
    await tx.salaryAdvance.create({
      data: {
        ...org,
        employeeId: employee!.id,
        amount: 100_000,
        paidOn: new Date('2026-11-02'),
        createdById: employee!.id,
      },
    });
    const type = await tx.productType.create({ data: { ...org, name: 'Bakery' } });
    const product = await tx.product.create({
      data: {
        ...org,
        name: 'Bread',
        imageUrl: 'products/bread.jpg',
        minutesPer10: 12,
        typeId: type.id,
      },
    });
    const ingredient = await tx.ingredient.create({
      data: { ...org, name: 'Flour', source: 'Mill', packQuantity: 20, packUnit: 'kg' },
    });
    await tx.ingredientPrice.create({
      data: { ...org, ingredientId: ingredient.id, packPrice: 30_000, createdById: admin!.id },
    });
    await tx.productIngredient.create({
      data: { ...org, productId: product.id, ingredientId: ingredient.id },
    });
    await tx.employeeProduct.create({
      data: { ...org, employeeId: employee!.id, productId: product.id },
    });
    // Decided 2026-11-30: a recipe for the product, and someone cooking it.
    const recipe = await tx.recipe.create({
      data: { ...org, productId: product.id, title: 'Bread', createdById: admin!.id },
    });
    await tx.recipeRun.create({
      data: { ...org, recipeId: recipe.id, employeeId: employee!.id, snapshot: {} },
    });
    await tx.ingredientResponsibility.create({
      data: { ...org, ingredientId: ingredient.id, employeeId: employee!.id },
    });
    const rule = await tx.recurringTask.create({
      data: {
        ...org,
        assigneeId: employee!.id,
        createdById: admin!.id,
        title: 'Clean ovens',
        frequency: 'daily',
        startDate: new Date('2026-01-01T00:00:00Z'),
      },
    });
    const task = await tx.task.create({
      data: {
        ...org,
        assigneeId: employee!.id,
        createdById: admin!.id,
        title: 'Clean ovens',
        recurringTaskId: rule.id,
        occurrenceDate: new Date('2026-01-01T00:00:00Z'),
      },
    });
    await tx.taskAssignee.create({ data: { ...org, taskId: task.id, employeeId: employee!.id } });
    await tx.taskPhoto.create({
      data: {
        ...org,
        taskId: task.id,
        fileUrl: 'photos/1.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 1000,
      },
    });
    await tx.taskReaction.create({
      data: { ...org, taskId: task.id, userId: admin!.id, reaction: 'clap' },
    });
    await tx.taskComment.create({
      data: { ...org, taskId: task.id, authorId: admin!.id, body: 'Well done' },
    });
    await tx.ingredientOrder.create({
      data: {
        ...org,
        ingredientId: ingredient.id,
        requestedById: employee!.id,
        quantity: 2,
        packPrice: 30_000,
        taskId: task.id,
      },
    });
    const team = await tx.team.create({ data: { ...org, ownerId: employee!.id, name: 'Team A' } });
    await tx.teamMember.create({ data: { ...org, teamId: team.id, employeeId: employee!.id } });
    await tx.outputEntry.create({
      data: {
        ...org,
        employeeId: employee!.id,
        workDate: new Date('2026-11-02'),
        productId: product.id,
        quantity: 30,
        teamId: team.id,
      },
    });
    await tx.dailyLog.create({
      data: {
        ...org,
        employeeId: employee!.id,
        workDate: new Date('2026-11-02'),
        cleaningHours: 1,
      },
    });
    await tx.notification.create({
      data: { ...org, userId: admin!.id, type: 'application.created' },
    });
    await tx.auditLog.create({
      data: {
        ...org,
        actorType: 'user',
        actorId: admin!.id,
        action: 'create',
        entity: 'product',
        entityId: product.id,
      },
    });
    const sale = { ...org, contractorOrgId: contractor.id };
    const order = await tx.order.create({
      data: { ...sale, deliveryDate: new Date('2026-11-02'), placedById: contractorAdmin!.id },
    });
    await tx.orderLine.create({
      data: {
        ...sale,
        orderId: order.id,
        productId: product.id,
        productName: 'Bread',
        quantity: 30,
      },
    });
    const change = await tx.orderChangeRequest.create({
      data: { ...sale, orderId: order.id, requestedById: contractorAdmin!.id },
    });
    await tx.orderChangeItem.create({
      data: {
        ...sale,
        requestId: change.id,
        productId: product.id,
        productName: 'Bread',
        fromQuantity: 30,
        toQuantity: 40,
        kind: 'increase',
      },
    });
    const delivery = await tx.delivery.create({
      data: { ...sale, orderId: order.id, deliveryDate: new Date('2026-11-02') },
    });
    await tx.deliveryLine.create({
      data: {
        ...sale,
        deliveryId: delivery.id,
        productId: product.id,
        productName: 'Bread',
        orderedQuantity: 30,
        deliveredQuantity: 20,
      },
    });
    await tx.deliveryChangeRequest.create({
      data: { ...sale, deliveryId: delivery.id, requestedById: contractorAdmin!.id, payload: {} },
    });
    const conversation = await tx.botConversation.create({
      data: { ...org, userId: admin!.id, title: 'Add flour' },
    });
    await tx.botMessage.create({
      data: { ...org, conversationId: conversation.id, seq: 1, role: 'user', content: [] },
    });
    await tx.botProposal.create({
      data: {
        ...org,
        conversationId: conversation.id,
        tool: 'upsert_ingredient',
        input: {},
        preview: { summary: 'Add flour', rows: 1, changes: [] },
        rows: 1,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await tx.productPrice.create({
      data: { ...org, productId: product.id, unitPrice: 1000, createdById: admin!.id },
    });
    await tx.productSale.create({
      data: { ...org, productId: product.id, salePrice: 900, createdById: admin!.id },
    });
    await tx.productStar.create({ data: { ...org, productId: product.id } });
    await tx.orderDraft.create({
      data: { ...org, userId: admin!.id, supplierOrgId: contractor.id, lines: [] },
    });
    await tx.partnerChatRead.create({
      data: { ...org, partnerOrgId: contractor.id, lastReadAt: new Date() },
    });
    await tx.orgDocument.create({
      data: { ...org, kind: 'other', title: 'Leaflet', fileKey: 'x', createdById: admin!.id },
    });
    await tx.partnerMessage.create({
      data: { ...sale, senderOrgId: bakery.id, senderUserId: admin!.id, body: 'Hello' },
    });
    await tx.partnerDetailChange.create({
      data: { ...sale, details: { businessName: 'Shop' }, requestedById: contractorAdmin!.id },
    });
    const payment = await tx.payment.create({
      data: {
        ...sale,
        submittedById: contractorAdmin!.id,
        submittedAmount: 1000,
        proofKey: 'x',
        proofType: 'image/png',
      },
    });
    await tx.paymentAllocation.create({
      data: {
        ...sale,
        paymentId: payment.id,
        deliveryId: delivery.id,
        amount: 1000,
        createdById: admin!.id,
      },
    });
    const period = await tx.settlementPeriod.create({
      data: {
        ...sale,
        startDate: new Date('2026-11-01'),
        endDate: new Date('2026-11-12'),
        kind: 'mid_month',
        status: 'closed',
        createdById: admin!.id,
      },
    });
    await tx.settlementReport.create({
      data: {
        ...sale,
        periodId: period.id,
        openingBalance: 0,
        deliveredValue: 0,
        approvedPayments: 0,
        adjustments: 0,
        closingBalance: 0,
        snapshot: {},
        closedById: admin!.id,
      },
    });
    await tx.balanceAdjustment.create({
      data: {
        ...sale,
        effectiveDate: new Date('2026-11-13'),
        amount: 1,
        reason: 'test',
        createdById: admin!.id,
      },
    });
    await tx.botUsage.create({
      data: { ...org, month: '2026-11', inputTokens: 1, outputTokens: 1 },
    });
    // Store platform M1 and M3.
    const tier = await tx.priceTier.create({ data: { ...org, name: 'VIP', discountPercent: 10 } });
    await tx.productBarcode.create({
      data: { ...org, productId: product.id, barcode: `880-${label}` },
    });
    await tx.productTierPrice.create({
      data: {
        ...org,
        productId: product.id,
        tierId: tier.id,
        unitPrice: 900,
        createdById: admin!.id,
      },
    });
    const location = await tx.stockLocation.create({
      data: { ...org, name: 'Main', isDefault: true },
    });
    const lot = await tx.stockLot.create({
      data: { ...org, productId: product.id, locationId: location.id, quantity: 1 },
    });
    await tx.stockMovement.create({
      data: {
        ...org,
        productId: product.id,
        locationId: location.id,
        lotId: lot.id,
        kind: 'receive',
        quantity: 1,
        actorId: admin!.id,
      },
    });
    // Decided 2026-12-10: a batch of sales brought in from the POS.
    await tx.saleImport.create({
      data: { ...org, key: 'pos-2026-12-01', actorId: admin!.id, lineCount: 1 },
    });
    // Decided 2026-12-29: the key of a stock change sent from a phone.
    await tx.requestKey.create({
      data: { ...org, userId: admin!.id, key: 'phone-key-1', action: 'stock.out', bodyHash: 'x' },
    });
    // Decided 2026-12-10 (ORG-2): an earlier name of the organization.
    await tx.organizationNameHistory.create({
      data: { ...org, oldName: 'Old name', newName: 'New name', changedById: admin!.id },
    });
    // Decided 2026-12-10 (CAT-1, CAT-9): a public catalog link and one view of it.
    const catalogLink = await tx.catalogLink.create({
      data: { ...org, token: `catalog-${org.organizationId}`, createdById: admin!.id },
    });
    await tx.catalogLinkEvent.create({ data: { ...org, linkId: catalogLink.id, kind: 'view' } });
    // Decided 2026-12-10 (owner): who gets which notification, and the catalog post schedule.
    await tx.notificationSetting.create({ data: { ...org, rules: {} } });
    await tx.telegramCatalogSchedule.create({ data: { ...org, enabled: false } });
    await tx.paymentRequestSetting.create({ data: { ...org, afterDelivery: false } });
    await tx.orderPromptSetting.create({ data: { ...org, enabled: false } });
    await tx.standingOrder.create({
      data: { ...org, supplierOrgId: org.organizationId, createdById: admin!.id, enabled: false },
    });
    // Decided 2026-12-10 (PRM-1 to PRM-6): a store group with a member, and a promotion.
    const storeGroup = await tx.storeGroup.create({
      data: { ...org, name: 'Fixture group', createdById: admin!.id },
    });
    await tx.storeGroupMember.create({
      data: {
        ...org,
        groupId: storeGroup.id,
        storeOrgId: org.organizationId,
        addedById: admin!.id,
      },
    });
    const promotion = await tx.promotion.create({
      data: {
        ...org,
        title: 'Fixture promotion',
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 86_400_000),
        allStores: true,
        createdById: admin!.id,
      },
    });
    await tx.promotionProduct.create({
      data: { ...org, promotionId: promotion.id, productId: product.id },
    });
    await tx.promotionEvent.create({ data: { ...org, promotionId: promotion.id, kind: 'seen' } });
    // Decided 2026-12-10: a habit smart defaults learned.
    await tx.userHabit.create({
      data: {
        ...org,
        userId: admin!.id,
        key: 'stock.cover',
        counts: { '7': 1 },
        lastValue: '7',
        uses: 1,
      },
    });
    // Decided 2026-12-06: stock counts waiting for an admin.
    await tx.stockCount.create({
      data: {
        ...org,
        locationId: location.id,
        lines: [{ productId: product.id, counted: 1, system: 1 }],
        submittedById: admin!.id,
      },
    });
    await tx.supplierProductMap.create({
      data: {
        ...org,
        supplierOrgId: bakery.id,
        supplierProductId: product.id,
        productId: product.id,
      },
    });
    // Decided 2026-12-13 (#53): a store's Auto Stock In switch for one supplier.
    await tx.storeSupplierAutoStockIn.create({
      data: { ...org, supplierOrgId: bakery.id, autoStockIn: true },
    });
    // Store platform M4.
    await tx.operationManual.create({ data: { ...org, title: 'Opening', createdById: admin!.id } });
    await tx.expense.create({
      data: {
        ...org,
        spentOn: new Date('2026-11-13'),
        category: 'Rent',
        amount: 1,
        createdById: admin!.id,
      },
    });
    // Decided 2026-12-13: a store's own supplier with one item on its list.
    const customSupplier = await tx.customSupplier.create({
      data: { ...org, name: 'Fixture supplier', createdById: admin!.id },
    });
    const customCategory = await tx.customSupplierCategory.create({
      data: { ...org, supplierId: customSupplier.id, name: 'Drinks' },
    });
    const customItem = await tx.customSupplierItem.create({
      data: {
        ...org,
        supplierId: customSupplier.id,
        productId: product.id,
        categoryId: customCategory.id,
      },
    });
    await tx.customSupplierDocument.create({
      data: {
        ...org,
        supplierId: customSupplier.id,
        kind: 'halal_certificate',
        title: 'Halal certificate',
        fileKey: `${org.organizationId}.document.11111111-1111-4111-8111-111111111111.pdf`,
        createdById: admin!.id,
      },
    });
    await tx.sharedItemLink.create({
      data: {
        ...org,
        customSupplierItemId: customItem.id,
        productId: product.id,
        createdById: admin!.id,
      },
    });
    const access = await tx.customSupplierAccess.create({
      data: {
        ...org,
        customSupplierId: customSupplier.id,
        supplierOrgId: org.organizationId,
        offeredById: admin!.id,
      },
    });
    await tx.supplierBalanceAgreement.create({
      data: {
        ...org,
        accessId: access.id,
        supplierOrgId: org.organizationId,
        asOf: new Date('2026-11-14'),
        amount: 1000,
        proposedByOrgId: org.organizationId,
        proposedById: admin!.id,
      },
    });
    await tx.supplierReminder.create({
      data: { ...org, customSupplierId: customSupplier.id, payOn: true },
    });
    await tx.supplierTaxInvoice.create({
      data: {
        ...org,
        customSupplierId: customSupplier.id,
        issuedOn: new Date('2026-11-14'),
        supplyAmount: 1000,
        vat: 100,
        createdById: admin!.id,
      },
    });
    await tx.customSupplierPayment.create({
      data: {
        ...org,
        supplierId: customSupplier.id,
        amount: 1000,
        paidOn: new Date('2026-11-14'),
        createdById: admin!.id,
      },
    });
    const customOrder = await tx.customSupplierOrder.create({
      data: {
        ...org,
        supplierId: customSupplier.id,
        number: 1,
        pickupOn: new Date('2026-11-14'),
        createdById: admin!.id,
      },
    });
    await tx.customSupplierOrderLine.create({
      data: {
        ...org,
        orderId: customOrder.id,
        itemId: customItem.id,
        productId: product.id,
        name: 'Bread',
        unit: 'box',
        unitsPerBox: 1,
        quantity: 1,
      },
    });
    // Decided 2026-12-09 (docs/client/MANUAL.md): clients and Handheld Checkout.
    const mine = { ...org, userId: client.id };
    await tx.clientJoinLink.create({
      data: { ...org, token: `client-${org.organizationId}`, createdById: admin!.id },
    });
    await tx.storeClient.create({ data: mine });
    await tx.checkoutSettings.create({ data: { ...org, bankName: 'KB', accountNumber: '1' } });
    await tx.transferSpeaker.create({
      data: { ...org, token: `speaker-${org.organizationId}`, createdById: admin!.id },
    });
    await tx.menuItem.create({ data: { ...org, productId: product.id, createdById: admin!.id } });
    await tx.appPrice.create({
      data: { ...org, productId: product.id, price: 800, createdById: admin!.id },
    });
    await tx.newProduct.create({ data: { ...org, productId: product.id, createdById: admin!.id } });
    const purchase = await tx.clientPurchase.create({
      data: { ...mine, status: 'paid', total: 800, itemCount: 1, transferAmount: 800 },
    });
    await tx.clientPurchaseLine.create({
      data: {
        ...mine,
        purchaseId: purchase.id,
        productId: product.id,
        name: 'Bread',
        quantity: 1,
        unitPrice: 800,
        priceSource: 'app',
      },
    });
    // Decided 2026-12-11: one forwarded deposit message for this store.
    await tx.bankSmsMessage.create({
      data: {
        ...org,
        messageHash: `fixture-${org.organizationId}`,
        rawBody: '입금 800',
        bank: 'kb',
        amount: 800,
        depositor: 'Fixture',
        result: 'approved',
        purchaseId: purchase.id,
      },
    });
    // Decided 2026-12-30: a client's membership at the store.
    await tx.clientMembership.create({
      data: {
        ...org,
        userId: client.id,
        startsAt: new Date('2026-12-01T00:00:00Z'),
        endsAt: new Date('2026-12-31T00:00:00Z'),
        days: 30,
        price: 5000,
        discountBp: 500,
      },
    });
    // Decided 2026-12-24: a bank deposit name remembered for the client.
    await tx.clientBankName.create({
      data: {
        ...org,
        userId: client.id,
        name: 'Fixture Bank',
        normalized: 'FIXTUREBANK',
        createdBy: client.id,
      },
    });
    // Decided 2026-12-12: a barcode a client scanned that the store has not registered.
    const unregistered = await tx.unregisteredScan.create({
      data: { ...org, code: `fixture-${org.organizationId}`, lastRead: {}, lastUserId: client.id },
    });
    await tx.unregisteredScanSighting.create({
      data: { ...mine, reportId: unregistered.id, source: 'typed' },
    });
    // Roadmap "Pre-order and pickup": an order to pick up.
    const pickup = await tx.pickupOrder.create({
      data: { ...mine, total: 800, pickupAt: new Date('2026-11-02T05:00:00Z') },
    });
    await tx.pickupOrderLine.create({
      data: {
        ...mine,
        pickupOrderId: pickup.id,
        productId: product.id,
        name: 'Bread',
        quantity: 1,
        unitPrice: 800,
      },
    });
    // Roadmap "Store AI for shoppers": something a client asked for.
    await tx.itemRequest.create({ data: { ...mine, text: 'Basmati rice 10 kg' } });
    // Decided 2026-12-10: a refund a client asked for.
    await tx.refundRequest.create({
      data: { ...mine, purchaseId: purchase.id, reason: 'Stale', refundAccount: 'KB 1' },
    });
    // Decided 2026-12-10: points the purchase earned.
    await tx.pointLedger.create({
      data: { ...mine, amount: 8, kind: 'earn', purchaseId: purchase.id, actorId: admin!.id },
    });
    // Decided 2026-12-10: a conversation between the client and the store.
    const chat = await tx.clientChat.create({
      data: { ...mine, lastMessageAt: new Date('2026-11-02T00:00:00Z'), lastPreview: 'Hi' },
    });
    await tx.clientMessage.create({
      data: { ...mine, chatId: chat.id, fromClient: true, senderId: client.id, body: 'Hi' },
    });
    await tx.purchasePass.create({
      data: {
        ...mine,
        purchaseId: purchase.id,
        tokenHash: `fixture-${org.organizationId}`,
        expiresAt: new Date('2026-11-03T00:00:00Z'),
      },
    });
    const couponGroup = await tx.couponGroup.create({
      data: { ...org, name: 'Fixture group', createdById: admin!.id },
    });
    await tx.couponGroupStore.create({
      data: { ...org, groupId: couponGroup.id, addedById: admin!.id },
    });
    const offer = await tx.couponOffer.create({
      data: { ...org, price: 10_000, value: 12_000, createdById: admin!.id },
    });
    await tx.couponOrder.create({
      data: { ...mine, offerId: offer.id, price: 10_000, value: 12_000 },
    });
    await tx.couponLedger.create({
      data: { ...mine, amount: 12_000, kind: 'top_up', actorId: admin!.id },
    });
    // Store platform M5: the organization's plan. Only the system admin writes subscriptions, so
    // the fixture lifts FORCE row-level security for this one insert (the table owner may).
    await tx.$executeRawUnsafe('ALTER TABLE "subscriptions" NO FORCE ROW LEVEL SECURITY');
    await tx.$executeRaw`INSERT INTO "subscriptions" ("organization_id", "plan_id")
      SELECT ${bakery.id}::uuid, "id" FROM "plans" WHERE "code" = 'beta'`;
    await tx.$executeRawUnsafe('ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY');
    return {
      productId: product.id,
      ingredientId: ingredient.id,
      taskId: task.id,
      orderId: order.id,
      deliveryId: delivery.id,
    };
  });

  await asOwner({ organizationId: contractor.id, userId: contractorAdmin!.id }, (tx) =>
    tx.membership.create({
      data: {
        organizationId: contractor.id,
        userId: contractorAdmin!.id,
        role: 'admin',
        status: 'active',
      },
    }),
  );

  return {
    bakeryId: bakery.id,
    contractorId: contractor.id,
    adminId: admin!.id,
    employeeId: employee!.id,
    contractorAdminId: contractorAdmin!.id,
    ...ids,
  };
}
