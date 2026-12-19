import prisma from '../src/lib/prisma.js';
import { randomUUID } from 'node:crypto';
import { PRODUCT_PRESETS } from '../src/modules/shop/product-presets.seed.js';
import { CLINICAL_CASES } from '../src/modules/school/academyContent.js';
import { createOnlySeedRecord, productPresetIdentityWhere } from './lib/create-only-seed.js';

if (process.env.NODE_ENV !== 'production') {
  throw new Error('bootstrap-production-catalog.ts is production-only');
}

const ACADEMY_NAME = 'DentVision Academy OS';

function slugify(value: string) {
  return value.toLowerCase().replace(/ё/g, 'е').replace(/[^a-z0-9а-я]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

async function ensureMarketplaceCatalog() {
  const categoryNames = [...new Set(PRODUCT_PRESETS.map((p) => p.categoryQuery))];
  const categories = new Map<string, string>();

  for (let index = 0; index < categoryNames.length; index += 1) {
    const name = categoryNames[index]!;
    const slug = slugify(name);
    const existing = await prisma.shopCategory.findUnique({ where: { slug } });
    const row = existing ?? await prisma.shopCategory.create({
      data: { id: randomUUID(), name, slug, sortOrder: index, isActive: true },
    });
    categories.set(name, row.id);
  }

  let created = 0;
  let preserved = 0;
  let duplicateIdentityGroups = 0;
  for (const preset of PRODUCT_PRESETS) {
    const categoryId = categories.get(preset.categoryQuery) ?? null;
    // ProductPreset.manufacturer is the country. Product.manufacturer stores
    // the brand, while Product.country stores the country. Match the exact
    // platform-owned identity and never overwrite an existing commercial row.
    const identity = productPresetIdentityWhere(preset);
    const existing = await prisma.product.findMany({
      where: identity,
      select: { id: true },
      take: 2,
    });
    if (existing.length > 0) {
      preserved += 1;
      if (existing.length > 1) {
        duplicateIdentityGroups += 1;
        console.warn(`[BOOTSTRAP] Duplicate platform product identity preserved: ${preset.name}`);
      }
      continue;
    }

    await prisma.product.create({
      data: {
        id: randomUUID(),
        name: preset.name,
        brand: preset.brand,
        category: preset.categoryQuery,
        categoryId,
        price: preset.avgPrice,
        stock: 0,
        minStock: 0,
        description: preset.description,
        unit: preset.unit,
        tags: preset.tags,
        specs: preset.specs,
        manufacturer: preset.brand,
        country: preset.manufacturer,
        currency: 'KZT',
        ownBrand: true,
        isActive: true,
      },
    });
    created += 1;
  }
  const totalProducts = await prisma.product.count({ where: { isActive: true } });
  const totalCategories = await prisma.shopCategory.count({ where: { isActive: true } });
  console.log(`[BOOTSTRAP] Marketplace catalog: +${created}, preserved ${preserved}, duplicate identity groups ${duplicateIdentityGroups}, active products ${totalProducts}, active categories ${totalCategories}`);
}

async function ensureAcademy() {
  let academy = await prisma.academy.findFirst({ where: { name: ACADEMY_NAME }, select: { id: true } });
  if (!academy) {
    academy = await prisma.academy.create({ data: { id: randomUUID(), name: ACADEMY_NAME, city: 'Казахстан' }, select: { id: true } });
  }

  let organization = await prisma.organization.findFirst({
    where: { originalType: 'Academy', originalId: academy.id },
    select: { id: true },
  });
  if (!organization) {
    organization = await prisma.organization.create({
      data: {
        id: randomUUID(),
        name: ACADEMY_NAME,
        type: 'ACADEMY',
        originalType: 'Academy',
        originalId: academy.id,
        contacts: { country: 'KZ' },
      },
      select: { id: true },
    });
  }

  const branch = await prisma.branch.findFirst({
    where: { organizationId: organization.id, code: 'PLATFORM' },
    select: { id: true },
  });
  if (!branch) {
    await prisma.branch.create({
      data: {
        id: randomUUID(),
        organizationId: organization.id,
        code: 'PLATFORM',
        name: 'DentVision Academy',
        city: 'Казахстан',
        active: true,
        isDefault: true,
      },
    });
  }

  let coursesCreated = 0;
  let coursesPreserved = 0;
  for (const clinicalCase of CLINICAL_CASES) {
    const title = `Кейс: ${clinicalCase.title}`;
    const existing = await prisma.course.findFirst({
      where: { academyId: academy.id, title },
      select: { id: true },
    });
    const seeded = await createOnlySeedRecord(existing, () => prisma.course.create({
      data: {
        id: randomUUID(),
        title,
        description: clinicalCase.description,
        author: clinicalCase.author,
        category: clinicalCase.category,
        price: 0,
        format: 'course',
        academyId: academy.id,
        meta: { source: 'DentVision Academy OS', caseId: clinicalCase.id, tags: clinicalCase.tags },
      },
      select: { id: true },
    }));
    const course = seeded.record;
    if (seeded.created) coursesCreated += 1;
    else coursesPreserved += 1;

    const lesson = await prisma.lesson.findFirst({ where: { courseId: course.id, title: 'Клинический разбор' }, select: { id: true } });
    if (!lesson) {
      await prisma.lesson.create({
        data: {
          id: randomUUID(),
          courseId: course.id,
          title: 'Клинический разбор',
          content: clinicalCase.description,
          order: 1,
          duration: 30,
        },
      });
    }
  }

  const totalCourses = await prisma.course.count({ where: { academyId: academy.id } });
  const totalAcademies = await prisma.academy.count();
  console.log(`[BOOTSTRAP] Academy: ${academy.id}; courses +${coursesCreated}, preserved ${coursesPreserved}, academy courses ${totalCourses}, academies ${totalAcademies}`);
}

async function main() {
  await ensureMarketplaceCatalog();
  await ensureAcademy();
  console.log('[BOOTSTRAP] Production reference catalog reconciliation complete');
}

try {
  await main();
} catch (error) {
  console.error('[BOOTSTRAP] Production catalog reconciliation failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
