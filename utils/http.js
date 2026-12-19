import mongoose from 'mongoose';

export function httpError(status, message, code = 'REQUEST_ERROR') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function objectId(value) {
  if (!mongoose.isValidObjectId(value)) throw httpError(400, 'Invalid resource id', 'INVALID_ID');
  return value;
}

export function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

export function paginationMeta(total, page, limit) {
  const totalPages = Math.ceil(total / limit) || 0;
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1 && totalPages > 0,
  };
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
}

export function validateUserOwnsResource(resource, user) {
  if (!resource || !user) return false;
  const resourceId = String(resource._id || resource.id || resource);
  const userId = String(user._id || user.id);
  return resourceId === userId;
}

/**
 * Check if the request user has the required role.
 */
export function checkRole(user, allowedRoles) {
  if (!user || !allowedRoles.includes(user.role)) return false;
  return true;
}

/**
 * Generate a safe summary of a document for API responses.
 * Removes sensitive fields and normalizes quantity/price fields.
 */
export function safeDocumentSummary(document, options = {}) {
  if (!document) return null;
  const doc = document.toObject ? document.toObject() : document;
  const result = {
    id: doc._id.toString(),
    _id: doc._id.toString(),
  };

  // Copy allowed fields based on document type
  const allowed = options.allowed || [];
  for (const key of allowed) {
    if (doc[key] !== undefined) {
      result[key] = doc[key];
    }
  }

  // Default safe fields for common document types
  if (options.type === 'user') {
    result.name = doc.name;
    result.role = doc.role;
    result.language = doc.language;
    result.location = doc.location;
    result.avatarUrl = doc.avatarUrl;
    result.source = doc.source;
  } else if (options.type === 'listing') {
    result.item = doc.item;
    result.description = doc.description;
    result.quantity = doc.quantity;
    result.unit = doc.unit || 'Kg';
    result.unitPrice = doc.unitPrice;
    result.price = doc.price;
    result.location = doc.location;
    result.availability = doc.availability;
    result.imageUrl = doc.imageUrl;
    result.farmerName = doc.farmerName;
  } else if (options.type === 'order') {
    result.orderId = doc.orderId;
    result.item = doc.item;
    result.qty = doc.qty;
    result.quantity = doc.quantity;
    result.unit = doc.unit || 'Kg';
    result.unitPrice = doc.unitPrice;
    result.price = doc.price;
    result.totalAmount = doc.totalAmount;
    result.status = doc.status;
    result.orderType = doc.orderType;
  }

  return result;
}
