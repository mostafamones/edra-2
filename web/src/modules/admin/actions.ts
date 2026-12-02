import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  updateCustomerDetails as updateCustomerDetailsServer,
  addCustomerNote as addCustomerNoteServer,
  completeCustomerFollowUp as completeCustomerFollowUpServer,
  recordBillingTerm as recordBillingTermServer,
  recordBillingCharge as recordBillingChargeServer,
  confirmBillingQuantity as confirmBillingQuantityServer,
  grantPlatformAccess as grantPlatformAccessServer,
  revokePlatformAccess as revokePlatformAccessServer,
} from "./actions.server";

const updateCustomerDetailsFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => updateCustomerDetailsServer(...(data.args as Parameters<typeof updateCustomerDetailsServer>)));

export async function updateCustomerDetails(...args: Parameters<typeof updateCustomerDetailsServer>): Promise<Awaited<ReturnType<typeof updateCustomerDetailsServer>>> {
  return updateCustomerDetailsFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof updateCustomerDetailsServer>>>;
}

const addCustomerNoteFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => addCustomerNoteServer(...(data.args as Parameters<typeof addCustomerNoteServer>)));

export async function addCustomerNote(...args: Parameters<typeof addCustomerNoteServer>): Promise<Awaited<ReturnType<typeof addCustomerNoteServer>>> {
  return addCustomerNoteFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof addCustomerNoteServer>>>;
}

const completeCustomerFollowUpFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => completeCustomerFollowUpServer(...(data.args as Parameters<typeof completeCustomerFollowUpServer>)));

export async function completeCustomerFollowUp(...args: Parameters<typeof completeCustomerFollowUpServer>): Promise<Awaited<ReturnType<typeof completeCustomerFollowUpServer>>> {
  return completeCustomerFollowUpFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof completeCustomerFollowUpServer>>>;
}

const recordBillingTermFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => recordBillingTermServer(...(data.args as Parameters<typeof recordBillingTermServer>)));

export async function recordBillingTerm(...args: Parameters<typeof recordBillingTermServer>): Promise<Awaited<ReturnType<typeof recordBillingTermServer>>> {
  return recordBillingTermFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof recordBillingTermServer>>>;
}

const recordBillingChargeFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => recordBillingChargeServer(...(data.args as Parameters<typeof recordBillingChargeServer>)));

export async function recordBillingCharge(...args: Parameters<typeof recordBillingChargeServer>): Promise<Awaited<ReturnType<typeof recordBillingChargeServer>>> {
  return recordBillingChargeFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof recordBillingChargeServer>>>;
}

const confirmBillingQuantityFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => confirmBillingQuantityServer(...(data.args as Parameters<typeof confirmBillingQuantityServer>)));

export async function confirmBillingQuantity(...args: Parameters<typeof confirmBillingQuantityServer>): Promise<Awaited<ReturnType<typeof confirmBillingQuantityServer>>> {
  return confirmBillingQuantityFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof confirmBillingQuantityServer>>>;
}

const grantPlatformAccessFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => grantPlatformAccessServer(...(data.args as Parameters<typeof grantPlatformAccessServer>)));

export async function grantPlatformAccess(...args: Parameters<typeof grantPlatformAccessServer>): Promise<Awaited<ReturnType<typeof grantPlatformAccessServer>>> {
  return grantPlatformAccessFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof grantPlatformAccessServer>>>;
}

const revokePlatformAccessFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => revokePlatformAccessServer(...(data.args as Parameters<typeof revokePlatformAccessServer>)));

export async function revokePlatformAccess(...args: Parameters<typeof revokePlatformAccessServer>): Promise<Awaited<ReturnType<typeof revokePlatformAccessServer>>> {
  return revokePlatformAccessFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof revokePlatformAccessServer>>>;
}
