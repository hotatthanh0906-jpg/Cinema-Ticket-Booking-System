import { z } from 'zod';
import { apiFetch } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import {
  createPriceRuleSchema,
  priceRuleSchema,
  updatePriceRuleSchema,
} from '../../../../../../packages/shared/src/catalog/price-rule.schema.js';
import {
  createComboSchema,
  updateComboSchema,
} from '../../../../../../packages/shared/src/catalog/combo.schema.js';

export { createPriceRuleSchema, updatePriceRuleSchema, createComboSchema, updateComboSchema };

export const PRICE_RULE_SORT_KEYS = Object.freeze(['price', 'format', 'seatType', 'dayType']);
export const COMBO_SORT_KEYS = Object.freeze(['name', 'price']);

export const FORMAT_OPTIONS = Object.freeze([
  { value: '2D', label: '2D' },
  { value: '3D', label: '3D' },
  { value: 'IMAX', label: 'IMAX' },
]);

export const SEAT_TYPE_OPTIONS = Object.freeze([
  { value: 'standard', label: 'Ghế thường' },
  { value: 'vip', label: 'Ghế VIP' },
  { value: 'couple', label: 'Ghế đôi' },
]);

export const DAY_TYPE_OPTIONS = Object.freeze([
  { value: 'weekday', label: 'Ngày thường (T2–T5)', shortLabel: 'Ngày thường', hint: 'T2–T5' },
  { value: 'weekend', label: 'Cuối tuần (T6–CN)', shortLabel: 'Cuối tuần', hint: 'T6–CN' },
]);

const SEAT_TYPE_LABELS = Object.fromEntries(SEAT_TYPE_OPTIONS.map((item) => [item.value, item]));
const DAY_TYPE_LABELS = Object.fromEntries(DAY_TYPE_OPTIONS.map((item) => [item.value, item]));

export function getSeatTypeLabel(seatType) {
  return SEAT_TYPE_LABELS[seatType]?.label ?? seatType ?? '—';
}

export function getDayTypeInfo(dayType) {
  return (
    DAY_TYPE_LABELS[dayType] ?? {
      value: dayType,
      label: dayType ?? '—',
      shortLabel: dayType ?? '—',
      hint: '',
    }
  );
}

export function normalizeNullableText(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function normalizeCinemaId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed.toLowerCase();
}

export function parseVndPreview(rawValue) {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed <= 2_147_483_647 ? parsed : null;
}

const nullableCinemaIdField = z
  .string({ error: 'Mã cụm rạp không hợp lệ.' })
  .trim()
  .transform((value) => (value === '' ? null : value))
  .pipe(priceRuleSchema.shape.cinemaId);

const positiveVndField = z
  .string({ error: 'Giá vé không được để trống.' })
  .trim()
  .min(1, 'Giá vé không được để trống.')
  .refine((value) => /^-?\d+$/.test(value), 'Giá vé phải là số nguyên VND.')
  .transform((value) => Number(value))
  .pipe(createPriceRuleSchema.shape.price);

export const priceRuleFormSchema = z.strictObject({
  cinemaId: nullableCinemaIdField,
  format: createPriceRuleSchema.shape.format,
  seatType: createPriceRuleSchema.shape.seatType,
  dayType: createPriceRuleSchema.shape.dayType,
  price: positiveVndField,
});

const nonNegativeVndField = z
  .string({ error: 'Giá combo không được để trống.' })
  .trim()
  .min(1, 'Giá combo không được để trống.')
  .refine((value) => /^-?\d+$/.test(value), 'Giá combo phải là số nguyên VND.')
  .transform((value) => Number(value))
  .pipe(createComboSchema.shape.price);

const optionalNullableDescriptionField = z
  .string({ error: 'Mô tả combo không hợp lệ.' })
  .trim()
  .transform((value) => (value === '' ? null : value))
  .pipe(createComboSchema.shape.description);

const optionalNullableImageUrlField = z
  .string({ error: 'Đường dẫn hình ảnh không hợp lệ.' })
  .trim()
  .transform((value) => (value === '' ? null : value))
  .pipe(createComboSchema.shape.imageUrl);

export const comboFormSchema = z.strictObject({
  name: createComboSchema.shape.name,
  price: nonNegativeVndField,
  description: optionalNullableDescriptionField,
  imageUrl: optionalNullableImageUrlField,
});

export function buildCreatePriceRulePayload(values) {
  return createPriceRuleSchema.parse({
    cinemaId: values.cinemaId ?? null,
    format: values.format,
    seatType: values.seatType,
    dayType: values.dayType,
    price: values.price,
  });
}

export function buildUpdatePriceRulePayload(values, initialRule) {
  const nextCinemaId = normalizeCinemaId(values.cinemaId);
  if (!initialRule) {
    return updatePriceRuleSchema.parse({
      cinemaId: nextCinemaId,
      format: values.format,
      seatType: values.seatType,
      dayType: values.dayType,
      price: values.price,
    });
  }

  const diff = {};
  const prevCinemaId = normalizeCinemaId(initialRule.cinemaId);

  if (nextCinemaId !== prevCinemaId) diff.cinemaId = nextCinemaId;
  if (values.format !== initialRule.format) diff.format = values.format;
  if (values.seatType !== initialRule.seatType) diff.seatType = values.seatType;
  if (values.dayType !== initialRule.dayType) diff.dayType = values.dayType;
  if (values.price !== initialRule.price) diff.price = values.price;

  if (Object.keys(diff).length === 0) {
    return null;
  }

  return updatePriceRuleSchema.parse(diff);
}

export function buildCreateComboPayload(values) {
  const payload = {
    name: values.name,
    price: values.price,
    isActive: true,
    ...(values.description !== null && values.description !== undefined
      ? { description: values.description }
      : {}),
    ...(values.imageUrl !== null && values.imageUrl !== undefined
      ? { imageUrl: values.imageUrl }
      : {}),
  };

  return createComboSchema.parse(payload);
}

export function buildUpdateComboPayload(values, initialCombo) {
  const nextDescription = normalizeNullableText(values.description);
  const nextImageUrl = normalizeNullableText(values.imageUrl);

  if (!initialCombo) {
    return updateComboSchema.parse({
      name: values.name,
      price: values.price,
      description: nextDescription,
      imageUrl: nextImageUrl,
    });
  }

  const diff = {};
  const prevName = initialCombo.name?.trim() ?? '';
  const prevDescription = normalizeNullableText(initialCombo.description);
  const prevImageUrl = normalizeNullableText(initialCombo.imageUrl);

  if (values.name !== prevName) diff.name = values.name;
  if (values.price !== initialCombo.price) diff.price = values.price;
  if (nextDescription !== prevDescription) diff.description = nextDescription;
  if (nextImageUrl !== prevImageUrl) diff.imageUrl = nextImageUrl;

  if (Object.keys(diff).length === 0) {
    return null;
  }

  return updateComboSchema.parse(diff);
}

export function applyApiFormError(error, form, fieldNames) {
  if (error?.name === 'AbortError') return;

  if (error instanceof ApiError && error.status === 422) {
    for (const detail of error.details) {
      const normalized = detail.field?.replace(/^body\./, '');
      if (normalized && fieldNames.includes(normalized)) {
        form.setError(normalized, { type: 'server', message: detail.message });
      }
    }
  }

  form.setError('root.server', {
    type: 'server',
    message:
      error instanceof ApiError ? error.message : 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
  });
}

export function getApiErrorMessage(error, fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.') {
  if (error instanceof ApiError && error.message) return error.message;
  if (error && typeof error.message === 'string' && error.message.trim() !== '') {
    return error.message.trim();
  }
  return fallback;
}

function buildListPath(pathname, query = {}) {
  const params = new URLSearchParams();
  params.set('page', String(query.page ?? 1));
  params.set('pageSize', String(query.pageSize ?? 20));
  if (typeof query.sort === 'string' && query.sort.trim() !== '') {
    params.set('sort', query.sort.trim());
  }
  return `${pathname}?${params.toString()}`;
}

function normalizeListResponse(payload, query = {}) {
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const meta = payload?.meta ?? {
    page,
    pageSize,
    total: data.length,
    totalPages: data.length > 0 ? 1 : 0,
  };
  return { data, meta };
}

const MAX_LOOKUP_PAGE_SIZE = 100;

export async function listAllAdminCinemas({ signal } = {}) {
  const items = [];
  const seenIds = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    signal?.throwIfAborted();
    const path = buildListPath('/cinemas', {
      page,
      pageSize: MAX_LOOKUP_PAGE_SIZE,
      sort: 'name:asc',
    });
    const payload = await apiFetch(path, { signal });
    const pageItems = Array.isArray(payload?.data) ? payload.data : [];
    const meta = payload?.meta;

    if (
      meta &&
      typeof meta.page === 'number' &&
      Number.isSafeInteger(meta.page) &&
      meta.page !== page
    ) {
      break;
    }

    let added = 0;
    for (const cinema of pageItems) {
      const key = normalizeCinemaId(cinema?.id);
      if (key) {
        if (seenIds.has(key)) continue;
        seenIds.add(key);
      }
      items.push(cinema);
      added += 1;
    }

    if (page === 1) {
      if (
        pageItems.length > 0 &&
        typeof meta?.totalPages === 'number' &&
        Number.isSafeInteger(meta.totalPages) &&
        meta.totalPages >= 1
      ) {
        totalPages = meta.totalPages;
      } else {
        break;
      }
    } else {
      if (
        typeof meta?.totalPages === 'number' &&
        Number.isSafeInteger(meta.totalPages) &&
        meta.totalPages >= 1
      ) {
        totalPages = Math.min(totalPages, meta.totalPages);
      }
      if (pageItems.length === 0 || added === 0) {
        break;
      }
    }

    page += 1;
  }

  return items;
}

export async function listAdminPriceRules(query = {}, { signal } = {}) {
  const payload = await apiFetch(buildListPath('/price-rules', query), { signal });
  return normalizeListResponse(payload, query);
}

export async function createAdminPriceRule(values) {
  const payload = await apiFetch('/price-rules', {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminPriceRule(ruleId, values) {
  const payload = await apiFetch(`/price-rules/${encodeURIComponent(ruleId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function deleteAdminPriceRule(ruleId) {
  await apiFetch(`/price-rules/${encodeURIComponent(ruleId)}`, {
    method: 'DELETE',
  });
}

export async function listAdminCombos(query = {}, { signal } = {}) {
  const payload = await apiFetch(buildListPath('/combos', query), { signal });
  return normalizeListResponse(payload, query);
}

export async function createAdminCombo(values) {
  const payload = await apiFetch('/combos', {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminCombo(comboId, values) {
  const payload = await apiFetch(`/combos/${encodeURIComponent(comboId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function deactivateAdminCombo(comboId) {
  const payload = await apiFetch(`/combos/${encodeURIComponent(comboId)}`, {
    method: 'PATCH',
    json: { isActive: false },
  });
  return payload.data;
}

export async function deleteAdminCombo(comboId) {
  await apiFetch(`/combos/${encodeURIComponent(comboId)}`, {
    method: 'DELETE',
  });
}
