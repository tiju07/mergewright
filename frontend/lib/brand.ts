// Single rename point on the frontend; set PRODUCT_NAME in the root .env (passed as a build arg).
export const PRODUCT_NAME = process.env.NEXT_PUBLIC_PRODUCT_NAME ?? "PatchPilot";
