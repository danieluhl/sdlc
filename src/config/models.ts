export const DEFAULT_PLAN_MODEL = "claude-opus-4-8";
export const DEFAULT_BUILD_MODEL = "composer-2.5";

export function resolvePlanModel(planModel?: string): string {
  return planModel ?? DEFAULT_PLAN_MODEL;
}

export function resolveBuildModel(buildModel?: string): string {
  return buildModel ?? DEFAULT_BUILD_MODEL;
}
