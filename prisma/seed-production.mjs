/**
 * Production seed — run once on Vercel deploy. Idempotent.
 *
 * Creates: RBBL Tenant, BGBGN Branch, TenantAdmin, default Owner user.
 * Does NOT create sample products (production environment).
 *
 * Usage:
 *   npm run prisma:seed:prod  (node, no ts-node needed)
 *
 * Required env vars (set in Vercel dashboard before go-live):
 *   ADMIN_PASSWORD  — device registration password
 *   OWNER_PASSWORD  — owner login password
 *   OWNER_EMAIL     — optional, defaults to owner@rbbl.id
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

const prisma = new PrismaClient();

function parseCsv(filename) {
  const filePath = path.join(process.cwd(), 'prisma', 'wilayah', filename);
  if (!existsSync(filePath)) throw new Error(`File CSV wilayah tidak ditemukan: ${filePath}`);
  return parse(readFileSync(filePath, 'utf-8'), {
    columns: true,
    skip_empty_lines: true,
    cast: (value, context) => {
      if (
        context.column === 'id' ||
        (typeof context.column === 'string' && context.column.endsWith('_id'))
      ) {
        return String(value);
      }
      return value;
    },
  });
}

async function seedWilayah() {
  if ((await prisma.provinsi.count()) > 0) {
    console.log('  Wilayah sudah ada, dilewati');
    return;
  }
  const provinces = parseCsv('provinces.csv');
  await prisma.provinsi.createMany({
    data: provinces.map((p) => ({ id: p.id, name: p.name })),
    skipDuplicates: true,
  });
  const regencies = parseCsv('regencies.csv');
  await prisma.kabupaten.createMany({
    data: regencies.map((r) => ({ id: r.id, provinsiId: r.province_id, name: r.name })),
    skipDuplicates: true,
  });
  const districts = parseCsv('districts.csv');
  await prisma.kecamatan.createMany({
    data: districts.map((d) => ({ id: d.id, kabupatenId: d.regency_id, name: d.name })),
    skipDuplicates: true,
  });
  const villages = parseCsv('villages.csv');
  for (let i = 0; i < villages.length; i += 500) {
    await prisma.kelurahan.createMany({
      data: villages.slice(i, i + 500).map((v) => ({
        id: v.id,
        kecamatanId: v.district_id,
        name: v.name,
      })),
      skipDuplicates: true,
    });
  }
  console.log(
    `  Wilayah: ${provinces.length} provinsi, ${regencies.length} kabupaten, ${districts.length} kecamatan, ${villages.length} kelurahan`,
  );
}

async function main() {
  console.log('Seeding production database (RBBL)...');

  const adminPassword = process.env.ADMIN_PASSWORD;
  const ownerPassword = process.env.OWNER_PASSWORD;
  const ownerEmail    = process.env.OWNER_EMAIL ?? 'owner@rbbl.id';

  if (!adminPassword || !ownerPassword) {
    console.error(
      'ADMIN_PASSWORD and OWNER_PASSWORD must be set. Refusing to seed with default passwords.',
    );
    process.exit(1);
  }

  // Tenant
  const tenant = await prisma.tenant.upsert({
    where: { code: 'RBBL' },
    update: { name: 'Rumah Beku Bu Lilim', address: 'Jalan Bagbagan, Palabuhanratu', phone: '08156267498', email: 'info_rbbl@gmail.com' },
    create: { name: 'Rumah Beku Bu Lilim', code: 'RBBL', address: 'Jalan Bagbagan, Palabuhanratu', phone: '08156267498', email: 'info_rbbl@gmail.com' },
  });
  console.log('  Tenant: ' + tenant.name);

  // Branch
  const branch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'BGBGN' } },
    update: { name: 'Rumah Beku Bu Lilim', address: 'Jalan Bagbagan, Palabuhanratu' },
    create: { tenantId: tenant.id, name: 'Rumah Beku Bu Lilim', code: 'BGBGN', address: 'Jalan Bagbagan, Palabuhanratu' },
  });
  console.log('  Branch: ' + branch.name);

  await seedWilayah();

  // TenantAdmin
  const adminPasswordHash = await bcrypt.hash(adminPassword, 12);
  await prisma.tenantAdmin.upsert({
    where: { tenantId: tenant.id },
    update: { passwordHash: adminPasswordHash },
    create: { tenantId: tenant.id, passwordHash: adminPasswordHash },
  });
  console.log('  TenantAdmin password set');

  // Default Owner. The PIN is random and unused: the owner logs in by email.
  const dummyPinHash = await bcrypt.hash(randomUUID(), 12);
  const ownerPasswordHash = await bcrypt.hash(ownerPassword, 12);
  const owner = await prisma.user.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email: ownerEmail } },
    update: { passwordHash: ownerPasswordHash, pinHash: dummyPinHash },
    create: {
      tenantId: tenant.id, name: 'Owner RBBL', email: ownerEmail,
      pinHash: dummyPinHash, passwordHash: ownerPasswordHash, role: 'owner', isActive: true,
    },
  });
  console.log('  Owner: ' + owner.name + ' — ' + ownerEmail);

  console.log('');
  console.log("Production seed complete (RBBL)!");
  console.log('');
  console.log('Device Registration — POST /api/auth/register:');
  console.log('   tenantCode: RBBL');
  console.log('   branchCode: BGBGN');
  console.log('   adminPassword: (from ADMIN_PASSWORD)');
  console.log('');
  console.log('Owner login — POST /api/auth/login:');
  console.log('   email:    ' + ownerEmail);
  console.log('   password: (from OWNER_PASSWORD)');
  console.log('');
  console.log('Passwords are never printed. Keep them in the deploy environment.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
