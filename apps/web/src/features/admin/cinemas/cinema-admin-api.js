import { z } from 'zod';
import { apiFetch } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import {
  createCinemaSchema,
  createRoomSchema,
  updateCinemaSchema,
  updateRoomSchema,
} from '../../../../../../packages/shared/src/catalog/schema.js';

export { createCinemaSchema, createRoomSchema, updateCinemaSchema, updateRoomSchema };

export const CINEMA_SORT_KEYS = Object.freeze(['name', 'city']);
export const ROOM_SORT_KEYS = Object.freeze(['name', 'status']);

export const ROOM_STATUS_OPTIONS = Object.freeze([
  { value: 'active', label: 'Đang hoạt động' },
  { value: 'inactive', label: 'Ngừng hoạt động' },
]);

export function hasCinemaFieldValue(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function optionalTrimmedText(invalidMessage) {
  return z
    .string({ error: invalidMessage })
    .trim()
    .transform((value) => (value === '' ? undefined : value));
}

export const cinemaCreateFormSchema = z.strictObject({
  name: createCinemaSchema.shape.name,
  address: createCinemaSchema.shape.address,
  city: createCinemaSchema.shape.city,
  phone: optionalTrimmedText('Số điện thoại không hợp lệ.').pipe(createCinemaSchema.shape.phone),
});

export const cinemaFormSchema = cinemaCreateFormSchema;

export function createCinemaEditFormSchema(initialCinema = null) {
  const requireAddress = !initialCinema || hasCinemaFieldValue(initialCinema.address);
  const requireCity = !initialCinema || hasCinemaFieldValue(initialCinema.city);

  return z.strictObject({
    name: createCinemaSchema.shape.name,
    address: requireAddress
      ? createCinemaSchema.shape.address
      : optionalTrimmedText('Địa chỉ không hợp lệ.').pipe(updateCinemaSchema.shape.address),
    city: requireCity
      ? createCinemaSchema.shape.city
      : optionalTrimmedText('Thành phố không hợp lệ.').pipe(updateCinemaSchema.shape.city),
    phone: optionalTrimmedText('Số điện thoại không hợp lệ.').pipe(updateCinemaSchema.shape.phone),
  });
}

export const roomEditFormSchema = z.strictObject({
  name: createRoomSchema.shape.name,
  status: createRoomSchema.shape.status.unwrap(),
});

export function buildCreateCinemaPayload(values) {
  const payload = {
    name: values.name,
    address: values.address,
    city: values.city,
    ...(values.phone !== undefined ? { phone: values.phone } : {}),
  };
  return createCinemaSchema.parse(payload);
}

export function buildUpdateCinemaPayload(values, initialCinema) {
  const normalizedPhone = typeof values.phone === 'string' ? values.phone.trim() : '';

  if (!initialCinema) {
    const candidate = {
      ...(values.name !== undefined ? { name: values.name } : {}),
      ...(values.address !== undefined ? { address: values.address } : {}),
      ...(values.city !== undefined ? { city: values.city } : {}),
      ...(normalizedPhone !== '' ? { phone: normalizedPhone } : {}),
    };
    return updateCinemaSchema.parse(candidate);
  }

  const diff = {};
  const initialName = initialCinema.name?.trim() ?? '';
  const initialAddress = initialCinema.address?.trim() ?? '';
  const initialCity = initialCinema.city?.trim() ?? '';
  const initialPhone = initialCinema.phone?.trim() ?? '';

  if (values.name !== undefined && values.name.trim() !== initialName) {
    diff.name = values.name;
  }
  if (values.address !== undefined && values.address.trim() !== initialAddress) {
    diff.address = values.address;
  }
  if (values.city !== undefined && values.city.trim() !== initialCity) {
    diff.city = values.city;
  }
  if (normalizedPhone !== '' && normalizedPhone !== initialPhone) {
    diff.phone = normalizedPhone;
  }

  if (Object.keys(diff).length === 0) {
    return null;
  }

  return updateCinemaSchema.parse(diff);
}

export function buildCreateRoomPayload(values) {
  // Omit status on create so the server applies the database default ('active').
  return createRoomSchema.parse({ name: values.name });
}

export function buildUpdateRoomPayload(values, initialRoom) {
  const candidate = { name: values.name, status: values.status };
  if (!initialRoom) {
    return updateRoomSchema.parse(candidate);
  }

  const diff = {};
  if (candidate.name !== (initialRoom.name ?? '')) diff.name = candidate.name;
  if (candidate.status !== initialRoom.status) diff.status = candidate.status;

  return updateRoomSchema.parse(Object.keys(diff).length > 0 ? diff : candidate);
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

export async function listAdminCinemas(query = {}, { signal } = {}) {
  const payload = await apiFetch(buildListPath('/cinemas', query), { signal });
  return normalizeListResponse(payload, query);
}

export async function getAdminCinema(cinemaId, { signal } = {}) {
  const payload = await apiFetch(`/cinemas/${encodeURIComponent(cinemaId)}`, { signal });
  return payload.data;
}

export async function createAdminCinema(values) {
  const payload = await apiFetch('/cinemas', {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminCinema(cinemaId, values) {
  const payload = await apiFetch(`/cinemas/${encodeURIComponent(cinemaId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function deleteAdminCinema(cinemaId) {
  await apiFetch(`/cinemas/${encodeURIComponent(cinemaId)}`, {
    method: 'DELETE',
  });
}

export async function listAdminRooms(cinemaId, query = {}, { signal } = {}) {
  const path = `/cinemas/${encodeURIComponent(cinemaId)}/rooms`;
  const payload = await apiFetch(buildListPath(path, query), { signal });
  return normalizeListResponse(payload, query);
}

export async function getAdminRoom(roomId, { signal } = {}) {
  const payload = await apiFetch(`/rooms/${encodeURIComponent(roomId)}`, { signal });
  return payload.data;
}

export async function createAdminRoom(cinemaId, values) {
  const payload = await apiFetch(`/cinemas/${encodeURIComponent(cinemaId)}/rooms`, {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminRoom(roomId, values) {
  const payload = await apiFetch(`/rooms/${encodeURIComponent(roomId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function deleteAdminRoom(roomId) {
  await apiFetch(`/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
  });
}

export async function replaceAdminRoomSeats(roomId, seats) {
  const payload = await apiFetch(`/rooms/${encodeURIComponent(roomId)}/seats`, {
    method: 'PUT',
    json: { seats },
  });
  return payload.data;
}
