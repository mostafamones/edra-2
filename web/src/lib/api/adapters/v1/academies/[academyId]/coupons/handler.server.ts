import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import {
  changeCouponTypeResponse, couponBatchesResponse, couponBatchResponse, couponTypesResponse, createCouponTypeResponse, deleteCouponTypeResponse,
  generateCouponsResponse, issueCouponResponse, markCouponsCopiedResponse, revokeCouponResponse,
} from "@/modules/content/coupons/v1";

type Params = { academyId: string; typeId?: string; batchId?: string; couponId?: string };

/** Bearer staff coupon routes (`/api/v1/academies/{academyId}/coupons…`): types, batches and unused-code revocation. */
export const types = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => couponTypesResponse(c, p.academyId)),
  POST: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => createCouponTypeResponse(c, request, p.academyId)),
  OPTIONS: (request: Request) => preflight(request, "GET, POST, OPTIONS"),
};
export const type = {
  PATCH: (request: Request, p: Params) => withStaffApi(request, "PATCH, OPTIONS", "write", (c) => changeCouponTypeResponse(c, request, p.academyId, p.typeId!)),
  OPTIONS: (request: Request) => preflight(request, "PATCH, OPTIONS"),
};
/** A command route rather than DELETE, like archive and revoke: the native request port sends POST and PATCH. */
export const removal = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => deleteCouponTypeResponse(c, request, p.academyId, p.typeId!)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const batches = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => couponBatchesResponse(c, p.academyId, new URL(request.url).searchParams)),
  POST: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => generateCouponsResponse(c, request, p.academyId)),
  OPTIONS: (request: Request) => preflight(request, "GET, POST, OPTIONS"),
};
export const batch = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => couponBatchResponse(c, p.academyId, p.batchId!)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const revoke = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => revokeCouponResponse(c, request, p.academyId, p.couponId!)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
/** The next code of a type from the shared distribution rotation. */
export const issue = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => issueCouponResponse(c, request, p.academyId, p.typeId!)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
/** Codes copied or shared outside the rotation. */
export const copied = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => markCouponsCopiedResponse(c, request, p.academyId)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
