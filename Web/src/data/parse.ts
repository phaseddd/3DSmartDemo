/**
 * Path-friendly parse helpers for P2 fixtures.
 * Prefer Result forms for bulk load; throw forms for fail-fast boot.
 */
import type { z } from 'zod'
import { prettifyError } from 'zod'
import {
  AlarmSchema,
  AlarmsFileSchema,
  BuildingSchema,
  BuildingsFileSchema,
  CameraPresetSchema,
  CameraPresetsFileSchema,
  CampusSchema,
  DeviceSchema,
  DevicesFileSchema,
  EnergyFileSchema,
  RouteSchema,
  RoutesFileSchema,
  ScenarioEventSchema,
  ScenarioSchema,
  VehiclesFileSchema,
  type Alarm,
  type AlarmsFile,
  type Building,
  type BuildingsFile,
  type CameraPreset,
  type CameraPresetsFile,
  type Campus,
  type Device,
  type DevicesFile,
  type EnergyFile,
  type Route,
  type RoutesFile,
  type Scenario,
  type ScenarioEvent,
  type VehiclesFile,
} from './schemas'
import { TwinIdSchema, type TwinId } from './twinId'

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export type ParseIssue = {
  /** Dot/bracket path suitable for fixture debugging, e.g. `buildings[2].center[0]`. */
  path: string
  message: string
  code?: string
}

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: ParseIssue[]; label?: string }

function formatPath(path: PropertyKey[]): string {
  if (path.length === 0) return '(root)'
  let out = ''
  for (const segment of path) {
    if (typeof segment === 'number') {
      out += `[${segment}]`
    } else if (typeof segment === 'symbol') {
      out += out ? `.${String(segment)}` : String(segment)
    } else if (out === '') {
      out = String(segment)
    } else if (/^\d+$/.test(String(segment))) {
      out += `[${segment}]`
    } else {
      out += `.${String(segment)}`
    }
  }
  return out || '(root)'
}

function issuesFromZodError(error: z.ZodError, label?: string): ParseIssue[] {
  return error.issues.map((issue) => ({
    path: formatPath(issue.path as PropertyKey[]),
    message: label ? `[${label}] ${issue.message}` : issue.message,
    code: String(issue.code),
  }))
}

/**
 * Safe parse against any Zod schema with path-friendly errors.
 */
export function safeParseWithPath<S extends z.ZodType>(
  schema: S,
  data: unknown,
  label?: string,
): ParseResult<z.infer<S>> {
  const result = schema.safeParse(data)
  if (result.success) {
    return { ok: true, data: result.data as z.infer<S> }
  }
  return {
    ok: false,
    errors: issuesFromZodError(result.error, label),
    label,
  }
}

/**
 * Parse or throw Error with multi-line path-friendly message.
 */
export function parseOrThrow<S extends z.ZodType>(
  schema: S,
  data: unknown,
  label?: string,
): z.infer<S> {
  const result = safeParseWithPath(schema, data, label)
  if (result.ok) return result.data
  const header = label ? `Fixture parse failed (${label})` : 'Fixture parse failed'
  const body = result.errors.map((e) => `  - ${e.path}: ${e.message}`).join('\n')
  throw new Error(`${header}:\n${body}`)
}

/**
 * Multi-line pretty string (Zod 4 prettifyError) for logs / evidence.
 */
export function formatParseFailure(error: z.ZodError, label?: string): string {
  const pretty = prettifyError(error)
  return label ? `${label}\n${pretty}` : pretty
}

// ---------------------------------------------------------------------------
// Typed entity / file helpers
// ---------------------------------------------------------------------------

export function parseTwinId(data: unknown, label = 'twinId'): ParseResult<TwinId> {
  return safeParseWithPath(TwinIdSchema, data, label)
}

export function parseBuilding(data: unknown, label = 'building'): ParseResult<Building> {
  return safeParseWithPath(BuildingSchema, data, label)
}

export function parseBuildingsFile(
  data: unknown,
  label = 'buildings.json',
): ParseResult<BuildingsFile> {
  return safeParseWithPath(BuildingsFileSchema, data, label)
}

export function parseDevice(data: unknown, label = 'device'): ParseResult<Device> {
  return safeParseWithPath(DeviceSchema, data, label)
}

export function parseDevicesFile(
  data: unknown,
  label = 'devices.json',
): ParseResult<DevicesFile> {
  return safeParseWithPath(DevicesFileSchema, data, label)
}

export function parseAlarm(data: unknown, label = 'alarm'): ParseResult<Alarm> {
  return safeParseWithPath(AlarmSchema, data, label)
}

export function parseAlarmsFile(data: unknown, label = 'alarms.json'): ParseResult<AlarmsFile> {
  return safeParseWithPath(AlarmsFileSchema, data, label)
}

export function parseCampus(data: unknown, label = 'campus.json'): ParseResult<Campus> {
  return safeParseWithPath(CampusSchema, data, label)
}

export function parseRoute(data: unknown, label = 'route'): ParseResult<Route> {
  return safeParseWithPath(RouteSchema, data, label)
}

export function parseRoutesFile(data: unknown, label = 'routes.json'): ParseResult<RoutesFile> {
  return safeParseWithPath(RoutesFileSchema, data, label)
}

export function parseCameraPreset(
  data: unknown,
  label = 'cameraPreset',
): ParseResult<CameraPreset> {
  return safeParseWithPath(CameraPresetSchema, data, label)
}

export function parseCameraPresetsFile(
  data: unknown,
  label = 'camera-presets.json',
): ParseResult<CameraPresetsFile> {
  return safeParseWithPath(CameraPresetsFileSchema, data, label)
}

export function parseScenarioEvent(
  data: unknown,
  label = 'scenarioEvent',
): ParseResult<ScenarioEvent> {
  return safeParseWithPath(ScenarioEventSchema, data, label)
}

export function parseScenario(data: unknown, label = 'scenario.json'): ParseResult<Scenario> {
  return safeParseWithPath(ScenarioSchema, data, label)
}

export function parseVehiclesFile(
  data: unknown,
  label = 'vehicles.json',
): ParseResult<VehiclesFile> {
  return safeParseWithPath(VehiclesFileSchema, data, label)
}

export function parseEnergyFile(data: unknown, label = 'energy.json'): ParseResult<EnergyFile> {
  return safeParseWithPath(EnergyFileSchema, data, label)
}

// Throw variants for boot / CI fail-fast
export const parseBuildingOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(BuildingSchema, data, label ?? 'building')
export const parseBuildingsFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(BuildingsFileSchema, data, label ?? 'buildings.json')
export const parseDeviceOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(DeviceSchema, data, label ?? 'device')
export const parseDevicesFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(DevicesFileSchema, data, label ?? 'devices.json')
export const parseCampusOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(CampusSchema, data, label ?? 'campus.json')
export const parseRoutesFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(RoutesFileSchema, data, label ?? 'routes.json')
export const parseCameraPresetsFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(CameraPresetsFileSchema, data, label ?? 'camera-presets.json')
export const parseScenarioOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(ScenarioSchema, data, label ?? 'scenario.json')
export const parseAlarmsFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(AlarmsFileSchema, data, label ?? 'alarms.json')
export const parseVehiclesFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(VehiclesFileSchema, data, label ?? 'vehicles.json')
export const parseEnergyFileOrThrow = (data: unknown, label?: string) =>
  parseOrThrow(EnergyFileSchema, data, label ?? 'energy.json')
