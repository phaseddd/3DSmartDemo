/**
 * TwinId helpers for the GATE-P2 runtime data contracts.
 * Branded string type for compile-time distinction from plain string IDs.
 * Runtime value remains a non-empty string.
 */
import { z } from 'zod'

/** Brand token for TwinId. */
export type TwinIdBrand = 'TwinId'

/**
 * Zod schema: non-empty string branded as TwinId.
 */
export const TwinIdSchema = z.string().min(1, 'twinId must be non-empty').brand<TwinIdBrand>()

export type TwinId = z.infer<typeof TwinIdSchema>

/** Assert unknown → TwinId (throws ZodError). */
export function asTwinId(value: unknown): TwinId {
  return TwinIdSchema.parse(value)
}

/** Safe cast when the caller already validated the string. */
export function twinIdOf(value: string): TwinId {
  return TwinIdSchema.parse(value)
}

/** Type guard for branded TwinId / non-empty string. */
export function isTwinId(value: unknown): value is TwinId {
  return TwinIdSchema.safeParse(value).success
}

/**
 * Frozen building twinIds. Do not rename without a P2 migration record.
 */
export const FROZEN_BUILDING_TWIN_IDS = [
  'BLD-OPS-01',
  'BLD-HQ-01',
  'BLD-EXH-01',
  'BLD-RND-01',
  'BLD-RND-02',
  'BLD-LAB-01',
  'BLD-DC-01',
  'BLD-ENE-01',
  'BLD-LOG-01',
  'BLD-SVC-01',
  'BLD-PKG-01',
] as const

export type FrozenBuildingTwinId = (typeof FROZEN_BUILDING_TWIN_IDS)[number]

/**
 * Frozen zone twinIds from the P2 campus contract.
 */
export const FROZEN_ZONE_TWIN_IDS = [
  'ZON-A', // admin / 行政展示区
  'ZON-B', // research / 研发创新区
  'ZON-C', // production / 生产保障区
  'ZON-D', // public service / 公共服务区
  'ZON-E', // ecology / 生态缓冲区
] as const

export type FrozenZoneTwinId = (typeof FROZEN_ZONE_TWIN_IDS)[number]

export const FrozenBuildingTwinIdSchema = z.enum(FROZEN_BUILDING_TWIN_IDS)
export const FrozenZoneTwinIdSchema = z.enum(FROZEN_ZONE_TWIN_IDS)
