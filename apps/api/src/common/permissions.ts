import { SetMetadata } from "@nestjs/common";
import type { Permission } from "@vetsync/shared";

export const PERMISSION_KEY = "vetsync:permission";

/** Restricts a route (or every route of a controller) to roles that hold the permission. */
export const Allow = (permission: Permission) => SetMetadata(PERMISSION_KEY, permission);
