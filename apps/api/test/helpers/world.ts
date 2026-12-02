import { localDate } from '../../src/common/time';
import { type Api, createProduct, type Session } from './app';

export interface Bakery {
  id: string;
  admin: Session;
  employee: Session & { membershipId: string };
  applicant: Session & { applicationId: string };
  ingredientId: string;
  productId: string;
}

export interface World {
  a: Bakery;
  b: Bakery;
  contractor: { id: string; admin: Session; linkId: string };
  pendingContractor: { id: string; admin: Session; applicationId: string };
}

async function bakery(api: Api, label: string): Promise<Bakery> {
  const admin = await api.register(`${label} Admin`);
  const id = await api.createOrganization(admin, `${label} Bakery`);
  const employee = await api.hireEmployee(id, admin, `${label} Employee`);
  const applicantSession = await api.register(`${label} Applicant`);
  const applied = await api
    .as(applicantSession)
    .post(`/organizations/${id}/applications`)
    .expect(201);
  const ingredient = await api
    .as(admin, id)
    .post('/ingredients')
    .send({
      name: `${label} Flour`,
      source: 'Mill',
      packQuantity: 20,
      packUnit: 'kg',
      packPrice: 30000,
    })
    .expect(201);
  await api
    .as(admin, id)
    .put(`/ingredients/${ingredient.body.id}/responsible`)
    .send({ employeeIds: [employee.userId] })
    .expect(200);
  // A first shift. Since 2026-12-02 every employee logs the day's output before End shift, so
  // "nothing made" is saved for it first.
  await api.as(employee, id).post('/punch').send({ action: 'start' }).expect(200);
  await api
    .as(employee, id)
    .put(`/output/${localDate('Asia/Seoul')}`)
    .send({ lines: [] })
    .expect(200);
  await api.as(employee, id).post('/punch').send({ action: 'end' }).expect(200);
  const productId = await createProduct(api, admin, id, ingredient.body.id, `${label} Bread`);
  await api
    .as(admin, id)
    .put(`/employees/${employee.userId}/products`)
    .send({ productIds: [productId] })
    .expect(200);
  await api
    .as(admin, id)
    .put('/shifts')
    .send({
      employeeId: employee.userId,
      days: [{ weekday: 1, startTime: '06:00', endTime: '14:00' }],
    })
    .expect(200);
  return {
    id,
    admin,
    employee,
    applicant: { ...applicantSession, applicationId: applied.body.id },
    ingredientId: ingredient.body.id,
    productId,
  };
}

/**
 * Two bakeries, each with an admin, an approved employee and a pending applicant; one contractor
 * approved by bakery A and one contractor still pending at bakery B.
 */
export async function buildWorld(api: Api): Promise<World> {
  const a = await bakery(api, 'Alpha');
  const b = await bakery(api, 'Beta');

  const contractorAdmin = await api.register('Cafe Admin');
  const contractorId = await api.createOrganization(contractorAdmin, 'Corner Cafe', 'contractor');
  const link = await api
    .as(contractorAdmin, contractorId)
    .post(`/organizations/${a.id}/applications`)
    .expect(201);
  await api.as(a.admin, a.id).post(`/applications/${link.body.id}/approve`).expect(200);

  const pendingAdmin = await api.register('Diner Admin');
  const pendingId = await api.createOrganization(pendingAdmin, 'Night Diner', 'contractor');
  const pending = await api
    .as(pendingAdmin, pendingId)
    .post(`/organizations/${b.id}/applications`)
    .expect(201);

  return {
    a,
    b,
    contractor: { id: contractorId, admin: contractorAdmin, linkId: link.body.id },
    pendingContractor: { id: pendingId, admin: pendingAdmin, applicationId: pending.body.id },
  };
}
