/**
 * Chuyển chuỗi camelCase sang snake_case cho tên cột/bảng SQL.
 * @param {string} value
 * @returns {string}
 */
export function toSnakeCase(value) {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/**
 * Chuyển chuỗi snake_case sang camelCase cho khóa JSON trả về từ repository.
 * @param {string} value
 * @returns {string}
 */
export function toCamelCase(value) {
  return value.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function mapRowKeysToCamel(row) {
  if (row === null || typeof row !== 'object' || row instanceof Date || Buffer.isBuffer(row)) {
    return row;
  }

  if (Array.isArray(row)) {
    return row.map(mapRowKeysToCamel);
  }

  const mapped = {};
  for (const [key, val] of Object.entries(row)) {
    mapped[toCamelCase(key)] = val;
  }
  return mapped;
}

/**
 * Tạo cặp cấu hình Knex `wrapIdentifier` và `postProcessResponse`
 * để tự động chuyển đổi giữa camelCase (JS/JSON) và snake_case (PostgreSQL).
 * @returns {{ wrapIdentifier: Function, postProcessResponse: Function }}
 */
export function knexSnakeCaseMappers() {
  return {
    wrapIdentifier(value, origImpl) {
      if (value === '*') {
        return origImpl(value);
      }
      return origImpl(toSnakeCase(value));
    },
    postProcessResponse(result) {
      if (result === null || result === undefined) {
        return result;
      }
      if (Array.isArray(result)) {
        return result.map(mapRowKeysToCamel);
      }
      // Kết quả từ db.raw() của driver pg có dạng { command, rows, ... }
      if (typeof result === 'object' && 'command' in result && Array.isArray(result.rows)) {
        return {
          ...result,
          rows: result.rows.map(mapRowKeysToCamel),
        };
      }
      return mapRowKeysToCamel(result);
    },
  };
}
